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
