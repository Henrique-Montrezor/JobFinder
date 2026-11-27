import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AnalysisPage } from './AnalysisPage.js';
import { createResumePdf } from './ResumePdf.js';

const resumeText = 'Built APIs with TypeScript';
const baseAnalysis = {
  resumeText,
  jobText: 'TypeScript required',
  outputLanguage: 'pt',
  requirements: [{ id: 'req-typescript', label: 'TypeScript', priority: 'required', evidenceStatus: 'full', evidenceIds: ['resume-1'] }],
  evidence: [{ id: 'resume-1', text: resumeText, source: 'resume' }],
  formatChecks: [{ id: 'sections', passed: true }],
  questions: [],
  baseScore: { score: 100, requirementScore: 100, formatScore: 100 },
};
const analysisWithQuestion = {
  ...baseAnalysis,
  requirements: [
    ...baseAnalysis.requirements,
    { id: 'req-react', label: 'React', priority: 'required', evidenceStatus: 'needs_confirmation', evidenceIds: [] },
  ],
  questions: [{ requirementId: 'req-react', prompt: 'Você possui experiência com React?' }],
};
const adaptation = {
  baseScore: baseAnalysis.baseScore,
  requirements: baseAnalysis.requirements,
  evidence: baseAnalysis.evidence,
  recommendations: [],
  variants: [
    {
      style: 'source-like',
      sections: [{ heading: 'Experiência', bullets: [{ text: 'Built APIs with TypeScript', evidenceIds: ['resume-1'] }] }],
      score: { score: 100, requirementScore: 100, formatScore: 100 },
    },
    {
      style: 'ats',
      sections: [{ heading: 'Experiência', bullets: [{ text: 'Built APIs with TypeScript', evidenceIds: ['resume-1'] }] }],
      score: { score: 100, requirementScore: 100, formatScore: 100 },
    },
  ],
};

function mockFetch(...responses: unknown[]) {
  const fetchMock = vi.fn();
  responses.forEach((body) => fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => body }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function enterTextAndJob(user: ReturnType<typeof userEvent.setup>, job = 'TypeScript required') {
  await user.click(screen.getByRole('button', { name: 'Texto' }));
  await user.type(screen.getByRole('textbox', { name: 'Currículo em texto' }), resumeText);
  await user.click(screen.getByRole('button', { name: 'Descrição' }));
  await user.type(screen.getByRole('textbox', { name: 'Descrição da vaga' }), job);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AnalysisPage', () => {
  it.each([
    ['JOB_FETCH_FAILED', 502, 'Não foi possível ler a página da vaga. Cole a descrição da vaga para continuar.'],
    ['UNSUPPORTED_EVIDENCE', 422, 'A IA retornou uma evidência que não confere com o currículo. Nenhuma experiência foi acrescentada. Tente novamente.'],
    ['AI_RATE_LIMITED', 429, 'A cota da Gemini foi excedida. Aguarde a renovação do limite ou verifique a cota no Google AI Studio.'],
    ['AI_MODEL_UNAVAILABLE', 502, 'Não há modelo Gemini compatível disponível para esta configuração. Verifique GEMINI_MODEL no servidor.'],
    ['AI_PROVIDER_TIMEOUT', 503, 'A Gemini não respondeu dentro do limite de tempo. Nenhuma adaptação foi aplicada. Tente mais tarde.'],
  ])('explains %s without clearing the selected resume', async (code, status, message) => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status, json: async () => ({ error: code }) })));
    render(<AnalysisPage />);
    const file = new File(['%PDF-1.7'], 'sample.pdf', { type: 'application/pdf' });
    await user.upload(screen.getByLabelText('Arquivo PDF do currículo'), file);
    await user.type(screen.getByRole('textbox', { name: 'Link público da vaga' }), 'https://www.linkedin.com/jobs/view/123/');
    await user.click(screen.getByRole('checkbox', { name: /autorizo o processamento/i }));
    await user.click(screen.getByRole('button', { name: 'Analisar currículo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByText('sample.pdf')).toBeInTheDocument();
    if (code === 'JOB_FETCH_FAILED') {
      await user.click(screen.getByRole('button', { name: 'Colar descrição da vaga' }));
      expect(screen.getByRole('textbox', { name: 'Descrição da vaga' })).toBeInTheDocument();
    }
  });

  it('lets the candidate choose PDF or pasted resume text and job URL or description', async () => {
    const user = userEvent.setup();
    render(<AnalysisPage />);

    expect(screen.getByLabelText('Arquivo PDF do currículo')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Texto' }));
    expect(screen.getByRole('textbox', { name: 'Currículo em texto' })).toBeInTheDocument();

    expect(screen.getByRole('textbox', { name: 'Link público da vaga' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Descrição' }));
    expect(screen.getByRole('textbox', { name: 'Descrição da vaga' })).toBeInTheDocument();
  });

  it('does not submit until the candidate consents to AI processing', async () => {
    const user = userEvent.setup();
    const fetchMock = mockFetch(baseAnalysis);
    render(<AnalysisPage />);
    await enterTextAndJob(user);

    const submit = screen.getByRole('button', { name: 'Analisar currículo' });
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /autorizo o processamento/i }));
    expect(submit).toBeEnabled();
    await user.click(submit);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/analyses');
  });

  it('keeps unanswered experience questions blocking the report step', async () => {
    const user = userEvent.setup();
    mockFetch(analysisWithQuestion);
    render(<AnalysisPage />);
    await enterTextAndJob(user);
    await user.click(screen.getByRole('checkbox', { name: /autorizo o processamento/i }));
    await user.click(screen.getByRole('button', { name: 'Analisar currículo' }));

    expect(await screen.findByText('Você possui experiência com React?')).toBeInTheDocument();
    const continueButton = screen.getByRole('button', { name: 'Continuar para análise' });
    expect(continueButton).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: 'Sim, tenho essa experiência' }));
    await user.type(screen.getByRole('textbox', { name: 'Conte os detalhes da experiência com React' }), 'Used React in a customer portal');
    expect(continueButton).toBeEnabled();
  });

  it('sends the selected output language and renders the report and both adapted variants', async () => {
    const user = userEvent.setup();
    const fetchMock = mockFetch(baseAnalysis, adaptation);
    render(<AnalysisPage />);
    await enterTextAndJob(user);
    await user.click(screen.getByRole('button', { name: 'English' }));
    await user.click(screen.getByRole('checkbox', { name: /i agree to google gemini processing/i }));
    await user.click(screen.getByRole('button', { name: 'Analyze resume' }));

    expect(await screen.findByRole('heading', { name: 'Match report' })).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      headers: { 'content-type': 'application/json' },
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).outputLanguage).toBe('en');
    await user.click(screen.getByRole('button', { name: 'Adapt resume' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Tailored resumes' })).toBeInTheDocument();
    expect(screen.getByText('Source style')).toBeInTheDocument();
    expect(screen.getByText('ATS-friendly')).toBeInTheDocument();
    expect(within(screen.getByTestId('score-source-like')).getByText('100')).toBeInTheDocument();
  });

  it('downloads the source-like and ATS PDFs with fixed filenames', async () => {
    const user = userEvent.setup();
    const sourcePdf = await createResumePdf({ style: 'source-like', sections: adaptation.variants[0]!.sections }, 'pt');
    expect(sourcePdf.size).toBeGreaterThan(100);
    mockFetch(baseAnalysis, adaptation);
    const clickedDownloads: string[] = [];
    const createDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const revokeDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:jobfinder-resume') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clickedDownloads.push(this.download);
    });
    render(<AnalysisPage />);
    await enterTextAndJob(user);
    await user.click(screen.getByRole('checkbox', { name: /autorizo o processamento/i }));
    await user.click(screen.getByRole('button', { name: 'Analisar currículo' }));
    await screen.findByRole('heading', { name: 'Análise da vaga' });
    await user.click(screen.getByRole('button', { name: 'Adaptar currículo' }));
    await screen.findByRole('heading', { level: 1, name: 'Versões adaptadas' });

    try {
      await user.click(screen.getByRole('button', { name: 'Baixar PDF - Estilo próximo ao original' }));
      await waitFor(() => expect(clickedDownloads).toEqual(['JobFinder-resume-source-like.pdf']));
      await user.click(screen.getByRole('button', { name: 'Baixar PDF - Versão simples para ATS' }));
      await waitFor(() => expect(clickedDownloads).toEqual(['JobFinder-resume-source-like.pdf', 'JobFinder-resume-ats.pdf']));
    } finally {
      if (createDescriptor) Object.defineProperty(URL, 'createObjectURL', createDescriptor);
      if (revokeDescriptor) Object.defineProperty(URL, 'revokeObjectURL', revokeDescriptor);
    }
  });

  it('uploads the selected PDF as multipart data', async () => {
    const user = userEvent.setup();
    const fetchMock = mockFetch(baseAnalysis);
    render(<AnalysisPage />);
    const file = new File(['%PDF-1.7'], 'resume.pdf', { type: 'application/pdf' });
    await user.upload(screen.getByLabelText('Arquivo PDF do currículo'), file);
    await user.type(screen.getByRole('textbox', { name: 'Link público da vaga' }), 'https://jobs.example/role');
    await user.click(screen.getByRole('checkbox', { name: /autorizo o processamento/i }));
    await user.click(screen.getByRole('button', { name: 'Analisar currículo' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBeInstanceOf(FormData);
  });

  it('clears sensitive inputs and result state on reset without writing to browser storage', async () => {
    const user = userEvent.setup();
    mockFetch(baseAnalysis);
    const storageSpy = vi.spyOn(Storage.prototype, 'setItem');
    render(<AnalysisPage />);
    await enterTextAndJob(user);
    await user.click(screen.getByRole('checkbox', { name: /autorizo o processamento/i }));
    await user.click(screen.getByRole('button', { name: 'Analisar currículo' }));
    expect(await screen.findByRole('heading', { name: 'Análise da vaga' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Nova análise' }));

    expect((screen.getByLabelText('Arquivo PDF do currículo') as HTMLInputElement).value).toBe('');
    expect((screen.getByRole('textbox', { name: 'Link público da vaga' }) as HTMLInputElement).value).toBe('');
    expect(storageSpy).not.toHaveBeenCalled();
  });
});
