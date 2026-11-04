# JobFinder — Agent Harness

Instruções para qualquer agente de código (Claude Code, Copilot, Codex, Cursor, Gemini).

## Bootstrap obrigatório

1. Antes de qualquer tarefa, leia `.claude/skills/using-superpowers/SKILL.md` e siga-o.
2. Verifique se alguma skill em `.claude/skills/` se aplica à tarefa e carregue-a antes de agir.
3. Fluxo padrão (Superpowers): `brainstorming` → `writing-plans` → `subagent-driven-development` ou `executing-plans` → `test-driven-development` → `requesting-code-review` → `verification-before-completion` → `finishing-a-development-branch`.
4. Bugs: `systematic-debugging`. Nunca declare "pronto" sem evidência (`verification-before-completion`).

## Produto

Ver [docs/PRODUCT.md](docs/PRODUCT.md). Fase atual: **Fase 1 — Analisador ATS + Adaptador de currículo por vaga**.
Specs aprovadas: `docs/superpowers/specs/`. Planos: `docs/superpowers/plans/`.

## Stack

- Node.js 24 + TypeScript (strict, ESM), npm workspaces
- `packages/core` — domínio puro (parsing, scoring ATS, adaptação). Sem I/O de rede/HTTP.
- `apps/api` — Fastify + Zod (upload de currículo, scraping de vaga por link, orquestração LLM)
- `apps/web` — React + Vite
- Testes: Vitest (TDD obrigatório: RED → GREEN → REFACTOR)

## Comandos

| Ação | Comando |
|---|---|
| Instalar | `npm install` |
| Testes | `npm test` |
| Typecheck | `npm run typecheck` |
| API dev | `npm run dev:api` |
| Web dev | `npm run dev:web` |

Toda mudança deve terminar com `npm run typecheck` e `npm test` verdes.

## Regras

- YAGNI/DRY. Menor diff correto vence.
- Lógica de negócio em `packages/core`, testada sem rede. LLM/HTTP atrás de interfaces injetáveis (mockáveis em testes).
- Currículo e vaga podem estar em PT-BR ou EN; a saída deve manter o idioma escolhido pelo usuário.
- Nunca inventar experiências/certificações no currículo adaptado — só reescrever, reordenar e destacar fatos existentes.
- Segredos só via `.env` (ver `.env.example`). Nunca commitar `.env`.
- Dados pessoais (currículos) não devem ser logados.
