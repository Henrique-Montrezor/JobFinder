import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ResumeVariant } from '@jobfinder/core';
import { createResumePdf, downloadResumePdf, getResumeTitle } from './ResumePdf.js';

const sourceLike: ResumeVariant = {
  style: 'source-like',
  sections: [
    { heading: 'Profile', bullets: [{ text: 'Product engineer', evidenceIds: ['resume-1'] }] },
    { heading: 'Experience', bullets: [{ text: 'Built reliable APIs', evidenceIds: ['resume-2'] }] },
  ],
};
const ats: ResumeVariant = { ...sourceLike, style: 'ats' };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('ResumePdf', () => {
  it('creates non-empty PDFs for both resume styles', async () => {
    const sourcePdf = await createResumePdf(sourceLike, 'pt');
    const atsPdf = await createResumePdf(ats, 'en');

    expect(sourcePdf.type).toBe('application/pdf');
    expect(sourcePdf.size).toBeGreaterThan(100);
    expect(atsPdf.type).toBe('application/pdf');
    expect(atsPdf.size).toBeGreaterThan(100);
  });

  it('uses the requested language for document headings', () => {
    expect(getResumeTitle('pt')).toBe('Currículo adaptado');
    expect(getResumeTitle('en')).toBe('Tailored resume');
  });

  it('rejects variants with no printable sections', async () => {
    await expect(createResumePdf({ style: 'ats', sections: [] }, 'en')).rejects.toThrow('Resume has no printable content.');
  });

  it('uses a fixed, non-identifying filename when downloading', () => {
    const blob = new Blob(['%PDF'], { type: 'application/pdf' });
    const createObjectURL = vi.fn(() => 'blob:jobfinder-resume');
    const revokeObjectURL = vi.fn();
    const clickedAnchors: HTMLAnchorElement[] = [];
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clickedAnchors.push(this);
    });

    downloadResumePdf(blob, 'source-like');

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(clickedAnchors[0]?.download).toBe('JobFinder-resume-source-like.pdf');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:jobfinder-resume');
  });
});
