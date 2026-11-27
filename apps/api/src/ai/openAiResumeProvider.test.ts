import { describe, expect, it, vi } from 'vitest';
import OpenAI from 'openai';
import { OpenAiResumeProvider } from './openAiResumeProvider.js';

const sourceEvidence = [{ id: 'resume-1', text: 'Built APIs with TypeScript', source: 'resume' as const }];

function providerFor(response: unknown): OpenAiResumeProvider {
  return new OpenAiResumeProvider({
    apiKey: 'test-key',
    model: 'test-model',
    completeJson: async () => JSON.stringify(response),
  });
}

describe('OpenAiResumeProvider', () => {
  it('retries a transient Google 503 only once', async () => {
    let attempts = 0;
    const provider = new OpenAiResumeProvider({ provider: 'gemini', apiKey: 'fake-key', fetch: async () => {
      attempts += 1;
      if (attempts === 1) return new Response(JSON.stringify({ error: { message: 'Unavailable' } }), { status: 503, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        outputLanguage: 'en', requirements: [], evidence: [], formatChecks: [], questions: [],
      }) } }] }), { headers: { 'content-type': 'application/json' } });
    } });
    await expect(provider.analyze({ resumeText: 'TypeScript', jobText: 'Engineer', outputLanguage: 'en' })).resolves.toMatchObject({ requirements: [] });
    expect(attempts).toBe(2);
  });

  it('stops after two attempts when Google keeps returning 503', async () => {
    let attempts = 0;
    const provider = new OpenAiResumeProvider({ provider: 'gemini', apiKey: 'fake-key', fetch: async () => {
      attempts += 1;
      return new Response(JSON.stringify({ error: { message: 'Unavailable' } }), { status: 503, headers: { 'content-type': 'application/json' } });
    } });
    await expect(provider.analyze({ resumeText: 'TypeScript', jobText: 'Engineer', outputLanguage: 'en' })).rejects.toMatchObject({ code: 'AI_PROVIDER_UNAVAILABLE' });
    expect(attempts).toBe(2);
  });

  it('identifies SDK timeouts without leaking error contents', async () => {
    const provider = new OpenAiResumeProvider({ apiKey: 'fake-key', model: 'test-model', completeJson: async () => {
      throw new OpenAI.APIConnectionTimeoutError();
    } });
    await expect(provider.analyze({ resumeText: 'TypeScript', jobText: 'Engineer', outputLanguage: 'en' }))
      .rejects.toMatchObject({ code: 'AI_PROVIDER_TIMEOUT', category: 'connection', networkCode: 'ETIMEDOUT' });
  });

  it('exposes only an allowlisted network failure code', async () => {
    const provider = new OpenAiResumeProvider({
      provider: 'gemini', apiKey: 'fake-key', fetch: async () => {
        throw new TypeError('sensitive connection details', { cause: Object.assign(new Error('private data'), { code: 'UND_ERR_CONNECT_TIMEOUT' }) });
      },
    });
    await expect(provider.analyze({ resumeText: 'TypeScript', jobText: 'Engineer', outputLanguage: 'en' }))
      .rejects.toMatchObject({ category: 'connection', networkCode: 'UND_ERR_CONNECT_TIMEOUT' });
  });

  it('sends the complete analysis schema to Gemini', async () => {
    let format: { type: string; json_schema?: { schema: { required: string[] } } } | undefined;
    const provider = new OpenAiResumeProvider({
      provider: 'gemini', apiKey: 'fake-key',
      fetch: async (_url, init) => {
        format = JSON.parse(String(init?.body)).response_format;
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          outputLanguage: 'en', requirements: [], evidence: [], formatChecks: [], questions: [],
        }) } }] }), { headers: { 'content-type': 'application/json' } });
      },
    });
    await provider.analyze({ resumeText: 'TypeScript', jobText: 'Engineer', outputLanguage: 'en' });
    expect(format?.type).toBe('json_schema');
    expect(format?.json_schema?.schema.required).toEqual(expect.arrayContaining(['requirements', 'evidence', 'formatChecks', 'questions', 'outputLanguage']));
  });

  it.each([[401, 'AI_AUTHENTICATION_FAILED'], [429, 'AI_RATE_LIMITED'], [404, 'AI_MODEL_UNAVAILABLE']])('classifies HTTP %s without exposing the upstream body', async (status, code) => {
    const provider = new OpenAiResumeProvider({
      provider: 'gemini', apiKey: 'fake-key',
      fetch: async () => new Response(JSON.stringify({ error: { message: 'sensitive upstream body' } }), {
        status: Number(status), headers: { 'content-type': 'application/json' },
      }),
    });
    await expect(provider.analyze({ resumeText: 'TypeScript', jobText: 'Engineer', outputLanguage: 'en' }))
      .rejects.toMatchObject({ code });
  });

  it('uses the Gemini endpoint and model with a server-side API key', async () => {
    let requestedUrl = '';
    let requestedModel = '';
    const provider = new OpenAiResumeProvider({
      provider: 'gemini',
      apiKey: 'fake-gemini-key',
      model: 'gemini-2.5-flash',
      fetch: async (url, init) => {
        requestedUrl = String(url);
        requestedModel = JSON.parse(String(init?.body)).model;
        return new Response(JSON.stringify({
          choices: [{ message: { content: JSON.stringify({
            outputLanguage: 'en', requirements: [], evidence: [], formatChecks: [], questions: [],
          }) } }],
        }), { headers: { 'content-type': 'application/json' } });
      },
    });

    await provider.analyze({ resumeText: 'TypeScript', jobText: 'Engineer', outputLanguage: 'en' });
    expect(requestedUrl).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    expect(requestedModel).toBe('gemini-2.5-flash');
  });

  it('retries an unavailable Gemini model once using a listed stable Flash model', async () => {
    const requestedModels: string[] = [];
    const provider = new OpenAiResumeProvider({
      provider: 'gemini', apiKey: 'fake-key', model: 'gemini-retired-flash',
      fetch: async (url, init) => {
        if (String(url).endsWith('/models')) {
          return new Response(JSON.stringify({ data: [
            { id: 'gemini-3-flash-preview' }, { id: 'gemini-2.5-flash' }, { id: 'gemini-2.5-flash-image' },
          ] }), { headers: { 'content-type': 'application/json' } });
        }
        const requestedModel = JSON.parse(String(init?.body)).model;
        requestedModels.push(requestedModel);
        if (requestedModel === 'gemini-retired-flash') {
          return new Response(JSON.stringify({ error: { message: 'Not found' } }), { status: 404, headers: { 'content-type': 'application/json' } });
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          outputLanguage: 'en', requirements: [], evidence: [], formatChecks: [], questions: [],
        }) } }] }), { headers: { 'content-type': 'application/json' } });
      },
    });
    await provider.analyze({ resumeText: 'TypeScript', jobText: 'Engineer', outputLanguage: 'en' });
    expect(requestedModels).toEqual(['gemini-retired-flash', 'gemini-2.5-flash']);
  });

  it('returns structured analysis in the selected language', async () => {
    const provider = providerFor({
      outputLanguage: 'pt',
      requirements: [{ id: 'req-1', label: 'TypeScript', priority: 'required', evidenceStatus: 'full', evidenceIds: ['resume-1'] }],
      evidence: sourceEvidence,
      formatChecks: [{ id: 'standard-sections', passed: true }],
      questions: [],
    });

    const result = await provider.analyze({ resumeText: 'Built APIs with TypeScript', jobText: 'TypeScript required', outputLanguage: 'pt' });

    expect(result.requirements[0]?.evidenceStatus).toBe('full');
    expect(result.evidence).toEqual(sourceEvidence);
    expect(result.questions).toEqual([]);
  });

  it('rejects malformed structured analysis', async () => {
    const provider = providerFor({ outputLanguage: 'pt', requirements: [] });

    await expect(provider.analyze({ resumeText: 'resume', jobText: 'job', outputLanguage: 'pt' })).rejects.toMatchObject({
      code: 'AI_INVALID_RESPONSE',
    });
  });

  it('rejects a response in a different language than requested', async () => {
    const provider = providerFor({
      outputLanguage: 'en',
      requirements: [],
      evidence: [],
      formatChecks: [],
      questions: [],
    });

    await expect(provider.analyze({ resumeText: 'currículo', jobText: 'vaga', outputLanguage: 'pt' })).rejects.toMatchObject({
      code: 'AI_INVALID_RESPONSE',
    });
  });

  it('rejects analysis requirements that cite unknown evidence', async () => {
    const provider = providerFor({
      outputLanguage: 'en',
      requirements: [{ id: 'req-1', label: 'React', priority: 'required', evidenceStatus: 'full', evidenceIds: ['invented'] }],
      evidence: sourceEvidence,
      formatChecks: [],
      questions: [],
    });

    await expect(provider.analyze({ resumeText: 'TypeScript', jobText: 'React', outputLanguage: 'en' })).rejects.toMatchObject({
      code: 'AI_INVALID_RESPONSE',
    });
  });

  it('generates exactly the two requested variants with cited evidence', async () => {
    const bullet = { text: 'Built APIs with TypeScript', evidenceIds: ['resume-1'] };
    const provider = providerFor({
      outputLanguage: 'en',
      variants: [
        { style: 'source-like', sections: [{ heading: 'Experience', bullets: [bullet] }] },
        { style: 'ats', sections: [{ heading: 'Experience', bullets: [bullet] }] },
      ],
    });

    const result = await provider.adapt({
      resumeText: 'Built APIs with TypeScript',
      jobText: 'TypeScript required',
      requirements: [],
      evidence: sourceEvidence,
      confirmations: [],
      outputLanguage: 'en',
    });

    expect(result.variants.map(({ style }) => style).sort()).toEqual(['ats', 'source-like']);
    expect(result.variants.every((variant) => variant.sections[0]?.bullets[0]?.evidenceIds.includes('resume-1'))).toBe(true);
  });

  it('rejects adaptation bullets without evidence citations', async () => {
    const provider = providerFor({
      outputLanguage: 'en',
      variants: [
        { style: 'source-like', sections: [{ heading: 'Experience', bullets: [{ text: 'Built APIs', evidenceIds: [] }] }] },
        { style: 'ats', sections: [{ heading: 'Experience', bullets: [{ text: 'Built APIs', evidenceIds: ['resume-1'] }] }] },
      ],
    });

    await expect(provider.adapt({
      resumeText: 'Built APIs with TypeScript',
      jobText: 'Build APIs',
      requirements: [],
      evidence: sourceEvidence,
      confirmations: [],
      outputLanguage: 'en',
    })).rejects.toMatchObject({ code: 'AI_INVALID_RESPONSE' });
  });

  it('rejects unavailable provider configuration', () => {
    expect(() => new OpenAiResumeProvider({ apiKey: '', model: '' })).toThrowError(/OPENAI_API_KEY and OPENAI_MODEL/);
  });

  it('sanitizes provider errors without logging input content', async () => {
    const provider = new OpenAiResumeProvider({
      apiKey: 'test-key',
      model: 'test-model',
      completeJson: async () => { throw new Error('private resume contents'); },
    });
    const logMethods = [
      vi.spyOn(console, 'log').mockImplementation(() => undefined),
      vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      vi.spyOn(console, 'error').mockImplementation(() => undefined),
    ];

    try {
      await expect(provider.analyze({ resumeText: 'private resume contents', jobText: 'job', outputLanguage: 'en' }))
        .rejects.toMatchObject({ code: 'AI_PROVIDER_UNAVAILABLE' });
      expect(logMethods.every((method) => method.mock.calls.length === 0)).toBe(true);
    } finally {
      logMethods.forEach((method) => method.mockRestore());
    }
  });
});
