import type { FormatCheck, JobRequirement } from '../types.js';

export function scoreCompatibility(input: {
  requirements: JobRequirement[];
  formatChecks: FormatCheck[];
}): { score: number; requirementScore: number; formatScore: number } {
  const requirementWeight = (priority: JobRequirement['priority']): number =>
    priority === 'required' ? 3 : 1;

  const evidenceValue = (status: JobRequirement['evidenceStatus']): number => {
    switch (status) {
      case 'full':
      case 'confirmed':
        return 1;
      case 'partial':
        return 0.5;
      case 'missing':
      case 'needs_confirmation':
        return 0;
    }
  };

  const totalRequirementWeight = input.requirements.reduce(
    (total, requirement) => total + requirementWeight(requirement.priority),
    0,
  );
  const matchedRequirementWeight = input.requirements.reduce(
    (total, requirement) =>
      total + requirementWeight(requirement.priority) * evidenceValue(requirement.evidenceStatus),
    0,
  );
  const requirementScore = totalRequirementWeight === 0
    ? 0
    : (matchedRequirementWeight / totalRequirementWeight) * 100;
  const passedFormatChecks = input.formatChecks.filter((check) => check.passed).length;
  const formatScore = input.formatChecks.length === 0
    ? 0
    : (passedFormatChecks / input.formatChecks.length) * 100;

  return {
    score: Math.round(0.8 * requirementScore + 0.2 * formatScore),
    requirementScore,
    formatScore,
  };
}
