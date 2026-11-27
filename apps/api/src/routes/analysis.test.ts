import { Writable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import type { EvidenceItem, FormatCheck, JobRequirement, ResumeVariant } from '@jobfinder/core';
import type { ResumeAiProvider } from '../ai/resumeAiProvider.js';
import { ResumeAiProviderError } from '../ai/openAiResumeProvider.js';
import { PdfExtractionError } from '../resume/extractPdfText.js';
import { JobFetchError } from '../jobs/fetchJobDescription.js';
import { buildApp } from '../app.js';

const resumeText = 'Built APIs with TypeScript';
const evidence: EvidenceItem[] = [{ id: 'resume-1', text: resumeText, source: 'resume' }];
const requirements: JobRequirement[] = [{
  id: 'req-1',
  label: 'TypeScript',
  priority: 'required',
  evidenceStatus: 'full',
  evidenceIds: ['resume-1'],
}];
const formatChecks: FormatCheck[] = [{ id: 'sections', passed: true }];
const variants: ResumeVariant[] = [
  { style: 'source-like', sections: [{ heading: 'Skills', bullets: [{ text: 'Built APIs with TypeScript', evidenceIds: ['resume-1'] }] }] },
  { style: 'ats', sections: [{ heading: 'Skills', bullets: [{ text: 'Built APIs with TypeScript', evidenceIds: ['resume-1'] }] }] },
];

function createProvider(): ResumeAiProvider {
  return {
    analyze: vi.fn(async () => ({ requirements, evidence, formatChecks, questions: [] })),
    adapt: vi.fn(async () => ({ variants })),
  };
}

function createLogStream(chunks: string[]): Writable {
  return new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
}

function multipart(fields: Record<string, string>, file?: { name: string; type: string; content: string }): { body: string; contentType: string } {
  const boundary = 'jobfinder-test-boundary';
  const parts = Object.entries(fields).map(([name, value]) =>
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
  );
  if (file) {
    parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="resume"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n${file.content}\r\n`);
  }
  parts.push(`--${boundary}--\r\n`);
  return { body: parts.join(''), contentType: `multipart/form-data; boundary=${boundary}` };
}

describe('analysis routes', () => {
  it('preserves an invalid AI response as 502 rather than claiming provider unavailability', async () => {
    const app = buildApp({ aiProvider: {
      analyze: async () => { throw new ResumeAiProviderError('AI_INVALID_RESPONSE', 'private response details'); },
      adapt: async () => { throw new ResumeAiProviderError('AI_INVALID_RESPONSE', 'private response details'); },
    } });
    try {
      const response = await app.inject({ method: 'POST', url: '/analyses', payload: {
        resumeText, jobDescription: 'TypeScript required', outputLanguage: 'en', aiProcessingConsent: true,
      } });
      expect(response.statusCode).toBe(502);
      expect(response.json()).toEqual({ error: 'AI_INVALID_RESPONSE' });
    } finally { await app.close(); }
  });

  it('POST /analyses accepts pasted text with consent and a job description', async () => {
    const app = buildApp({ aiProvider: createProvider() });
    const response = await app.inject({
      method: 'POST',
      url: '/analyses',
      payload: { resumeText, jobDescription: 'TypeScript required', outputLanguage: 'en', aiProcessingConsent: true },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      resumeText,
      jobText: 'TypeScript required',
      baseScore: { score: 100 },
      questions: [],
    });
    await app.close();
  });

  it('POST /analyses rejects missing consent before invoking AI', async () => {
    const provider = createProvider();
    const app = buildApp({ aiProvider: provider });
    const response = await app.inject({
      method: 'POST',
      url: '/analyses',
      payload: { resumeText, jobDescription: 'TypeScript required', outputLanguage: 'en' },
    });

    expect(response.statusCode).toBe(400);
    expect(provider.analyze).not.toHaveBeenCalled();
    await app.close();
  });

  it('POST /analyses requires exactly one job source', async () => {
    const provider = createProvider();
    const app = buildApp({ aiProvider: provider });
    const response = await app.inject({
      method: 'POST',
      url: '/analyses',
      payload: { resumeText, jobUrl: 'https://jobs.example/role', jobDescription: 'Role', outputLanguage: 'en', aiProcessingConsent: true },
    });

    expect(response.statusCode).toBe(400);
    expect(provider.analyze).not.toHaveBeenCalled();
    await app.close();
  });

  it('POST /analyses accepts PDF multipart uploads through the injected extractor', async () => {
    const provider = createProvider();
    const extractPdfText = vi.fn(async () => ({ text: resumeText, pageCount: 1 }));
    const app = buildApp({ aiProvider: provider, extractPdfText });
    const form = multipart({
      jobDescription: 'TypeScript required',
      outputLanguage: 'en',
      aiProcessingConsent: 'true',
    }, { name: 'resume.pdf', type: 'application/pdf', content: '%PDF-1.7 mock' });
    const response = await app.inject({
      method: 'POST',
      url: '/analyses',
      headers: { 'content-type': form.contentType },
      payload: form.body,
    });

    expect(response.statusCode).toBe(200);
    expect(extractPdfText).toHaveBeenCalledOnce();
    expect(response.json().resumeText).toBe(resumeText);
    await app.close();
  });

  it('POST /analyses rejects uploads above 10 MiB before invoking AI', async () => {
    const provider = createProvider();
    const extractPdfText = vi.fn(async () => ({ text: resumeText, pageCount: 1 }));
    const app = buildApp({ aiProvider: provider, extractPdfText });
    const form = multipart({ jobDescription: 'Role', outputLanguage: 'en', aiProcessingConsent: 'true' }, {
      name: 'resume.pdf',
      type: 'application/pdf',
      content: `${'%PDF-1.7 '.padEnd(10 * 1024 * 1024 + 1, 'x')}`,
    });
    const response = await app.inject({
      method: 'POST',
      url: '/analyses',
      headers: { 'content-type': form.contentType },
      payload: form.body,
    });

    expect(response.statusCode).toBe(413);
    expect(extractPdfText).not.toHaveBeenCalled();
    expect(provider.analyze).not.toHaveBeenCalled();
    await app.close();
  });

  it('POST /analyses returns a safe error for an unreadable PDF', async () => {
    const provider = createProvider();
    const app = buildApp({
      aiProvider: provider,
      extractPdfText: async () => { throw new PdfExtractionError('INVALID_PDF', 'private parser diagnostics'); },
    });
    const form = multipart({ jobDescription: 'Role', outputLanguage: 'en', aiProcessingConsent: 'true' }, {
      name: 'resume.pdf', type: 'application/pdf', content: '%PDF-invalid',
    });
    const response = await app.inject({
      method: 'POST',
      url: '/analyses',
      headers: { 'content-type': form.contentType },
      payload: form.body,
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'INVALID_PDF' });
    expect(response.body).not.toContain('private parser diagnostics');
    expect(provider.analyze).not.toHaveBeenCalled();
    await app.close();
  });

  it('POST /analyses returns a safe error when a job page is unavailable', async () => {
    const provider = createProvider();
    const app = buildApp({
      aiProvider: provider,
      fetchJobDescription: async () => { throw new JobFetchError('JOB_FETCH_FAILED', 'private upstream response'); },
    });
    const response = await app.inject({
      method: 'POST',
      url: '/analyses',
      payload: { resumeText, jobUrl: 'https://jobs.example/role?secret=token', outputLanguage: 'en', aiProcessingConsent: true },
    });

    expect(response.statusCode).toBe(502);
    expect(response.body).not.toContain('private upstream response');
    expect(provider.analyze).not.toHaveBeenCalled();
    await app.close();
  });

  it('POST /adaptations returns both scored variants', async () => {
    const provider = createProvider();
    const app = buildApp({ aiProvider: provider });
    const analysis = {
      resumeText,
      jobText: 'TypeScript required',
      outputLanguage: 'en',
      requirements,
      evidence,
      formatChecks,
      questions: [],
      baseScore: { score: 100, requirementScore: 100, formatScore: 100 },
    };
    const response = await app.inject({
      method: 'POST',
      url: '/adaptations',
      payload: { analysis, confirmations: [] },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().variants.map((variant: { style: string; score: { score: number } }) => [variant.style, variant.score.score]))
      .toEqual([['source-like', 100], ['ats', 100]]);
    await app.close();
  });

  it('does not log resume text, URL query values, or provider errors', async () => {
    const chunks: string[] = [];
    const app = buildApp({
      aiProvider: { analyze: async () => { throw new Error('private resume contents'); }, adapt: vi.fn() },
      fetchJobDescription: async () => ({ canonicalUrl: 'https://jobs.example/role', title: 'Role', text: 'Role' }),
      logStream: createLogStream(chunks),
    });
    const response = await app.inject({
      method: 'POST',
      url: '/analyses?access_token=secret-query-value',
      payload: { resumeText: 'private resume contents', jobUrl: 'https://jobs.example/role?secret=job-token', outputLanguage: 'en', aiProcessingConsent: true },
    });
    await app.close();

    expect(response.statusCode).toBe(503);
    const logs = chunks.join('');
    expect(logs).not.toContain('private resume contents');
    expect(logs).not.toContain('secret-query-value');
    expect(logs).not.toContain('job-token');
    expect(logs).not.toContain('private resume contents');
  });
});
