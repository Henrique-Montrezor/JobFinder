import { z } from 'zod';

const evidenceItemSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  source: z.literal('resume'),
}).strict();

const jobRequirementSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  priority: z.enum(['required', 'preferred']),
  evidenceStatus: z.enum(['full', 'partial', 'missing', 'needs_confirmation']),
  evidenceIds: z.array(z.string().min(1)),
}).strict();

const formatCheckSchema = z.object({
  id: z.string().min(1),
  passed: z.boolean(),
}).strict();

const questionSchema = z.object({
  requirementId: z.string().min(1),
  prompt: z.string().min(1),
}).strict();

const resumeBulletSchema = z.object({
  text: z.string().min(1),
  evidenceIds: z.array(z.string().min(1)).min(1),
}).strict();

const resumeVariantSchema = z.object({
  style: z.enum(['source-like', 'ats']),
  sections: z.array(z.object({
    heading: z.string().min(1),
    bullets: z.array(resumeBulletSchema),
  }).strict()).min(1),
}).strict();

export const analysisResponseSchema = z.object({
  outputLanguage: z.enum(['pt', 'en']),
  requirements: z.array(jobRequirementSchema),
  evidence: z.array(evidenceItemSchema),
  formatChecks: z.array(formatCheckSchema),
  questions: z.array(questionSchema),
}).strict().superRefine((response, context) => {
  const evidenceIds = new Set(response.evidence.map(({ id }) => id));
  const requirementIds = new Set(response.requirements.map(({ id }) => id));

  if (evidenceIds.size !== response.evidence.length) {
    context.addIssue({ code: 'custom', message: 'Evidence IDs must be unique.' });
  }
  if (requirementIds.size !== response.requirements.length) {
    context.addIssue({ code: 'custom', message: 'Requirement IDs must be unique.' });
  }
  response.requirements.forEach((requirement) => {
    if (requirement.evidenceIds.some((id) => !evidenceIds.has(id))) {
      context.addIssue({ code: 'custom', message: 'Requirement cites unknown evidence.' });
    }
  });
  response.questions.forEach((question) => {
    if (!requirementIds.has(question.requirementId)) {
      context.addIssue({ code: 'custom', message: 'Question cites an unknown requirement.' });
    }
  });
});

export const adaptationResponseSchema = z.object({
  outputLanguage: z.enum(['pt', 'en']),
  variants: z.array(resumeVariantSchema).length(2),
}).strict().superRefine((response, context) => {
  const styles = new Set(response.variants.map(({ style }) => style));
  if (styles.size !== 2 || !styles.has('source-like') || !styles.has('ats')) {
    context.addIssue({ code: 'custom', message: 'Both resume styles must be present exactly once.' });
  }
});
