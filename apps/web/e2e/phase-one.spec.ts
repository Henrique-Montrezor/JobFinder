import { expect, test } from '@playwright/test';

const resumeText = 'Desenvolvi APIs com TypeScript';
const ptAnalysis = {
  resumeText,
  jobText: 'Vaga de engenheiro com TypeScript e React',
  outputLanguage: 'pt',
  requirements: [
    { id: 'req-typescript', label: 'TypeScript', priority: 'required', evidenceStatus: 'full', evidenceIds: ['resume-1'] },
    { id: 'req-react', label: 'React', priority: 'required', evidenceStatus: 'needs_confirmation', evidenceIds: [] },
  ],
  evidence: [{ id: 'resume-1', text: resumeText, source: 'resume' }],
  formatChecks: [{ id: 'sections', passed: true }],
  questions: [{ requirementId: 'req-react', prompt: 'Você possui experiência com React?' }],
  baseScore: { score: 60, requirementScore: 50, formatScore: 100 },
};
const enAnalysis = {
  ...ptAnalysis,
  outputLanguage: 'en',
  requirements: [ptAnalysis.requirements[0]],
  questions: [],
};
const adaptation = {
  baseScore: ptAnalysis.baseScore,
  requirements: [
    { ...ptAnalysis.requirements[0], evidenceStatus: 'full', evidenceIds: ['resume-1'] },
    { ...ptAnalysis.requirements[1], evidenceStatus: 'confirmed', evidenceIds: ['candidate-confirmation-req-react'] },
  ],
  evidence: [
    ...ptAnalysis.evidence,
    { id: 'candidate-confirmation-req-react', text: 'Experiência profissional com React em um portal de clientes', source: 'candidate-confirmation' },
  ],
  recommendations: [],
  variants: ['source-like', 'ats'].map((style) => ({
    style,
    sections: [{ heading: 'Experiência', bullets: [{ text: 'Desenvolvi APIs com TypeScript', evidenceIds: ['resume-1'] }] }],
    score: { score: 80, requirementScore: 75, formatScore: 100 },
  })),
};

test('analyzes a PDF against a public job link, confirms experience, and downloads both versions', async ({ page }, testInfo) => {
  let analysisRequest = '';
  let adaptationRequest: { confirmations: Array<{ requirementId: string; confirmed: boolean; details?: string }> } | undefined;
  await page.route('**/api/analyses', async (route) => {
    analysisRequest = (await route.request().postDataBuffer()).toString('utf8');
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ptAnalysis) });
  });
  await page.route('**/api/adaptations', async (route) => {
    adaptationRequest = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(adaptation) });
  });

  await page.goto('/');
  await page.screenshot({ path: testInfo.outputPath('desktop-workbench.png'), fullPage: true });
  await page.getByLabel('Arquivo PDF do currículo').setInputFiles({
    name: 'resume.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7 fake digital resume'),
  });
  await page.getByLabel('Link público da vaga').fill('https://jobs.example/roles/typescript-engineer');
  await expect(page.getByText(/Google Gemini/).first()).toBeVisible();
  await page.getByRole('checkbox', { name: /autorizo o processamento/i }).check();
  await page.getByRole('button', { name: 'Analisar currículo' }).click();

  await expect(page.getByText('Você possui experiência com React?')).toBeVisible();
  await page.getByRole('radio', { name: 'Sim, tenho essa experiência' }).check();
  await page.getByRole('textbox', { name: 'Conte os detalhes da experiência com React' }).fill('Experiência profissional com React em um portal de clientes');
  await page.getByRole('button', { name: 'Continuar para análise' }).click();

  await expect(page.getByRole('heading', { name: 'Análise da vaga' })).toBeVisible();
  await expect(page.getByLabel('Aderência estimada: 60 de 100')).toBeVisible();
  await page.getByRole('button', { name: 'Adaptar currículo' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Versões adaptadas' })).toBeVisible();

  const [sourceDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar PDF - Estilo próximo ao original' }).click(),
  ]);
  const [atsDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar PDF - Versão simples para ATS' }).click(),
  ]);

  expect(sourceDownload.suggestedFilename()).toBe('JobFinder-resume-source-like.pdf');
  expect(atsDownload.suggestedFilename()).toBe('JobFinder-resume-ats.pdf');
  expect(analysisRequest).toContain('https://jobs.example/roles/typescript-engineer');
  expect(adaptationRequest?.confirmations).toContainEqual({
    requirementId: 'req-react',
    confirmed: true,
    details: 'Experiência profissional com React em um portal de clientes',
  });

  await page.getByRole('button', { name: 'Nova análise' }).click();
  await expect(page.getByLabel('Arquivo PDF do currículo')).toHaveValue('');
  await expect(page.getByRole('textbox', { name: 'Link público da vaga' })).toHaveValue('');
});

test('fits a mobile viewport without horizontal scrolling', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const dimensions = await page.evaluate(() => ({
    viewportWidth: document.documentElement.clientWidth,
    contentWidth: document.documentElement.scrollWidth,
  }));

  expect(dimensions.contentWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  await page.screenshot({ path: testInfo.outputPath('mobile-workbench.png'), fullPage: true });
});

test('preserves the selected English language when analyzing pasted resume text', async ({ page }) => {
  let analysisRequest: Record<string, unknown> | undefined;
  await page.route('**/api/analyses', async (route) => {
    analysisRequest = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(enAnalysis) });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Texto' }).click();
  await page.getByRole('textbox', { name: 'Currículo em texto' }).fill('Built APIs with TypeScript');
  await page.locator('.output-language').getByRole('button', { name: 'English' }).click();
  await page.getByRole('button', { name: 'Description' }).click();
  await page.getByRole('textbox', { name: 'Job description' }).fill('TypeScript engineer');
  await page.getByRole('checkbox', { name: /i agree to google gemini processing/i }).check();
  await page.getByRole('button', { name: 'Analyze resume' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Match report' })).toBeVisible();
  expect(analysisRequest?.outputLanguage).toBe('en');
});
