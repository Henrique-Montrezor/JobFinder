export type Language = 'pt' | 'en';

export interface ResumeDocument {
  language: Language;
  rawText: string;
}

export interface JobPosting {
  title: string;
  description: string;
  sourceUrl?: string;
}

export interface EvidenceItem {
  id: string;
  text: string;
  source: 'resume' | 'candidate-confirmation';
}

export interface JobRequirement {
  id: string;
  label: string;
  priority: 'required' | 'preferred';
  evidenceStatus: 'full' | 'partial' | 'missing' | 'needs_confirmation' | 'confirmed';
  evidenceIds: string[];
}

export interface ResumeVariant {
  style: 'source-like' | 'ats';
  sections: Array<{
    heading: string;
    bullets: Array<{ text: string; evidenceIds: string[] }>;
  }>;
}

export interface FormatCheck {
  id: string;
  passed: boolean;
}
