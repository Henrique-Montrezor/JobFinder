import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const MAX_PDF_BYTES = 10 * 1024 * 1024;

export type PdfExtractionErrorCode =
  | 'PDF_TOO_LARGE'
  | 'INVALID_PDF'
  | 'PDF_PASSWORD_REQUIRED'
  | 'PDF_NO_TEXT';

export class PdfExtractionError extends Error {
  constructor(readonly code: PdfExtractionErrorCode, message: string) {
    super(message);
    this.name = 'PdfExtractionError';
  }
}

export async function extractPdfText(input: {
  bytes: Uint8Array;
}): Promise<{ text: string; pageCount: number }> {
  if (input.bytes.byteLength > MAX_PDF_BYTES) {
    throw new PdfExtractionError('PDF_TOO_LARGE', 'PDF exceeds the 10 MiB upload limit.');
  }

  const header = Buffer.from(input.bytes.subarray(0, 1024)).toString('ascii');
  if (!header.includes('%PDF-')) {
    throw new PdfExtractionError('INVALID_PDF', 'File does not have a PDF signature.');
  }

  const loadingTask = getDocument({ data: input.bytes.slice(), verbosity: 0 });

  try {
    const document = await loadingTask.promise;
    const pages: string[] = [];

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .replace(/[\t\f\v ]+/g, ' ')
          .trim();
        if (text) pages.push(text);
      } finally {
        page.cleanup();
      }
    }

    const text = pages.join('\n').trim();
    if (!text) {
      throw new PdfExtractionError('PDF_NO_TEXT', 'PDF contains no extractable text.');
    }

    return { text, pageCount: document.numPages };
  } catch (error) {
    if (error instanceof PdfExtractionError) throw error;
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new PdfExtractionError('PDF_PASSWORD_REQUIRED', 'PDF requires a password.');
    }
    throw new PdfExtractionError('INVALID_PDF', 'PDF could not be read.');
  } finally {
    await loadingTask.destroy().catch(() => undefined);
  }
}
