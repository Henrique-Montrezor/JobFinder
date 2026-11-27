import { describe, expect, it, vi } from 'vitest';
import type { EvidenceItem, FormatCheck, JobRequirement, ResumeVariant } from '@jobfinder/core';
import type { ResumeAiProvider } from '../ai/resumeAiProvider.js';
import { adaptResume, analyzeResume, type ResumeAnalysisResult } from './analyzeResume.js';

const resumeText = 'Built APIs with TypeScript';
const evidence: EvidenceItem[] = [{ id: 'resume-evidence-1', text: resumeText, source: 'resume' }];
const requirements: JobRequirement[] = [
  { id: 'req-typescript', label: 'TypeScript', priority: 'required', evidenceStatus: 'full', evidenceIds: ['resume-evidence-1'] },
  { id: 'req-react', label: 'React', priority: 'required', evidenceStatus: 'needs_confirmation', evidenceIds: [] },
];
const formatChecks: FormatCheck[] = [{ id: 'standard-sections', passed: true }];
const questions = [{ requirementId: 'req-react', prompt: 'Você possui experiência com React?' }];

function createVariants(evidenceIds: string[] = ['resume-evidence-1'], text = 'Built APIs with TypeScript'): ResumeVariant[] {
  const bullet = { text, evidenceIds };
  return [
    { style: 'source-like', sections: [{ heading: 'Skills', bullets: [bullet] }] },
    { style: 'ats', sections: [{ heading: 'Skills', bullets: [bullet] }] },
  ];
}

function createAnalysis(): ResumeAnalysisResult {
  return {
    resumeText,
    jobText: 'TypeScript and React required',
    outputLanguage: 'en',
    requirements,
    evidence,
    formatChecks,
    questions,
    baseScore: { score: 60, requirementScore: 50, formatScore: 100 },
  };
}

function createProvider(overrides: {
  analysis?: Awaited<ReturnType<ResumeAiProvider['analyze']>>;
  adapt?: (input: Parameters<ResumeAiProvider['adapt']>[0]) => Promise<{ variants: ResumeVariant[] }>;
} = {}): ResumeAiProvider {
  return {
    analyze: vi.fn(async () => overrides.analysis ?? ({ requirements, evidence, formatChecks, questions })),
    adapt: vi.fn(async (input) => overrides.adapt ? overrides.adapt(input) : ({ variants: createVariants() })),
  };
}

describe('analyzeResume', () => {
  it('rejects evidence quotes that are absent from the source resume', async () => {
    const provider = createProvider({
      analysis: {
        requirements,
        evidence: [{ id: 'invented', text: 'Led a React team', source: 'resume' }],
        formatChecks,
        questions,
      },
    });

    await expect(analyzeResume({ resumeText, jobText: 'React required', outputLanguage: 'en' }, { aiProvider: provider }))
      .rejects.toMatchObject({ code: 'UNSUPPORTED_EVIDENCE' });
  });

  it('calculates the deterministic base score from normalized analysis', async () => {
    const provider = createProvider();

    const result = await analyzeResume({ resumeText, jobText: 'TypeScript and React required', outputLanguage: 'en' }, {
      aiProvider: provider,
    });

    expect(result.baseScore).toEqual({ score: 60, requirementScore: 50, formatScore: 100 });
  });
});

describe('adaptResume', () => {
  it('blocks adaptation while experience questions are unanswered', async () => {
    const provider = createProvider();

    await expect(adaptResume({ analysis: createAnalysis(), confirmations: [] }, { aiProvider: provider }))
      .rejects.toMatchObject({ code: 'UNANSWERED_REQUIREMENTS' });
    expect(provider.adapt).not.toHaveBeenCalled();
  });

  it('adds only candidate-confirmed details as evidence and scores both variants', async () => {
    const provider = createProvider({
      adapt: async ({ evidence: availableEvidence }) => {
        const candidateEvidence = availableEvidence.find((item) => item.source === 'candidate-confirmation');
        return { variants: createVariants([candidateEvidence!.id], candidateEvidence!.text) };
      },
    });

    const result = await adaptResume({
      analysis: createAnalysis(),
      confirmations: [{ requirementId: 'req-react', confirmed: true, details: 'Used React in a customer portal' }],
    }, { aiProvider: provider });

    expect(result.evidence).toContainEqual({
      id: 'candidate-confirmation-req-react',
      text: 'Used React in a customer portal',
      source: 'candidate-confirmation',
    });
    expect(result.requirements.find(({ id }) => id === 'req-react')?.evidenceStatus).toBe('confirmed');
    expect(result.variants.map(({ score }) => score.score)).toEqual([100, 100]);
  });

  it('uses only the confirmed skill term when the candidate provides no details', async () => {
    const provider = createProvider({
      adapt: async ({ evidence: availableEvidence }) => {
        const candidateEvidence = availableEvidence.find((item) => item.source === 'candidate-confirmation');
        return { variants: createVariants([candidateEvidence!.id], candidateEvidence!.text) };
      },
    });

    const result = await adaptResume({
      analysis: createAnalysis(),
      confirmations: [{ requirementId: 'req-react', confirmed: true }],
    }, { aiProvider: provider });

    expect(result.evidence.find(({ source }) => source === 'candidate-confirmation')?.text).toBe('React');
  });

  it('rejects generated bullets that cite unknown evidence IDs', async () => {
    const provider = createProvider({ adapt: async () => ({ variants: createVariants(['unknown-evidence']) }) });

    await expect(adaptResume({
      analysis: createAnalysis(),
      confirmations: [{ requirementId: 'req-react', confirmed: false }],
    }, { aiProvider: provider })).rejects.toMatchObject({ code: 'UNSUPPORTED_EVIDENCE' });
  });
});
