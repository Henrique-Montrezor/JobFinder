import { describe, expect, it, vi } from 'vitest';
import { extractPdfText } from './extractPdfText.js';

function createPdf(textByPage: string[], encrypted = false): Uint8Array {
  const objects: string[] = [];
  const pageObjectIds = textByPage.map((_, index) => 3 + index * 2);

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${textByPage.length} >>`;

  textByPage.forEach((text, index) => {
    const pageId = pageObjectIds[index]!;
    const contentId = pageId + 1;
    const escapedText = text.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
    const stream = `BT /F1 12 Tf 72 720 Td (${escapedText}) Tj ET`;

    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`;
  });

  objects[7] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  if (encrypted) {
    objects[8] = `<< /Filter /Standard /V 1 /R 2 /Length 40 /O <${'00'.repeat(32)}> /U <${'00'.repeat(32)}> /P -4 >>`;
  }

  const objectCount = objects.length;
  let pdf = '%PDF-1.7\n';
  const offsets = [0];

  for (let id = 1; id < objectCount; id += 1) {
    if (!objects[id]) continue;
    offsets[id] = Buffer.byteLength(pdf, 'ascii');
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }

  const crossReferenceOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objectCount}\n0000000000 65535 f \n`;
  for (let id = 1; id < objectCount; id += 1) {
    pdf += offsets[id] === undefined
      ? '0000000000 00000 f \n'
      : `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }

  const encryptionTrailer = encrypted ? ' /Encrypt 8 0 R /ID [<00112233445566778899AABBCCDDEEFF><00112233445566778899AABBCCDDEEFF>]' : '';
  pdf += `trailer\n<< /Size ${objectCount} /Root 1 0 R${encryptionTrailer} >>\nstartxref\n${crossReferenceOffset}\n%%EOF`;
  return new Uint8Array(Buffer.from(pdf, 'ascii'));
}

describe('extractPdfText', () => {
  it('extracts text in page order from a multi-page PDF', async () => {
    await expect(extractPdfText({ bytes: createPdf(['First page', 'Second page']) })).resolves.toEqual({
      text: 'First page\nSecond page',
      pageCount: 2,
    });
  });

  it('rejects bytes without a PDF file signature', async () => {
    await expect(extractPdfText({ bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]) })).rejects.toMatchObject({
      code: 'INVALID_PDF',
    });
  });

  it('rejects malformed PDF bytes', async () => {
    await expect(extractPdfText({ bytes: new Uint8Array(Buffer.from('%PDF-not-a-document', 'ascii')) })).rejects.toMatchObject({
      code: 'INVALID_PDF',
    });
  });

  it('does not log PDF.js diagnostics for malformed uploads', async () => {
    const logMethods = [
      vi.spyOn(console, 'log').mockImplementation(() => undefined),
      vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      vi.spyOn(console, 'error').mockImplementation(() => undefined),
    ];
    try {
      await expect(extractPdfText({ bytes: new Uint8Array(Buffer.from('%PDF-not-a-document', 'ascii')) })).rejects.toMatchObject({
        code: 'INVALID_PDF',
      });
      expect(logMethods.every((method) => method.mock.calls.length === 0)).toBe(true);
    } finally {
      logMethods.forEach((method) => method.mockRestore());
    }
  });

  it('rejects password-protected PDFs without a password', async () => {
    await expect(extractPdfText({ bytes: createPdf(['Private text'], true) })).rejects.toMatchObject({
      code: 'PDF_PASSWORD_REQUIRED',
    });
  });

  it('rejects PDFs that contain no extractable text', async () => {
    await expect(extractPdfText({ bytes: createPdf(['']) })).rejects.toMatchObject({
      code: 'PDF_NO_TEXT',
    });
  });

  it('rejects PDFs larger than 10 MiB before parsing', async () => {
    await expect(extractPdfText({ bytes: new Uint8Array(10 * 1024 * 1024 + 1) })).rejects.toMatchObject({
      code: 'PDF_TOO_LARGE',
    });
  });
});
