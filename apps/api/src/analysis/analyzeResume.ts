import {
  scoreCompatibility,
  type EvidenceItem,
  type FormatCheck,
  type JobRequirement,
  type Language,
  type ResumeVariant,
} from '@jobfinder/core';
import type { ResumeAiProvider } from '../ai/resumeAiProvider.js';

export class ResumeAnalysisError extends Error {
  constructor(readonly code: 'INVALID_ANALYSIS' | 'UNSUPPORTED_EVIDENCE' | 'UNANSWERED_REQUIREMENTS') {
    super(code);
    this.name = 'ResumeAnalysisError';
  }
}

export interface ResumeAnalysisResult {
  resumeText: string;
  jobText: string;
  outputLanguage: Language;
  requirements: JobRequirement[];
  evidence: EvidenceItem[];
  formatChecks: FormatCheck[];
  questions: Array<{ requirementId: string; prompt: string }>;
  baseScore: ReturnType<typeof scoreCompatibility>;
}

export interface CandidateConfirmation {
  requirementId: string;
  confirmed: boolean;
  details?: string;
}

export interface ScoredResumeVariant extends ResumeVariant {
  score: ReturnType<typeof scoreCompatibility>;
}

export interface ResumeAdaptationResult {
  baseScore: ReturnType<typeof scoreCompatibility>;
  requirements: JobRequirement[];
  evidence: EvidenceItem[];
  variants: ScoredResumeVariant[];
  recommendations: JobRequirement[];
}

export interface ResumeAnalysisDependencies {
  aiProvider: ResumeAiProvider;
}

function normalizeWhitespace(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

function validateResumeEvidence(resumeText: string, evidence: EvidenceItem[]): Set<string> {
  const normalizedResume = normalizeWhitespace(resumeText);
  const ids = new Set<string>();

  for (const item of evidence) {
    if (!item.id || ids.has(item.id) || !item.text.trim()) {
      throw new ResumeAnalysisError('INVALID_ANALYSIS');
    }
    ids.add(item.id);
    if (item.source !== 'resume' || !normalizedResume.includes(normalizeWhitespace(item.text))) {
      throw new ResumeAnalysisError('UNSUPPORTED_EVIDENCE');
    }
  }

  return ids;
}

function validateRequirements(
  requirements: JobRequirement[],
  questions: Array<{ requirementId: string; prompt: string }>,
  evidenceIds: Set<string>,
): void {
  const requirementIds = new Set(requirements.map(({ id }) => id));
  if (requirementIds.size !== requirements.length) throw new ResumeAnalysisError('INVALID_ANALYSIS');

  for (const requirement of requirements) {
    if (requirement.evidenceIds.some((id) => !evidenceIds.has(id))) {
      throw new ResumeAnalysisError('UNSUPPORTED_EVIDENCE');
    }
  }
  if (questions.some(({ requirementId }) => !requirementIds.has(requirementId))) {
    throw new ResumeAnalysisError('INVALID_ANALYSIS');
  }
}

export async function analyzeResume(
  input: { resumeText: string; jobText: string; outputLanguage: Language },
  dependencies: ResumeAnalysisDependencies,
): Promise<ResumeAnalysisResult> {
  if (!input.resumeText.trim() || !input.jobText.trim()) throw new ResumeAnalysisError('INVALID_ANALYSIS');

  const analysis = await dependencies.aiProvider.analyze(input);
  const evidenceIds = validateResumeEvidence(input.resumeText, analysis.evidence);
  validateRequirements(analysis.requirements, analysis.questions, evidenceIds);

  return {
    ...input,
    ...analysis,
    baseScore: scoreCompatibility({ requirements: analysis.requirements, formatChecks: analysis.formatChecks }),
  };
}

function validateVariants(variants: ResumeVariant[], evidenceIds: Set<string>): void {
  if (variants.length !== 2 || new Set(variants.map(({ style }) => style)).size !== 2) {
    throw new ResumeAnalysisError('INVALID_ANALYSIS');
  }

  const styles = new Set(variants.map(({ style }) => style));
  if (!styles.has('source-like') || !styles.has('ats')) throw new ResumeAnalysisError('INVALID_ANALYSIS');

  for (const variant of variants) {
    if (variant.sections.length === 0) throw new ResumeAnalysisError('INVALID_ANALYSIS');
    for (const section of variant.sections) {
      for (const bullet of section.bullets) {
        if (!bullet.text.trim() || bullet.evidenceIds.length === 0 || bullet.evidenceIds.some((id) => !evidenceIds.has(id))) {
          throw new ResumeAnalysisError('UNSUPPORTED_EVIDENCE');
        }
      }
    }
  }
}

export async function adaptResume(
  input: { analysis: ResumeAnalysisResult; confirmations: CandidateConfirmation[] },
  dependencies: ResumeAnalysisDependencies,
): Promise<ResumeAdaptationResult> {
  const { analysis } = input;
  const sourceEvidenceIds = validateResumeEvidence(analysis.resumeText, analysis.evidence);
  validateRequirements(analysis.requirements, analysis.questions, sourceEvidenceIds);

  const questionIds = new Set(analysis.questions.map(({ requirementId }) => requirementId));
  const confirmationsByRequirement = new Map<string, CandidateConfirmation>();
  for (const confirmation of input.confirmations) {
    if (!questionIds.has(confirmation.requirementId) || confirmationsByRequirement.has(confirmation.requirementId)) {
      throw new ResumeAnalysisError('INVALID_ANALYSIS');
    }
    confirmationsByRequirement.set(confirmation.requirementId, confirmation);
  }
  if ([...questionIds].some((id) => !confirmationsByRequirement.has(id))) {
    throw new ResumeAnalysisError('UNANSWERED_REQUIREMENTS');
  }

  const requirements = analysis.requirements.map((requirement) => {
    const confirmation = confirmationsByRequirement.get(requirement.id);
    if (!confirmation) return requirement;
    if (!confirmation.confirmed) {
      return { ...requirement, evidenceStatus: 'missing' as const, evidenceIds: [] };
    }

    const evidenceId = `candidate-confirmation-${encodeURIComponent(requirement.id)}`;
    return { ...requirement, evidenceStatus: 'confirmed' as const, evidenceIds: [...requirement.evidenceIds, evidenceId] };
  });

  const candidateEvidence: EvidenceItem[] = [...confirmationsByRequirement.values()]
    .filter(({ confirmed }) => confirmed)
    .map((confirmation) => {
      const requirement = requirements.find(({ id }) => id === confirmation.requirementId)!;
      return {
        id: `candidate-confirmation-${encodeURIComponent(requirement.id)}`,
        text: confirmation.details?.trim() || requirement.label,
        source: 'candidate-confirmation',
      };
    });
  const evidence = [...analysis.evidence, ...candidateEvidence];
  const availableEvidenceIds = new Set(evidence.map(({ id }) => id));
  const aiResult = await dependencies.aiProvider.adapt({
    resumeText: analysis.resumeText,
    jobText: analysis.jobText,
    requirements,
    evidence,
    confirmations: input.confirmations,
    outputLanguage: analysis.outputLanguage,
  });
  validateVariants(aiResult.variants, availableEvidenceIds);

  const atsFormatChecks: FormatCheck[] = [
    { id: 'standard-headings', passed: true },
    { id: 'single-column', passed: true },
    { id: 'machine-readable-text', passed: true },
  ];
  const variants = aiResult.variants.map((variant) => ({
    ...variant,
    score: scoreCompatibility({
      requirements,
      formatChecks: variant.style === 'ats' ? atsFormatChecks : analysis.formatChecks,
    }),
  }));

  return {
    baseScore: scoreCompatibility({ requirements: analysis.requirements, formatChecks: analysis.formatChecks }),
    requirements,
    evidence,
    variants,
    recommendations: requirements.filter(({ evidenceStatus }) => evidenceStatus === 'missing' || evidenceStatus === 'needs_confirmation'),
  };
}
