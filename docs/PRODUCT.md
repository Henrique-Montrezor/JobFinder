# JobFinder — Visão do Produto

## Fase 1 (atual): Analisador ATS + Adaptador de Currículo

Entrada:
- Currículo do usuário (PDF/DOCX/texto), em PT-BR ou EN.
- Vaga: selecionada na plataforma ou adicionada via link (scraping da descrição).

Saída:
1. **Relatório ATS** — score 0–100 do currículo contra a vaga, com:
   - match de palavras-chave (hard skills, soft skills, ferramentas, certificações) — presentes/ausentes;
   - aderência de cargo/senioridade/anos de experiência;
   - checagens de formatação ATS-friendly (seções padrão, sem tabelas/colunas/imagens, datas legíveis, contato);
   - recomendações priorizadas.
2. **Currículo adaptado** — versão reescrita para a vaga maximizando o score, sem inventar fatos; exportável (DOCX/PDF/Markdown); comparação antes/depois do score.

Questões em aberto (resolver no `brainstorming`):
- Provedor de LLM (Anthropic/OpenAI/local) e estratégia de custo.
- Score determinístico (core) vs. avaliação assistida por LLM — proporção.
- Persistência/contas de usuário já na fase 1 ou sessão anônima.
- Fontes de vaga suportadas via link (LinkedIn, Gupy, Indeed, Greenhouse, Lever...) e limites legais/ToS de scraping.

## Fase 2: Job Scraper / Agregador

- Buscar vagas na web e centralizar na plataforma.
- Ranquear vagas pelo perfil extraído do currículo (reutiliza o motor ATS da fase 1).
