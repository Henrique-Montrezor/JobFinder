import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { EvidenceItem, FormatCheck, JobRequirement, Language } from '@jobfinder/core';
import { JobFetchError } from '../jobs/fetchJobDescription.js';
import { fetchJobDescription } from '../jobs/fetchJobDescription.js';
import { ResumeAiProviderError } from '../ai/openAiResumeProvider.js';
import type { ResumeAiProvider } from '../ai/resumeAiProvider.js';
import { adaptResume, analyzeResume, ResumeAnalysisError, type CandidateConfirmation, type ResumeAnalysisResult } from '../analysis/analyzeResume.js';
import { extractPdfText, PdfExtractionError } from '../resume/extractPdfText.js';

const MAX_RESUME_TEXT_LENGTH = 200_000;
const MAX_JOB_TEXT_LENGTH = 100_000;
const MAX_PDF_BYTES = 10 * 1024 * 1024;

const languageSchema = z.enum(['pt', 'en']);
const requirementSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  priority: z.enum(['required', 'preferred']),
  evidenceStatus: z.enum(['full', 'partial', 'missing', 'needs_confirmation', 'confirmed']),
  evidenceIds: z.array(z.string().min(1)),
}).strict();
const evidenceSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  source: z.enum(['resume', 'candidate-confirmation']),
}).strict();
const formatCheckSchema = z.object({ id: z.string().min(1), passed: z.boolean() }).strict();
const questionSchema = z.object({ requirementId: z.string().min(1), prompt: z.string().min(1) }).strict();
const scoreSchema = z.object({ score: z.number(), requirementScore: z.number(), formatScore: z.number() }).strict();

const pastedAnalysisRequestSchema = z.object({
  resumeText: z.string().trim().min(1).max(MAX_RESUME_TEXT_LENGTH),
  outputLanguage: languageSchema,
  aiProcessingConsent: z.literal(true),
  jobUrl: z.string().url().optional(),
  jobDescription: z.string().trim().min(1).max(MAX_JOB_TEXT_LENGTH).optional(),
}).strict().refine((value) => Number(Boolean(value.jobUrl)) + Number(Boolean(value.jobDescription)) === 1, {
  message: 'Provide exactly one job URL or job description.',
});

const analysisStateSchema = z.object({
  resumeText: z.string().trim().min(1).max(MAX_RESUME_TEXT_LENGTH),
  jobText: z.string().trim().min(1).max(MAX_JOB_TEXT_LENGTH),
  outputLanguage: languageSchema,
  requirements: z.array(requirementSchema),
  evidence: z.array(evidenceSchema),
  formatChecks: z.array(formatCheckSchema),
  questions: z.array(questionSchema),
  baseScore: scoreSchema,
}).strict();

const adaptationRequestSchema = z.object({
  analysis: analysisStateSchema,
  confirmations: z.array(z.object({
    requirementId: z.string().min(1),
    confirmed: z.boolean(),
    details: z.string().trim().max(2_000).optional(),
  }).strict()),
}).strict();

export interface AnalysisRouteDependencies {
  aiProvider: ResumeAiProvider;
  fetchJobDescription?: typeof fetchJobDescription;
  extractPdfText?: typeof extractPdfText;
}

function errorResponse(reply: FastifyReply, error: unknown) {
  if (error instanceof ResumeAnalysisError) {
    const statusCode = error.code === 'UNSUPPORTED_EVIDENCE' ? 422 : 400;
    return reply.code(statusCode).send({ error: error.code });
  }
  if (error instanceof ResumeAiProviderError) {
    const statusCode = error.code === 'AI_RATE_LIMITED' ? 429
      : error.code === 'AI_PROVIDER_UNAVAILABLE' || error.code === 'AI_PROVIDER_TIMEOUT' ? 503 : 502;
    return reply.code(statusCode).send({
      error: error.code,
      ...(error.upstreamStatus ? { upstreamStatus: error.upstreamStatus } : {}),
      ...(error.category ? { category: error.category } : {}),
      ...(error.networkCode ? { networkCode: error.networkCode } : {}),
    });
  }
  if (error instanceof JobFetchError) {
    const statusCode = error.code === 'JOB_FETCH_FAILED' ? 502 : 422;
    return reply.code(statusCode).send({ error: error.code });
  }
  if (error instanceof PdfExtractionError) {
    const statusCode = error.code === 'PDF_TOO_LARGE' ? 413 : 400;
    return reply.code(statusCode).send({ error: error.code });
  }
  if (error instanceof Error && (error.name === 'RequestFileTooLargeError' || ('code' in error && error.code === 'FST_REQ_FILE_TOO_LARGE'))) {
    return reply.code(413).send({ error: 'PDF_TOO_LARGE' });
  }
  return reply.code(500).send({ error: 'INTERNAL_ERROR' });
}

async function readMultipart(request: FastifyRequest): Promise<{
  resumeBytes?: Uint8Array;
  resumeText?: string;
  jobUrl?: string;
  jobDescription?: string;
  outputLanguage?: string;
  aiProcessingConsent?: string;
}> {
  const values: Record<string, string> = {};
  let resumeBytes: Uint8Array | undefined;
  let resumeFileCount = 0;

  for await (const part of request.parts()) {
    if (part.type === 'file') {
      if (part.fieldname !== 'resume' || resumeFileCount > 0 || part.mimetype !== 'application/pdf') {
        throw new ResumeAnalysisError('INVALID_ANALYSIS');
      }
      resumeFileCount += 1;
      resumeBytes = new Uint8Array(await part.toBuffer());
      continue;
    }

    if (Object.hasOwn(values, part.fieldname) || typeof part.value !== 'string') {
      throw new ResumeAnalysisError('INVALID_ANALYSIS');
    }
    values[part.fieldname] = part.value;
  }

  const allowedFields = new Set(['resumeText', 'jobUrl', 'jobDescription', 'outputLanguage', 'aiProcessingConsent']);
  if (Object.keys(values).some((key) => !allowedFields.has(key)) || Boolean(resumeBytes) === Boolean(values.resumeText)) {
    throw new ResumeAnalysisError('INVALID_ANALYSIS');
  }

  return {
    ...values,
    ...(resumeBytes ? { resumeBytes } : {}),
    ...(values.resumeText ? { resumeText: values.resumeText } : {}),
  };
}

function parseMultipartFields(fields: Awaited<ReturnType<typeof readMultipart>>) {
  const parsed = z.object({
    outputLanguage: languageSchema,
    aiProcessingConsent: z.literal('true'),
    jobUrl: z.string().url().optional(),
    jobDescription: z.string().trim().min(1).max(MAX_JOB_TEXT_LENGTH).optional(),
  }).strict().safeParse({
    outputLanguage: fields.outputLanguage,
    aiProcessingConsent: fields.aiProcessingConsent,
    ...(fields.jobUrl ? { jobUrl: fields.jobUrl } : {}),
    ...(fields.jobDescription ? { jobDescription: fields.jobDescription } : {}),
  });

  if (!parsed.success || Number(Boolean(parsed.data?.jobUrl)) + Number(Boolean(parsed.data?.jobDescription)) !== 1) {
    throw new ResumeAnalysisError('INVALID_ANALYSIS');
  }
  if (fields.resumeText && fields.resumeText.length > MAX_RESUME_TEXT_LENGTH) {
    throw new ResumeAnalysisError('INVALID_ANALYSIS');
  }
  return parsed.data as {
    outputLanguage: Language;
    aiProcessingConsent: 'true';
    jobUrl?: string;
    jobDescription?: string;
  };
}

async function getJobText(
  input: { jobUrl?: string; jobDescription?: string },
  fetcher: typeof fetchJobDescription,
): Promise<string> {
  if (input.jobDescription) return input.jobDescription;
  if (input.jobUrl) return (await fetcher({ url: input.jobUrl })).text;
  throw new ResumeAnalysisError('INVALID_ANALYSIS');
}

export async function registerAnalysisRoutes(app: FastifyInstance, dependencies: AnalysisRouteDependencies): Promise<void> {
  const fetcher = dependencies.fetchJobDescription ?? fetchJobDescription;
  const pdfExtractor = dependencies.extractPdfText ?? extractPdfText;

  app.post('/analyses', async (request, reply) => {
    try {
      let resumeText: string;
      let jobUrl: string | undefined;
      let jobDescription: string | undefined;
      let outputLanguage: Language;
      let aiProcessingConsent: boolean;

      if (request.isMultipart()) {
        const fields = await readMultipart(request);
        const parsed = parseMultipartFields(fields);
        if (fields.resumeBytes) {
          resumeText = (await pdfExtractor({ bytes: fields.resumeBytes })).text;
        } else if (fields.resumeText) {
          resumeText = fields.resumeText.trim();
        } else {
          throw new ResumeAnalysisError('INVALID_ANALYSIS');
        }
        jobUrl = parsed.jobUrl;
        jobDescription = parsed.jobDescription;
        outputLanguage = parsed.outputLanguage;
        aiProcessingConsent = parsed.aiProcessingConsent === 'true';
      } else {
        const parsed = pastedAnalysisRequestSchema.safeParse(request.body);
        if (!parsed.success) return reply.code(400).send({ error: 'INVALID_ANALYSIS' });
        ({ resumeText, jobUrl, jobDescription, outputLanguage, aiProcessingConsent } = parsed.data);
      }

      if (!aiProcessingConsent) return reply.code(400).send({ error: 'AI_CONSENT_REQUIRED' });
      const jobText = await getJobText({
        ...(jobUrl ? { jobUrl } : {}),
        ...(jobDescription ? { jobDescription } : {}),
      }, fetcher);
      try {
        const result = await analyzeResume({ resumeText, jobText, outputLanguage }, { aiProvider: dependencies.aiProvider });
        return reply.code(200).send(result);
      } catch (error) {
        if (error instanceof ResumeAnalysisError || error instanceof ResumeAiProviderError) return errorResponse(reply, error);
        return reply.code(503).send({ error: 'AI_PROVIDER_UNAVAILABLE' });
      }
    } catch (error) {
      return errorResponse(reply, error);
    }
  });

  app.post('/adaptations', async (request, reply) => {
    const parsed = adaptationRequestSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_ANALYSIS' });

    try {
      const result = await adaptResume(parsed.data as {
        analysis: ResumeAnalysisResult;
        confirmations: CandidateConfirmation[];
      }, { aiProvider: dependencies.aiProvider });
      return reply.code(200).send(result);
    } catch (error) {
      if (error instanceof ResumeAnalysisError || error instanceof ResumeAiProviderError) return errorResponse(reply, error);
      return reply.code(503).send({ error: 'AI_PROVIDER_UNAVAILABLE' });
    }
  });
}
