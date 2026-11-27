# JobFinder — Fase 1: Analisador ATS e Adaptador de Currículo

**Status:** aprovada

## Intenção

Ajudar candidatos de tecnologia que enviam muitas candidaturas sem retorno a entender a aderência do currículo a uma vaga específica e a apresentar sua experiência real com mais clareza. O produto não promete entrevistas nem uma pontuação universal aceita por todos os ATS.

## Usuário e necessidade

O usuário tem um currículo-base em português ou inglês e uma vaga em mente. Quer reduzir o trabalho manual por candidatura, entender lacunas e gerar um currículo direcionado sem inventar competências ou experiências.

## Objetivos

- Analisar o currículo em relação a uma vaga acessível por link ou descrição fornecida pelo usuário.
- Exibir um score estimado de 0 a 100, a composição por critérios, evidências, lacunas e recomendações priorizadas.
- Perguntar sobre requisitos não encontrados ou ambíguos. Se o usuário disser que possui a experiência, coletar apenas os detalhes necessários para descrevê-la corretamente e incluí-la.
- Gerar duas versões: uma que preserve, tanto quanto possível, o estilo visual do currículo-base; outra em layout simples e legível por ATS.
- Manter o idioma escolhido para o currículo final (português ou inglês).
- Comparar a avaliação do currículo-base e das versões adaptadas.
- Permitir baixar os resultados sem exigir conta.

## Fora de escopo

- Agregação e busca automática de vagas na web (fase 2).
- Prometer aprovação em ATS ou garantia de retorno de recrutadores.
- Contas, histórico de candidaturas ou armazenamento permanente de currículos.
- Contornar autenticação, CAPTCHA, paywall ou restrições de acesso de páginas de vagas.
- OCR para currículos digitalizados na primeira entrega; quando não houver texto extraível, oferecer colagem do texto como alternativa.

## Fluxo principal

1. O usuário envia um currículo-base e fornece o link público da vaga ou cola a descrição.
2. O sistema extrai o texto e identifica o idioma; informa erros de extração sem fabricar conteúdo.
3. A IA estrutura requisitos da vaga e relaciona cada um às evidências do currículo.
4. Para requisito ausente ou ambíguo, pergunta se o usuário tem essa experiência. Se sim, coleta os detalhes necessários para descrevê-la corretamente e usa apenas o que a pessoa confirmou. Se não, mantém o requisito como lacuna.
5. O core calcula score e dimensões a partir de critérios explícitos e evidências rastreáveis.
6. A IA adapta o currículo apenas com fatos do documento original ou informações novas confirmadas pelo usuário.
7. O usuário revisa o relatório e as duas versões, compara scores e baixa os arquivos.

## Conteúdo do relatório

- Score estimado de compatibilidade e decomposição por dimensões.
- Requisitos identificados na vaga, com estado: evidenciado, não encontrado ou precisa de confirmação.
- Trechos ou fatos do currículo que sustentam correspondências.
- Lacunas e recomendações priorizadas.
- Alertas estruturais relacionados à extração e à legibilidade ATS.
- Comparação antes/depois para cada versão gerada.

O score representa uma estimativa do JobFinder, não uma medição do algoritmo privado de um empregador. Critérios, pesos e limitações devem ser visíveis e testáveis, não apresentados como certeza sobre um ATS específico.

## Abordagens consideradas

1. **IA para todo o processo:** flexível, mas com score variável, difícil de explicar e maior risco de conteúdo incorreto.
2. **Score determinístico no core e IA para interpretação e redação (escolhida):** score consistente e testável; IA reconhece contexto, conduz perguntas e adapta texto. Requer critérios explícitos e revisão das saídas.
3. **Somente regras:** previsível, mas limitada para equivalências semânticas e redação natural; não atende tão bem à proposta de adaptação com IA.

## Decisões acordadas

- Stack: Node.js 24, TypeScript strict, npm workspaces, Fastify/Zod na API, React/Vite na web e Vitest.
- Entrada v1: PDF de texto até 10 MiB ou texto colado; vaga por URL pública HTTP(S) ou descrição colada. Sem OCR e sem DOCX.
- Saída v1: duas versões PDF (estilo aproximado ao original e coluna única ATS), com nomes fixos sem dados pessoais.
- Primeiro provedor: OpenAI via `OPENAI_API_KEY` e `OPENAI_MODEL`, com consentimento explícito e adapter substituível.
- Score inicial: 80% aderência ponderada (requisitos obrigatórios peso 3, desejáveis peso 1; evidência completa/confirmada 1, parcial 0,5, ausente/pendente 0) e 20% verificações de estrutura ATS com pesos iguais.
- `packages/core` mantém parsing normalizado, regras de compatibilidade e score sem I/O de rede.
- `apps/api` controla upload, extração, leitura permitida da vaga e orquestração do provedor de IA por interface injetável.
- O usuário pode escolher currículo com estilo próximo ao original ou currículo simples para ATS; o produto oferece ambos.
- Requisito ausente não vira experiência automaticamente: perguntar ao usuário e usar temporariamente a resposta confirmada como evidência antes de incluir.
- Sem conta e sem persistência no servidor. Remover arquivos temporários após processamento, inclusive em erro; nunca registrar conteúdo pessoal em logs.
- A saída mantém o idioma solicitado pelo usuário e não cria fatos, números, certificações ou resultados não confirmados.

## Restrições e tratamento de falhas

- Aceitar apenas arquivos e tamanhos definidos pela API; validar tipo real do conteúdo, não só a extensão.
- Tratar PDFs sem texto extraível com mensagem clara e alternativa de colar a descrição do currículo.
- Buscar apenas páginas de vaga públicas e acessíveis; validar URLs e restringir destinos de rede para evitar acesso a endereços internos. Disponibilizar colagem da descrição como fallback.
- Se extração da vaga, análise ou geração falhar, preservar o currículo original, não produzir score enganoso e explicar como continuar.
- Respostas do provedor de IA devem ser validadas por schema antes de uso. Falha ou resposta inválida não pode adicionar fatos ao currículo.
- Não enviar dados pessoais a logs, telemetria ou mensagens de erro.

## Critérios de aceite

- Uma candidatura pode ser analisada sem criar conta.
- Para currículo em português ou inglês, a análise identifica correspondências e lacunas e explica a origem das conclusões.
- O mesmo currículo normalizado e o mesmo conjunto estruturado de requisitos geram o mesmo score determinístico; a interpretação por IA é uma etapa separada.
- Requisitos ausentes/ambíguos acionam pergunta; só respostas confirmadas pelo usuário podem alimentar conteúdo novo.
- Ambas as versões são geradas e avaliadas, mantendo o idioma escolhido.
- Nenhuma versão contém experiência, habilidade, certificação, métrica ou resultado sem evidência do currículo ou confirmação do usuário.
- URLs inválidas, páginas inacessíveis, arquivos inválidos e falhas do provedor produzem erros claros e não expõem dados pessoais.
- Testes do core não dependem de rede; dependências de IA e HTTP são injetáveis e mockáveis.

## Validações futuras

- Revisar a rubrica e os pesos do score com exemplos reais de currículos e vagas; não apresentá-los como universais.
- Expandir gradualmente as fontes de vagas públicas após validar compatibilidade e regras de acesso de cada site.
- Avaliar OCR, entrada DOCX, persistência de perfil ou troca de provedor apenas como escopo posterior.
