# Fase 1 ATS Resume Analyzer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver an anonymous, bilingual workflow that analyzes a resume against one job, asks the candidate to confirm missing experience, and produces an explainable score plus two downloadable resume designs.

**Architecture:** Keep normalization and deterministic scoring in `packages/core`; keep PDF parsing, public job-page fetching, and a replaceable AI provider in `apps/api`. The API remains stateless: the browser holds extracted text and confirmed answers in memory only, then requests adapted content and scores. The React app renders the report and two PDF variants.

**Tech Stack:** Node.js 24, TypeScript strict/ESM, npm workspaces, Fastify 5, Zod 4, Vitest, `pdfjs-dist` for text-based PDF extraction, `cheerio` for public job pages, OpenAI SDK behind an injectable interface, React 19/Vite, and `@react-pdf/renderer` for downloads.

**Spec:** `docs/superpowers/specs/fase-1-analisador-ats-adaptador.md`

## Plan Assumptions For Review

- Input v1: text-based PDF or pasted resume text; no DOCX input or OCR. Job input is a public URL or pasted description.
- Output v1: two downloadable PDFs. The source-like version approximates section order and a restrained visual style; arbitrary PDF layouts cannot be faithfully cloned. The ATS version uses a single-column template.
- First AI adapter: OpenAI; `OPENAI_API_KEY` and `OPENAI_MODEL` are environment settings. The adapter remains replaceable. The UI discloses that resume/job text is sent to the configured provider and requires consent before analysis.
- Initial score formula: 80% weighted job-requirement coverage and 20% ATS structure checks. Required requirement weight 3, preferred weight 1; full/confirmed evidence = 1, partial = 0.5, missing = 0. Format checks are equally weighted. Round the final score to an integer. These are transparent initial heuristics, not an ATS guarantee.
- The user can correct these assumptions while reviewing this plan; do not silently expand format or provider scope during implementation.

## Global Constraints

- Node.js 24 + TypeScript strict, ESM, npm workspaces.
- `packages/core` — domínio puro (parsing, scoring ATS, adaptação). Sem I/O de rede/HTTP.
- Currículo e vaga podem estar em PT-BR ou EN; a saída deve manter o idioma escolhido pelo usuário.
- Nunca inventar experiências/certificações no currículo adaptado — só reescrever, reordenar e destacar fatos existentes.
- Segredos só via `.env` (ver `.env.example`). Nunca commitar `.env`.
- Dados pessoais (currículos) não devem ser logados.
- No account or persistent resume/job storage; keep browser state in memory and clear it on explicit reset.
- No OCR for scanned PDFs; explain the limitation and provide pasted-text input.
- Resume PDF uploads are capped at 10 MiB; fetched job HTML is capped at 2 MiB.
- Do not bypass authentication, CAPTCHA, paywalls, or site access restrictions; validate every public URL/redirect and block private/internal destinations.
- Validate all AI responses with Zod; errors must not generate a score or unsupported resume claims.

## Review Focus

- Malformed, encrypted, or image-only PDF: reject with a clear extraction error and pasted-text path (Task 2 test: `extractPdfText rejects malformed and textless PDFs`). The maximum upload size is 10 MiB.
- Private IP, DNS resolving to private IP, or redirect to an internal address: refuse before fetching (Task 3 test: `fetchJobDescription blocks private and redirected internal destinations`).
- AI output with malformed shape, invented resume evidence, or unknown evidence IDs: reject it (Task 4 test: `OpenAiResumeProvider rejects invalid schema`; Task 5 tests: `analyzeResume rejects evidence quotes absent from source` and `adaptResume rejects unknown evidence IDs`).
- Resume content, job URL query values, or provider errors leaking to logs: redact them (Task 5 test: `analysis errors do not log personal content`).
- English output requested from a Portuguese resume (and the reverse): preserve the selected output language across both generated variants (Task 7 test: `resume PDFs use the requested language`).

---

## File Structure

- `packages/core/src/types.ts` — shared normalized resume, requirement, evidence, analysis, and scoring contracts.
- `packages/core/src/scoring/scoreCompatibility.ts` — pure score calculation.
- `packages/core/src/scoring/scoreCompatibility.test.ts` — formula and boundary tests.
- `apps/api/src/resume/extractPdfText.ts` — validate and extract text from PDF bytes.
- `apps/api/src/jobs/fetchJobDescription.ts` — validate/fetch public job URL and extract visible text.
- `apps/api/src/ai/resumeAiProvider.ts` — injectable AI contract.
- `apps/api/src/ai/openAiResumeProvider.ts` — OpenAI adapter and structured response validation.
- `apps/api/src/ai/schemas.ts` — Zod response schemas.
- `apps/api/src/analysis/analyzeResume.ts` — stateless orchestration and score assembly.
- `apps/api/src/routes/analysis.ts` — `/analyses` and `/adaptations` request schemas/routes.
- `apps/web/src/features/analysis/AnalysisPage.tsx` — upload/link/paste, consent, questions, report, and reset flow.
- `apps/web/src/features/analysis/AnalysisPage.css` — responsive workbench layout and accessible control states.
- `apps/web/src/features/analysis/ResumePdf.tsx` — source-like and ATS PDF templates.
- `apps/web/src/features/analysis/AnalysisPage.test.tsx` — user workflow tests.
- `apps/api/src/app.ts` — register analysis routes and redact logs.

### Task 1: Define Core Contracts and Deterministic Score

**Files:**
- Create: `packages/core/src/types.ts`
- Create: `packages/core/src/scoring/scoreCompatibility.ts`
- Create: `packages/core/src/scoring/scoreCompatibility.test.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/src/scoring/scoreCompatibility.test.ts`

**Interfaces:**
- `EvidenceItem`: `{ id: string; text: string; source: 'resume' | 'candidate-confirmation' }`; for `source: 'resume'`, `text` must be a verbatim excerpt from the extracted resume.
- `JobRequirement`: `{ id: string; label: string; priority: 'required' | 'preferred'; evidenceStatus: 'full' | 'partial' | 'missing' | 'needs_confirmation' | 'confirmed'; evidenceIds: string[] }`.
- `ResumeVariant`: `{ style: 'source-like' | 'ats'; sections: Array<{ heading: string; bullets: Array<{ text: string; evidenceIds: string[] }> }> }`.
- `FormatCheck`: `{ id: string; passed: boolean }`.
- `scoreCompatibility(input: { requirements: JobRequirement[]; formatChecks: FormatCheck[] }): { score: number; requirementScore: number; formatScore: number }`.
- Required requirement weight is 3; preferred weight is 1. `full`/`confirmed` earn 1, `partial` earns 0.5, and `missing`/`needs_confirmation` earn 0. Requirement score is weighted coverage; format score is the percentage of passed checks. Overall score is `round(0.8 * requirementScore + 0.2 * formatScore)`. Empty dimensions score 0.

- [ ] **Step 1: Write failing tests** for the exact weighted formula, partial evidence, confirmed experience, missing requirements, equal-weight format checks, empty inputs, and stable repeated results.
- [ ] **Step 2: Run `npx vitest run packages/core/src/scoring/scoreCompatibility.test.ts` and verify the new tests fail because the scorer is absent.**
- [ ] **Step 3: Implement the contracts and pure scorer; export the public types/function from `packages/core/src/index.ts`.**
- [ ] **Step 4: Rerun the focused test and verify all cases pass; then run `npm run typecheck`.**

### Task 2: Extract Text From Resume PDFs

**Files:**
- Create: `apps/api/src/resume/extractPdfText.ts`
- Create: `apps/api/src/resume/extractPdfText.test.ts`
- Modify: `apps/api/package.json`

**Interfaces:**
- `extractPdfText(input: { bytes: Uint8Array }): Promise<{ text: string; pageCount: number }>`; reject input larger than 10 MiB before parsing.
- Reject wrong file signatures, malformed, encrypted, or textless PDFs with stable typed errors; trim empty lines without changing meaningful text order.

- [ ] **Step 1: Add failing tests** for valid multi-page extraction, wrong file signature, malformed bytes, encrypted input, image-only/empty text, and the 10 MiB size limit.
- [ ] **Step 2: Run the focused API test and verify failure before implementation.**
- [ ] **Step 3: Add `pdfjs-dist` and implement extraction plus cleanup of parser resources in `finally`.**
- [ ] **Step 4: Rerun the focused test and verify the expected text/errors; run API typecheck through `npm run typecheck`.**

### Task 3: Fetch Public Job Descriptions Safely

**Files:**
- Create: `apps/api/src/jobs/fetchJobDescription.ts`
- Create: `apps/api/src/jobs/fetchJobDescription.test.ts`
- Modify: `apps/api/package.json`

**Interfaces:**
- `type ResolveHost = (hostname: string) => Promise<string[]>`.
- `type SafeRequest = (input: { url: URL; resolvedAddress: string; maxBytes: number }) => Promise<{ status: number; contentType: string | null; location: string | null; body: Uint8Array }>`; the production implementation streams at most `maxBytes` and disables automatic redirects.
- `fetchJobDescription(input: { url: string; resolveHost?: ResolveHost; requestImpl?: SafeRequest }): Promise<{ canonicalUrl: string; title: string | null; text: string }>`; injected resolver/request implementations make transport tests deterministic.
- Allow only HTTP(S); reject credentials in URLs, localhost, private/reserved IPs, and non-public DNS results. Use `undici` with a custom resolver that pins the already-validated public address and revalidate each redirect (maximum 3). Limit HTML response bodies to 2 MiB. Extract visible text with `cheerio`; remove script/style/noscript/template content. Strip query and fragment from canonical URLs and all returned errors.

- [ ] **Step 1: Write failing tests** named `fetchJobDescription blocks private and redirected internal destinations` and `fetchJobDescription strips query and fragment from canonical URL and errors`, plus cases for public HTML extraction, invalid schemes, DNS resolving to private addresses, redirect limit, non-HTML response, and response size limit.
- [ ] **Step 2: Run the focused test and verify the security cases fail before implementation.**
- [ ] **Step 3: Add `cheerio`, `undici`, and `ipaddr.js`; implement injected DNS resolution, reject any non-public result, pin the validated IP for each request, revalidate redirects, bound response reads, strip query/fragment, and extract visible text.**
- [ ] **Step 4: Rerun the focused tests and verify no disallowed destination is requested; run API typecheck.**

### Task 4: Add Structured, Replaceable AI Provider

**Files:**
- Create: `apps/api/src/ai/resumeAiProvider.ts`
- Create: `apps/api/src/ai/schemas.ts`
- Create: `apps/api/src/ai/openAiResumeProvider.ts`
- Create: `apps/api/src/ai/openAiResumeProvider.test.ts`
- Modify: `apps/api/package.json`
- Modify: `.env.example`

**Interfaces:**
- `ResumeAiProvider.analyze(input: { resumeText: string; jobText: string; outputLanguage: Language }): Promise<{ requirements: JobRequirement[]; evidence: EvidenceItem[]; formatChecks: FormatCheck[]; questions: Array<{ requirementId: string; prompt: string }> }>`.
- `ResumeAiProvider.adapt(input: { resumeText: string; jobText: string; requirements: JobRequirement[]; evidence: EvidenceItem[]; confirmations: Array<{ requirementId: string; confirmed: boolean; details?: string }>; outputLanguage: Language }): Promise<{ variants: ResumeVariant[] }>`.
- Require `OPENAI_API_KEY` and `OPENAI_MODEL` only when constructing the OpenAI adapter. The provider interface remains injectable for tests and future providers.
- Zod validates all response shapes. Orchestration verifies each resume-sourced evidence excerpt is present verbatim in the extracted resume, assigns candidate-confirmation evidence only from the user's confirmed answer, and rejects generated `evidenceIds` outside that allowed set. If the user confirms a skill without providing details, the adaptation may add only that skill term to the skills section, not a descriptive experience bullet. Prompts must forbid fabricated facts and require evidence IDs.

- [ ] **Step 1: Write failing tests** named `OpenAiResumeProvider rejects invalid schema`, plus valid bilingual structured output, absent environment configuration, and provider error handling without logging request content.
- [ ] **Step 2: Run focused tests and verify failure before implementation.**
- [ ] **Step 3: Add the OpenAI SDK, implement the interface with structured JSON output and Zod validation, and document the two environment settings in `.env.example`.**
- [ ] **Step 4: Rerun tests using a mocked SDK transport; verify no network/key is needed in tests and run API typecheck.**

### Task 5: Build Stateless Analysis and Adaptation Routes

**Files:**
- Create: `apps/api/src/analysis/analyzeResume.ts`
- Create: `apps/api/src/analysis/analyzeResume.test.ts`
- Create: `apps/api/src/routes/analysis.ts`
- Create: `apps/api/src/routes/analysis.test.ts`
- Modify: `apps/api/src/app.ts`
- Modify: `apps/api/src/app.test.ts`
- Modify: `apps/api/package.json` (register multipart handling)

**Interfaces:**
- `POST /analyses`: multipart text-based PDF (maximum 10 MiB) or JSON pasted resume text; exactly one of `jobUrl`/`jobDescription`; `outputLanguage`; `aiProcessingConsent: true`. Return normalized resume/job text, structured requirements, evidence items, questions, base score, and format checks. Do not persist the request.
- `POST /adaptations`: receive the normalized resume/job text, requirements, evidence items, candidate confirmations, and output language; return both variants with scores and recommendations. Validate every generated bullet's `evidenceIds` against the supplied source/confirmed evidence. Do not persist the request.
- Inject `ResumeAiProvider`, job fetcher, and resume extractor into route construction so tests use fakes.

- [ ] **Step 1: Write failing unit and injection tests** named `analyzeResume rejects evidence quotes absent from source` and `adaptResume rejects unknown evidence IDs`, plus URL-vs-description selection, consent requirement, unanswered-question blocking, score calculation, confirmed details, skill-only confirmation without details, and both variant scores.
- [ ] **Step 2: Write failing route tests** for valid PDF/text requests, invalid payloads, oversized uploads, unavailable job pages, AI failures, and logs/errors excluding resume content and URL query values.
- [ ] **Step 3: Run the focused API tests and verify they fail before implementation.**
- [ ] **Step 4: Register `@fastify/multipart` with the 10 MiB file limit; implement orchestration and routes using the injected interfaces; configure Fastify serializers/error handlers to exclude body and sensitive query data.**
- [ ] **Step 5: Rerun focused tests and verify errors remain non-persistent, safe, and actionable; run `npm run typecheck`.**

### Task 6: Implement the Candidate Workflow in React

**Files:**
- Create: `apps/web/src/features/analysis/AnalysisPage.tsx`
- Create: `apps/web/src/features/analysis/AnalysisPage.test.tsx`
- Create: `apps/web/src/features/analysis/AnalysisPage.css`
- Create: `apps/web/vitest.config.ts` (jsdom environment)
- Modify: root `vitest.config.ts` (include `apps/web` as a Vitest project)
- Modify: `apps/web/src/main.tsx`
- Modify: `apps/web/package.json`

**Interfaces:**
- `AnalysisPage` owns in-memory state for selected file/text, job source, language, analysis response, and confirmed experiences. It clears sensitive state on reset.
- The user must see and accept the provider-processing notice before submitting a request. Declining consent prevents submission.
- Render the phases: input, requirement questions, report/recommendations, and resume variants. Keep all user-visible copy in Portuguese or English according to selected output language.

- [ ] **Step 1: Add failing React tests** for PDF and pasted-text selection, URL/description selection, consent gating, requirement confirmation, unanswered questions, output-language selection, result rendering, and reset clearing memory state.
- [ ] **Step 2: Run `npx vitest run --config apps/web/vitest.config.ts` and verify it fails because the workflow is absent.**
- [ ] **Step 3: Add `@testing-library/react`, `@testing-library/user-event`, and `jsdom`; configure the web Vitest project; implement the accessible multi-step workflow and API calls. Do not put resume/job text in localStorage, sessionStorage, analytics, or URLs.**
- [ ] **Step 4: Rerun UI tests and verify expected screen transitions and keyboard-accessible controls; run web typecheck.**

### Task 7: Generate and Download Both Resume PDFs

**Files:**
- Create: `apps/web/src/features/analysis/ResumePdf.tsx`
- Create: `apps/web/src/features/analysis/ResumePdf.test.tsx`
- Modify: `apps/web/src/features/analysis/AnalysisPage.tsx` (wire downloads)
- Modify: `apps/web/package.json`

**Interfaces:**
- `createResumePdf(variant: ResumeVariant, language: Language): Promise<Blob>` and `downloadResumePdf(blob: Blob, style: ResumeVariant['style']): void`.
- Generate `source-like` and `ats` PDFs from the validated section data. The ATS version is one column with standard headings; the source-like version preserves section order and uses a restrained template, without claiming exact reproduction of arbitrary PDFs.
- Download names must not contain resume content or personally identifying data by default; use `JobFinder-resume-source-like.pdf` and `JobFinder-resume-ats.pdf`.

- [ ] **Step 1: Write failing tests** for both templates, selected-language headings, stable section order, safe fixed filenames, and rejection of empty variants.
- [ ] **Step 2: Run `npx vitest run --config apps/web/vitest.config.ts apps/web/src/features/analysis/ResumePdf.test.tsx` and verify it fails before implementation.**
- [ ] **Step 3: Add `@react-pdf/renderer`; implement the two templates and download controls.**
- [ ] **Step 4: Rerun PDF generation tests, verify each produces a non-empty PDF Blob, and run web typecheck.**

### Task 8: Complete End-to-End Validation and Product Copy

**Files:**
- Create: `apps/web/e2e/phase-one.spec.ts`
- Create: `playwright.config.ts`
- Modify: root `package.json`
- Modify: `docs/PRODUCT.md`
- Modify: `docs/superpowers/specs/fase-1-analisador-ats-adaptador.md`

- [ ] **Step 1: Write Playwright end-to-end coverage** for a mocked PT-BR digital PDF + public job description through missing-experience confirmation, report, both downloads, and reset; repeat the language assertion for English output.
- [ ] **Step 2: Run the new E2E test and verify it fails before full integration.**
- [ ] **Step 3: Add `@playwright/test` as a root dev dependency, configure the E2E command and browser base URL, wire app/API dev scripts, and update product/spec docs to reflect implemented input/output formats, provider notice, and formula.**
- [ ] **Step 4: Run `npm run typecheck`, `npm test`, and the Playwright E2E command. Verify all pass and no resume content appears in captured logs.**

---

## Coverage Self-Review

- Core domain and stable weighted score: Task 1.
- PDF input, validation, and no-OCR fallback: Task 2.
- Public job URL or pasted description and SSRF controls: Task 3.
- Structured AI interpretation, candidate confirmation, and provider isolation: Task 4.
- Stateless processing, errors, no logging/persistence, and score assembly: Task 5.
- Consent, PT/EN workflow, candidate questions, and in-memory reset: Task 6.
- Both PDF designs, language retention, before/after scores, and downloads: Task 7.
- Product documentation, browser integration, and required gates: Task 8.
- Test names, types, weights, API paths, and PDF variant identifiers are consistent across tasks.
