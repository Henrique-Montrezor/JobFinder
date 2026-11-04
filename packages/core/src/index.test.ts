import { describe, expect, it } from 'vitest';
import type { ResumeDocument } from './index.js';

describe('core baseline', () => {
  it('compiles domain types', () => {
    const resume: ResumeDocument = { language: 'pt', rawText: 'Desenvolvedor TypeScript' };
    expect(resume.language).toBe('pt');
  });
});
