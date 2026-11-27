import { useState } from 'react';
import type { FormEvent } from 'react';
import type { EvidenceItem, FormatCheck, JobRequirement, Language, ResumeVariant } from '@jobfinder/core';
import './AnalysisPage.css';

interface AnalysisResult {
  resumeText: string;
  jobText: string;
  outputLanguage: Language;
  requirements: JobRequirement[];
  evidence: EvidenceItem[];
  formatChecks: FormatCheck[];
  questions: Array<{ requirementId: string; prompt: string }>;
  baseScore: { score: number; requirementScore: number; formatScore: number };
}

interface ScoredVariant extends ResumeVariant {
  score: { score: number; requirementScore: number; formatScore: number };
}

interface AdaptationResult {
  variants: ScoredVariant[];
  recommendations: JobRequirement[];
}

interface Answer {
  confirmed: boolean | undefined;
  details: string;
}

type LanguageCopy = {
  phase: string;
  title: string;
  subtitle: string;
  resume: string;
  pdf: string;
  text: string;
  fileLabel: string;
  chooseFile: string;
  fileHint: string;
  resumeText: string;
  job: string;
  link: string;
  description: string;
  jobUrl: string;
  jobDescription: string;
  language: string;
  consent: string;
  consentDetail: string;
  analyze: string;
  analyzing: string;
  questionsTitle: string;
  questionsSubtitle: string;
  yes: string;
  no: string;
  continue: string;
  report: string;
  match: string;
  scoreNote: string;
  requirements: string;
  matched: string;
  partial: string;
  missing: string;
  evidence: string;
  recommendations: string;
  adapt: string;
  adapting: string;
  tailored: string;
  sourceStyle: string;
  atsStyle: string;
  downloadSource: string;
  downloadAts: string;
  newAnalysis: string;
  errorTitle: string;
  errorDetail: string;
  required: string;
  preferred: string;
  detailLabel: (skill: string) => string;
  detailHint: string;
};

const copy: Record<Language, LanguageCopy> = {
  pt: {
    phase: 'FASE 1 · ANÁLISE ATS', title: 'Analisar uma vaga', subtitle: 'Compare seu currículo com uma vaga específica.',
    resume: 'Currículo-base', pdf: 'PDF', text: 'Texto', fileLabel: 'Arquivo PDF do currículo', chooseFile: 'Selecionar currículo PDF',
    fileHint: 'PDF com texto, até 10 MB', resumeText: 'Currículo em texto', job: 'Descrição da vaga', link: 'Link', description: 'Descrição',
    jobUrl: 'Link público da vaga', jobDescription: 'Descrição da vaga', language: 'Idioma do currículo final',
    consent: 'Autorizo o processamento do currículo e da vaga pelo Google Gemini para análise e adaptação.',
    consentDetail: 'O JobFinder não salva seus dados. No plano gratuito, o Google pode usar o conteúdo para melhorar seus produtos, conforme seus termos.',
    analyze: 'Analisar currículo', analyzing: 'Analisando...', questionsTitle: 'Confirme sua experiência',
    questionsSubtitle: 'Só vamos incluir habilidades que você confirmar.', yes: 'Sim, tenho essa experiência', no: 'Não tenho essa experiência',
    continue: 'Continuar para análise', report: 'Análise da vaga', match: 'Aderência estimada',
    scoreNote: 'Estimativa do JobFinder, não uma pontuação oficial do ATS da empresa.', requirements: 'Requisitos da vaga',
    matched: 'Encontrado no currículo', partial: 'Correspondência parcial', missing: 'Não encontrado', evidence: 'Evidência',
    recommendations: 'Pontos para revisar', adapt: 'Adaptar currículo', adapting: 'Preparando versões...', tailored: 'Versões adaptadas',
    sourceStyle: 'Estilo próximo ao original', atsStyle: 'Versão simples para ATS', downloadSource: 'Baixar PDF - Estilo próximo ao original', downloadAts: 'Baixar PDF - Versão simples para ATS', newAnalysis: 'Nova análise',
    errorTitle: 'Não foi possível concluir a análise', errorDetail: 'Confira os dados e tente novamente. O arquivo não foi salvo.',
    required: 'Obrigatório', preferred: 'Desejável', detailLabel: (skill) => `Conte os detalhes da experiência com ${skill}`,
    detailHint: 'Onde ou como você utilizou essa habilidade? Detalhes são opcionais.',
  },
  en: {
    phase: 'PHASE 1 · ATS ANALYSIS', title: 'Analyze a role', subtitle: 'Compare your resume with one specific job.',
    resume: 'Base resume', pdf: 'PDF', text: 'Text', fileLabel: 'Resume PDF file', chooseFile: 'Choose resume PDF',
    fileHint: 'Text-based PDF, up to 10 MB', resumeText: 'Resume text', job: 'Job description', link: 'Link', description: 'Description',
    jobUrl: 'Public job link', jobDescription: 'Job description', language: 'Final resume language',
    consent: 'I agree to Google Gemini processing my resume and the job description for analysis and adaptation.',
    consentDetail: 'JobFinder does not store your data. On the free tier, Google may use content to improve its products under its terms.',
    analyze: 'Analyze resume', analyzing: 'Analyzing...', questionsTitle: 'Confirm your experience',
    questionsSubtitle: 'We only include skills you confirm.', yes: 'Yes, I have this experience', no: 'No, I do not have this experience',
    continue: 'Continue to analysis', report: 'Match report', match: 'Estimated match',
    scoreNote: 'JobFinder estimate, not the employer ATS score.', requirements: 'Job requirements',
    matched: 'Found in resume', partial: 'Partial match', missing: 'Not found', evidence: 'Evidence',
    recommendations: 'Points to review', adapt: 'Adapt resume', adapting: 'Preparing versions...', tailored: 'Tailored resumes',
    sourceStyle: 'Source style', atsStyle: 'ATS-friendly', downloadSource: 'Download source-like PDF', downloadAts: 'Download ATS PDF', newAnalysis: 'New analysis',
    errorTitle: 'Analysis could not be completed', errorDetail: 'Check the details and try again. Your file was not saved.',
    required: 'Required', preferred: 'Preferred', detailLabel: (skill) => `Add details about your ${skill} experience`,
    detailHint: 'Where or how have you used this skill? Details are optional.',
  },
};

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json() as { error?: string } & T;
  if (!response.ok) throw new Error(body.error ?? 'REQUEST_FAILED');
  return body;
}

function getStatus(requirement: JobRequirement): 'matched' | 'partial' | 'missing' {
  if (requirement.evidenceStatus === 'full' || requirement.evidenceStatus === 'confirmed') return 'matched';
  if (requirement.evidenceStatus === 'partial') return 'partial';
  return 'missing';
}

const requestErrors: Record<string, Record<Language, string>> = {
  AI_PROVIDER_TIMEOUT: {
    pt: 'A Gemini não respondeu dentro do limite de tempo. Nenhuma adaptação foi aplicada. Tente mais tarde.',
    en: 'Gemini did not respond within the time limit. No adaptation was applied. Try again later.',
  },
  AI_RATE_LIMITED: {
    pt: 'A cota da Gemini foi excedida. Aguarde a renovação do limite ou verifique a cota no Google AI Studio.',
    en: 'The Gemini quota was exceeded. Wait for the limit to reset or check your quota in Google AI Studio.',
  },
  AI_MODEL_UNAVAILABLE: {
    pt: 'Não há modelo Gemini compatível disponível para esta configuração. Verifique GEMINI_MODEL no servidor.',
    en: 'No compatible Gemini model is available for this configuration. Check GEMINI_MODEL on the server.',
  },
  AI_AUTHENTICATION_FAILED: {
    pt: 'A Gemini recusou a autenticação. Verifique a chave e as permissões do projeto Google no servidor.',
    en: 'Gemini rejected authentication. Check the API key and Google project permissions on the server.',
  },
  AI_REQUEST_REJECTED: {
    pt: 'A Gemini recusou os parâmetros da requisição. Verifique o modelo e sua compatibilidade no servidor.',
    en: 'Gemini rejected the request parameters. Check the model and its compatibility on the server.',
  },
  JOB_FETCH_FAILED: {
    pt: 'Não foi possível ler a página da vaga. Cole a descrição da vaga para continuar.',
    en: 'The job page could not be read. Paste the job description to continue.',
  },
  FORBIDDEN_JOB_DESTINATION: {
    pt: 'O link da vaga foi bloqueado pela validação de segurança. Cole a descrição da vaga para continuar.',
    en: 'The job link was blocked by security validation. Paste the job description to continue.',
  },
  UNSUPPORTED_EVIDENCE: {
    pt: 'A IA retornou uma evidência que não confere com o currículo. Nenhuma experiência foi acrescentada. Tente novamente.',
    en: 'AI returned evidence that does not match the resume. No experience was added. Please try again.',
  },
  AI_PROVIDER_UNAVAILABLE: {
    pt: 'Não foi possível consultar a Gemini. Verifique a chave, o modelo e a cota da API no servidor.',
    en: 'Gemini could not be reached. Check the API key, model and quota on the server.',
  },
  AI_INVALID_RESPONSE: {
    pt: 'A resposta da IA não corresponde ao formato esperado. Nenhuma alteração foi aplicada. Tente novamente.',
    en: 'AI returned an unexpected response format. No changes were applied. Please try again.',
  },
  PDF_NO_TEXT: {
    pt: 'O PDF não contém texto extraível. Use a opção Texto para colar o currículo.',
    en: 'The PDF has no extractable text. Select Text and paste your resume.',
  },
  PDF_PASSWORD_REQUIRED: {
    pt: 'O PDF está protegido por senha. Envie uma versão sem senha ou cole o currículo como texto.',
    en: 'The PDF is password protected. Upload an unlocked version or paste the resume text.',
  },
  INVALID_PDF: {
    pt: 'Não foi possível ler este PDF. Envie outro arquivo ou cole o currículo como texto.',
    en: 'This PDF could not be read. Upload another file or paste the resume text.',
  },
};

export function AnalysisPage() {
  const [resumeMode, setResumeMode] = useState<'pdf' | 'text'>('pdf');
  const [jobMode, setJobMode] = useState<'url' | 'description'>('url');
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [resumeText, setResumeText] = useState('');
  const [jobUrl, setJobUrl] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [outputLanguage, setOutputLanguage] = useState<Language>('pt');
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<'input' | 'questions' | 'report'>('input');
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [adaptation, setAdaptation] = useState<AdaptationResult | null>(null);
  const [pending, setPending] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const t = copy[outputLanguage];
  const jobLinkError = errorCode === 'JOB_FETCH_FAILED' || errorCode === 'FORBIDDEN_JOB_DESTINATION';

  const validFile = resumeFile !== null && resumeFile.size <= 10 * 1024 * 1024;
  const canAnalyze = consent && (resumeMode === 'pdf' ? validFile : Boolean(resumeText.trim()))
    && (jobMode === 'url' ? Boolean(jobUrl.trim()) : Boolean(jobDescription.trim()));
  const allQuestionsAnswered = Boolean(analysis?.questions.every((question) => answers[question.requirementId]?.confirmed !== undefined));

  function reset() {
    setResumeMode('pdf');
    setJobMode('url');
    setResumeFile(null);
    setResumeText('');
    setJobUrl('');
    setJobDescription('');
    setOutputLanguage('pt');
    setConsent(false);
    setPhase('input');
    setAnalysis(null);
    setAnswers({});
    setAdaptation(null);
    setHasError(false);
  }

  async function submitAnalysis(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canAnalyze) return;
    setPending(true);
    setHasError(false);
    setAnalysis(null);
    setAdaptation(null);

    try {
      let response: Response;
      if (resumeMode === 'pdf' && resumeFile) {
        const body = new FormData();
        body.append('resume', resumeFile);
        body.append('outputLanguage', outputLanguage);
        body.append('aiProcessingConsent', 'true');
        body.append(jobMode === 'url' ? 'jobUrl' : 'jobDescription', jobMode === 'url' ? jobUrl.trim() : jobDescription.trim());
        response = await fetch('/api/analyses', { method: 'POST', body });
      } else {
        response = await fetch('/api/analyses', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            resumeText: resumeText.trim(),
            ...(jobMode === 'url' ? { jobUrl: jobUrl.trim() } : { jobDescription: jobDescription.trim() }),
            outputLanguage,
            aiProcessingConsent: true,
          }),
        });
      }

      const result = await readJson<AnalysisResult>(response);
      setAnalysis(result);
      setAnswers(Object.fromEntries(result.questions.map(({ requirementId }) => [requirementId, { confirmed: undefined, details: '' }])));
      setPhase(result.questions.length ? 'questions' : 'report');
    } catch (error) {
      setErrorCode(error instanceof Error && Object.hasOwn(requestErrors, error.message) ? error.message : null);
      setHasError(true);
    } finally {
      setPending(false);
    }
  }

  async function downloadVariant(variant: ScoredVariant) {
    try {
      const { createResumePdf, downloadResumePdf } = await import('./ResumePdf.js');
      const blob = await createResumePdf(variant, outputLanguage);
      downloadResumePdf(blob, variant.style);
    } catch {
      setErrorCode(null);
      setHasError(true);
    }
  }

  async function adaptResume() {
    if (!analysis) return;
    setPending(true);
    setHasError(false);
    try {
      const response = await fetch('/api/adaptations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          analysis,
          confirmations: analysis.questions.map((question) => {
            const answer = answers[question.requirementId];
            const details = answer?.details;
            return {
              requirementId: question.requirementId,
              confirmed: answer?.confirmed ?? false,
              ...(details ? { details } : {}),
            };
          }),
        }),
      });
      setAdaptation(await readJson<AdaptationResult>(response));
    } catch (error) {
      setErrorCode(error instanceof Error && Object.hasOwn(requestErrors, error.message) ? error.message : null);
      setHasError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="workbench">
      <header className="masthead">
        <a className="wordmark" href="/" aria-label="JobFinder home"><span className="wordmark-symbol" aria-hidden="true">J</span><span>JobFinder</span></a>
        <div className="language-switch" role="group" aria-label={t.language}>
          <button type="button" className={outputLanguage === 'pt' ? 'is-selected' : ''} aria-pressed={outputLanguage === 'pt'} onClick={() => setOutputLanguage('pt')}>PT</button>
          <button type="button" className={outputLanguage === 'en' ? 'is-selected' : ''} aria-pressed={outputLanguage === 'en'} onClick={() => setOutputLanguage('en')}>EN</button>
        </div>
      </header>

      <section className="page-heading">
        <p className="eyebrow">{t.phase}</p>
        <div className="page-title-row">
          <div>
            <h1>{phase === 'input' ? t.title : phase === 'questions' ? t.questionsTitle : adaptation ? t.tailored : t.report}</h1>
            <p className="page-subtitle">{phase === 'input' ? t.subtitle : phase === 'questions' ? t.questionsSubtitle : t.scoreNote}</p>
          </div>
          {phase !== 'input' && <button className="text-button" type="button" onClick={reset}>{t.newAnalysis}</button>}
        </div>
      </section>

      {hasError && <div className="error-banner" role="alert">
        <strong>{t.errorTitle}</strong>
        <span>{errorCode ? requestErrors[errorCode]?.[outputLanguage] ?? t.errorDetail : t.errorDetail}</span>
        {errorCode && <small>{errorCode}</small>}
        {jobLinkError && phase === 'input' && <button type="button" className="text-button" onClick={() => { setJobMode('description'); setHasError(false); }}>
          {outputLanguage === 'pt' ? 'Colar descrição da vaga' : 'Paste job description'}
        </button>}
      </div>}

      {phase === 'input' && <form className="input-form" onSubmit={submitAnalysis}>
        <div className="input-grid">
          <section className="input-section" aria-labelledby="resume-section-title">
            <div className="section-heading"><span className="section-number">01</span><h2 id="resume-section-title">{t.resume}</h2></div>
            <div className="segmented-control" role="group" aria-label={t.resume}>
              <button type="button" aria-pressed={resumeMode === 'pdf'} className={resumeMode === 'pdf' ? 'is-selected' : ''} onClick={() => setResumeMode('pdf')}>{t.pdf}</button>
              <button type="button" aria-pressed={resumeMode === 'text'} className={resumeMode === 'text' ? 'is-selected' : ''} onClick={() => setResumeMode('text')}>{t.text}</button>
            </div>
            {resumeMode === 'pdf' ? (
              <label className="file-drop" htmlFor="resume-file">
                <span className="file-glyph" aria-hidden="true">PDF</span>
                <strong>{resumeFile?.name ?? t.chooseFile}</strong>
                <span>{resumeFile ? `${(resumeFile.size / 1024 / 1024).toFixed(2)} MB` : t.fileHint}</span>
                <input id="resume-file" aria-label={t.fileLabel} type="file" accept="application/pdf,.pdf" onChange={(event) => setResumeFile(event.target.files?.[0] ?? null)} />
              </label>
            ) : <label className="field-label" htmlFor="resume-text">{t.resumeText}<textarea id="resume-text" aria-label={t.resumeText} value={resumeText} onChange={(event) => setResumeText(event.target.value)} rows={8} required /></label>}
          </section>

          <section className="input-section" aria-labelledby="job-section-title">
            <div className="section-heading"><span className="section-number">02</span><h2 id="job-section-title">{t.job}</h2></div>
            <div className="segmented-control" role="group" aria-label={t.job}>
              <button type="button" aria-pressed={jobMode === 'url'} className={jobMode === 'url' ? 'is-selected' : ''} onClick={() => setJobMode('url')}>{t.link}</button>
              <button type="button" aria-pressed={jobMode === 'description'} className={jobMode === 'description' ? 'is-selected' : ''} onClick={() => setJobMode('description')}>{t.description}</button>
            </div>
            {jobMode === 'url' ? <label className="field-label" htmlFor="job-url">{t.jobUrl}<input id="job-url" aria-label={t.jobUrl} type="url" value={jobUrl} onChange={(event) => setJobUrl(event.target.value)} placeholder="https://" required /></label>
              : <label className="field-label" htmlFor="job-description">{t.jobDescription}<textarea id="job-description" aria-label={t.jobDescription} value={jobDescription} onChange={(event) => setJobDescription(event.target.value)} rows={8} required /></label>}
          </section>
        </div>

        <section className="submission-section">
          <p className="field-label">{t.language}</p>
          <div className="output-language" role="group" aria-label={t.language}>
            <button type="button" aria-pressed={outputLanguage === 'pt'} className={outputLanguage === 'pt' ? 'is-selected' : ''} onClick={() => setOutputLanguage('pt')}>Português</button>
            <button type="button" aria-pressed={outputLanguage === 'en'} className={outputLanguage === 'en' ? 'is-selected' : ''} onClick={() => setOutputLanguage('en')}>English</button>
          </div>
          <label className="consent-row"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span><strong>{t.consent}</strong><small>{t.consentDetail}</small></span></label>
          <button className="primary-button" type="submit" disabled={!canAnalyze || pending}>{pending ? t.analyzing : t.analyze}<span aria-hidden="true">→</span></button>
        </section>
      </form>}

      {phase === 'questions' && analysis && <section className="question-step">
        <div className="step-progress"><span style={{ width: '66%' }} /></div>
        {analysis.questions.map((question) => {
          const requirement = analysis.requirements.find(({ id }) => id === question.requirementId);
          const answer = answers[question.requirementId];
          const skill = requirement?.label ?? question.requirementId;
          const detailLabel = outputLanguage === 'pt' ? `Conte os detalhes da experiência com ${skill}` : `Add details about your ${skill} experience`;
          return <fieldset className="question-item" key={question.requirementId}>
            <legend>{question.prompt}</legend>
            <div className="answer-options">
              <label><input type="radio" name={question.requirementId} checked={answer?.confirmed === true} onChange={() => setAnswers((current) => ({ ...current, [question.requirementId]: { confirmed: true, details: current[question.requirementId]?.details ?? '' } }))} />{t.yes}</label>
              <label><input type="radio" name={question.requirementId} checked={answer?.confirmed === false} onChange={() => setAnswers((current) => ({ ...current, [question.requirementId]: { confirmed: false, details: '' } }))} />{t.no}</label>
            </div>
            {answer?.confirmed && <label className="field-label detail-field" htmlFor={`details-${question.requirementId}`}>
              {detailLabel}<textarea id={`details-${question.requirementId}`} aria-label={detailLabel} value={answer.details} onChange={(event) => setAnswers((current) => ({ ...current, [question.requirementId]: { confirmed: true, details: event.target.value } }))} rows={3} />
              <small>{outputLanguage === 'pt' ? 'Onde ou como você utilizou essa habilidade? Detalhes são opcionais.' : 'Where or how have you used this skill? Details are optional.'}</small>
            </label>}
          </fieldset>;
        })}
        <button className="primary-button" type="button" disabled={!allQuestionsAnswered} onClick={() => setPhase('report')}>{t.continue}<span aria-hidden="true">→</span></button>
      </section>}

      {phase === 'report' && analysis && <section className="report-step">
        <div className="score-overview">
          <div className="score-orbit" aria-label={`${t.match}: ${analysis.baseScore.score} de 100`}><span className="score-number">{analysis.baseScore.score}</span><span className="score-total">/ 100</span></div>
          <div className="score-copy"><p className="eyebrow">{t.match}</p><p>{t.scoreNote}</p></div>
        </div>
        <section className="requirements-section">
          <div className="section-heading"><span className="section-number">03</span><h2>{t.requirements}</h2></div>
          <ul className="requirements-list">
            {analysis.requirements.map((requirement) => {
              const status = getStatus(requirement);
              const label = status === 'matched' ? t.matched : status === 'partial' ? t.partial : t.missing;
              const citations = requirement.evidenceIds.map((id) => analysis.evidence.find((item) => item.id === id)?.text).filter((value): value is string => Boolean(value));
              return <li key={requirement.id} className={`requirement-row requirement-${status}`}>
                <span className="status-mark" aria-hidden="true">{status === 'matched' ? '✓' : status === 'partial' ? '◐' : '−'}</span>
                <div className="requirement-main"><strong>{requirement.label}</strong>{citations.map((citation) => <small key={citation}>{t.evidence}: “{citation}”</small>)}</div>
                <span className="requirement-priority">{requirement.priority === 'required' ? t.required : t.preferred}</span><span className="requirement-status">{label}</span>
              </li>;
            })}
          </ul>
          {analysis.requirements.some((requirement) => getStatus(requirement) === 'missing') && <div className="recommendation-note"><span className="recommendation-line" /><div><strong>{t.recommendations}</strong><p>{analysis.requirements.filter((requirement) => getStatus(requirement) === 'missing').map(({ label }) => label).join(', ')}</p></div></div>}
        </section>
        {!adaptation ? <button className="primary-button" type="button" disabled={pending} onClick={() => void adaptResume()}>{pending ? t.adapting : t.adapt}<span aria-hidden="true">→</span></button> : <section className="variants-section">
          <div className="section-heading"><span className="section-number">04</span><h2>{t.tailored}</h2></div>
          <div className="variant-grid">{adaptation.variants.map((variant) => <article className="variant-preview" key={variant.style}>
            <div className="variant-header"><h3>{variant.style === 'source-like' ? t.sourceStyle : t.atsStyle}</h3><span data-testid={`score-${variant.style}`}>{variant.score.score}<small> / 100</small></span><button className="download-button" type="button" onClick={() => void downloadVariant(variant)}>{variant.style === 'source-like' ? t.downloadSource : t.downloadAts}</button></div>
            {variant.sections.map((section) => <section className="resume-section-preview" key={`${variant.style}-${section.heading}`}><h4>{section.heading}</h4>{section.bullets.map((bullet, index) => <p key={`${variant.style}-${section.heading}-${index}`}>{bullet.text}</p>)}</section>)}
          </article>)}</div>
        </section>}
      </section>}
    </main>
  );
}
