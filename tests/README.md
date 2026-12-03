# Testes

| Comando | O que corre | Precisa de |
|---|---|---|
| `npm run test:unit` | Vitest: funções puras (`tests/unit/`) | nada |
| `npm run test:smoke` | Playwright: testes de fumo (`tests/smoke/`) contra a app local ligada ao **LVC-dev**, em telemóvel (390×844, toque) e desktop | `.env.test`, Chromium |
| `BASE_URL=<url> npm run test:smoke -- --grep @readonly` | Só os testes que não escrevem, contra um URL publicado (ex.: preview da Vercel) | `.env.test` |

## Preparação (uma vez)

```bash
npm ci
npx playwright install chromium
# Linux sem as bibliotecas do browser (precisa de sudo):
sudo npx playwright install-deps chromium
cp .env.test.example .env.test   # e preencher; nunca com dados de produção
```

O LVC-dev tem de ter a migração base e o seed aplicados (`supabase/migrations/`, `supabase/seed/e2e.sql`) e as contas `e2e_*`. Os testes usam os UUID fixos do seed. Se os dados ficarem num estado estranho, voltar a correr o seed repõe-nos.

## Como funcionam

- O Playwright faz `vite build` e serve o `dist/` com `vite preview` na porta 4173: os testes correm sempre contra o build de produção. O Vite lê `VITE_SUPABASE_URL`/`VITE_SUPABASE_KEY` do ambiente, que o `playwright.config.mjs` carrega do `.env.test`. Se já houver um servidor na 4173, fora de CI é reutilizado: parar o servidor antigo para testar um build novo.
- `build.spec.mjs` verifica que todos os handlers inline (`onclick`, `onsubmit`, ...) do `index.html` e dos templates do `main.js` existem como funções globais, e que a app não pede `env.js` nem o CDN.
- Para testar contra o servidor de desenvolvimento: `npm run dev` (com as variáveis no ambiente) e `BASE_URL=http://127.0.0.1:3000 npm run test:smoke`.
- Os testes que escrevem dados (hoje só `presencas.spec.mjs`) **não** têm a tag `@readonly`. Correm um de cada vez (`workers: 1`) e deixam os dados como estavam.
- Um teste sem credenciais para o papel de que precisa é saltado (skip), com a indicação da variável em falta.
- Alguns testes de fumo verificam valores exatos do seed (ex.: cartões do relatório de assiduidade). Valores que a app mostra mal hoje estão marcados `DEFEITO CONHECIDO` no código do teste: o teste descreve o comportamento atual, e muda quando o defeito for corrigido.
- Depois de uma falha: relatório em `playwright-report/` (`npx playwright show-report`) e traces em `test-results/`.

## Testes unitários sobre o `main.js`

O `main.js` ainda é um script clássico. `tests/unit/support/carregar-main.mjs` avalia-o num contexto isolado do Node para testar as funções de topo. Os testes em `periodos.test.mjs` descrevem o comportamento **atual**, incluindo defeitos conhecidos (marcados `DEFEITO CONHECIDO`). Quando esse código for substituído, os testes passam a importar os módulos novos.
