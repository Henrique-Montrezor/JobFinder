import { describe, expect, it } from 'vitest';
import { scoreCompatibility } from './scoreCompatibility.js';

describe('scoreCompatibility', () => {
  it('weights required evidence more than preferred evidence and combines format checks', () => {
    const result = scoreCompatibility({
      requirements: [
        { id: 'required-full', label: 'TypeScript', priority: 'required', evidenceStatus: 'full', evidenceIds: ['resume-1'] },
        { id: 'preferred-partial', label: 'React', priority: 'preferred', evidenceStatus: 'partial', evidenceIds: ['resume-2'] },
        { id: 'required-missing', label: 'PostgreSQL', priority: 'required', evidenceStatus: 'missing', evidenceIds: [] },
      ],
      formatChecks: [
        { id: 'sections', passed: true },
        { id: 'single-column', passed: false },
      ],
    });

    expect(result).toEqual({ score: 50, requirementScore: 50, formatScore: 50 });
  });

  it('counts candidate-confirmed experience as full evidence', () => {
    const result = scoreCompatibility({
      requirements: [
        { id: 'confirmed', label: 'React', priority: 'required', evidenceStatus: 'confirmed', evidenceIds: ['candidate-1'] },
        { id: 'missing', label: 'AWS', priority: 'preferred', evidenceStatus: 'missing', evidenceIds: [] },
      ],
      formatChecks: [
        { id: 'contact', passed: true },
        { id: 'sections', passed: true },
      ],
    });

    expect(result).toEqual({ score: 80, requirementScore: 75, formatScore: 100 });
  });

  it('treats requirements that still need confirmation as unmatched', () => {
    const result = scoreCompatibility({
      requirements: [
        { id: 'question', label: 'Docker', priority: 'required', evidenceStatus: 'needs_confirmation', evidenceIds: [] },
      ],
      formatChecks: [{ id: 'sections', passed: true }],
    });

    expect(result).toEqual({ score: 20, requirementScore: 0, formatScore: 100 });
  });

  it('returns zero for empty scoring dimensions', () => {
    expect(scoreCompatibility({ requirements: [], formatChecks: [] })).toEqual({
      score: 0,
      requirementScore: 0,
      formatScore: 0,
    });
  });

  it('returns the same score for identical normalized inputs', () => {
    const input = {
      requirements: [
        { id: 'required', label: 'Node.js', priority: 'required' as const, evidenceStatus: 'partial' as const, evidenceIds: ['resume-1'] },
        { id: 'preferred', label: 'AWS', priority: 'preferred' as const, evidenceStatus: 'full' as const, evidenceIds: ['resume-2'] },
      ],
      formatChecks: [{ id: 'sections', passed: true }],
    };

    expect(scoreCompatibility(input)).toEqual({ score: 70, requirementScore: 62.5, formatScore: 100 });
    expect(scoreCompatibility(input)).toEqual({ score: 70, requirementScore: 62.5, formatScore: 100 });
  });
});
