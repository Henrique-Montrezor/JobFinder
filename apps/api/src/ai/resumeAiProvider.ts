import type { EvidenceItem, FormatCheck, JobRequirement, Language, ResumeVariant } from '@jobfinder/core';

export interface ResumeAiProvider {
  analyze(input: {
    resumeText: string;
    jobText: string;
    outputLanguage: Language;
  }): Promise<{
    requirements: JobRequirement[];
    evidence: EvidenceItem[];
    formatChecks: FormatCheck[];
    questions: Array<{ requirementId: string; prompt: string }>;
  }>;

  adapt(input: {
    resumeText: string;
    jobText: string;
    requirements: JobRequirement[];
    evidence: EvidenceItem[];
    confirmations: Array<{ requirementId: string; confirmed: boolean; details?: string }>;
    outputLanguage: Language;
  }): Promise<{ variants: ResumeVariant[] }>;
}
