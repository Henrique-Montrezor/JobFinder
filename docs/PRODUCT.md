# JobFinder — Visão do Produto

## Fase 1 (atual): Analisador ATS + Adaptador de Currículo

Entrada da primeira versão:
- Currículo em PDF com texto extraível (máximo 10 MiB) ou texto colado, em português ou inglês.
- Link público HTTP(S) da vaga ou descrição colada; URLs privadas, autenticadas ou bloqueadas são recusadas.
- Consentimento explícito antes do envio do currículo e da vaga ao primeiro provedor da versão, OpenAI (`OPENAI_API_KEY` e `OPENAI_MODEL`); o adapter permite trocar de provedor.

Saída:
1. **Relatório de compatibilidade ATS** — score estimado de 0 a 100, requisitos encontrados/parciais/ausentes, evidências do currículo e recomendações. O score inicial usa 80% de aderência ponderada aos requisitos e 20% de verificações de estrutura; requisitos obrigatórios pesam 3, desejáveis pesam 1, e evidência completa/confirmada vale 1, parcial 0,5 e ausente 0.
2. **Duas versões do currículo em PDF** — uma aproxima o estilo e a ordem de seções do original; a outra usa layout simples, de coluna única, para leitura ATS. Ambas mantêm o idioma escolhido e só incluem fatos presentes no currículo ou confirmados pelo candidato.
3. **Perguntas de confirmação** — se um requisito não aparece ou está ambíguo, o sistema pergunta ao candidato; só inclui a experiência após confirmação.

A primeira versão não exige conta e não mantém currículos ou vagas no servidor. Os dados ficam somente na memória da página até o candidato iniciar uma nova análise ou fechar a sessão. PDFs digitalizados sem texto extraível devem ser enviados como texto colado; OCR e entrada DOCX ficam fora do MVP.

O score é uma estimativa transparente do JobFinder, não uma pontuação oficial ou garantia de retorno de uma empresa. A versão “estilo próximo ao original” é uma aproximação, não uma cópia fiel de qualquer layout.

## Fase 2: Job Scraper / Agregador

- Buscar vagas na web e centralizar na plataforma.
- Ranquear vagas pelo perfil extraído do currículo (reutiliza o motor ATS da fase 1).
