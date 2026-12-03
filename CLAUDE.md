# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Visão geral

"Lousã Volei" (LVC): app web de gestão de equipas de voleibol (eventos/calendário, presenças, gestão de utilizadores, relatório de assiduidade). Frontend em JavaScript puro, sem framework e sem bundling; o backend é Supabase (Auth, Postgres). UI e comentários em português.

## Executar localmente

Build com Vite (`npm ci` primeiro). Não há linter.

Testes (ver `tests/README.md`): `npm run test:unit` (Vitest) e `npm run test:smoke` (Playwright contra o LVC-dev; precisa de `.env.test`). Os testes de fumo correm contra o build (`vite build` + `vite preview`). O `.env.test` tem credenciais do LVC-dev: não o leias nem mostres o conteúdo.

- `npm run dev`: servidor de desenvolvimento na porta 3000.
- `npm run build`: gera `dist/`. Precisa de `VITE_SUPABASE_URL` e `VITE_SUPABASE_KEY` no ambiente (ou num `.env.local`, que não é versionado); sem elas o build falha de propósito. Usar só um projeto Supabase de desenvolvimento.
- `npm run preview`: serve o `dist/` na porta 4173.

Deploy: a Vercel corre `npm ci` e `npm run build` e serve o `dist/` (`vercel.json`). Não faças deploy.

## Arquitetura

- **`index.html`**: todos os ecrãs são `<div class="screen">` estáticos (login, dashboard, calendário, detalhes do evento, presenças, gestão de utilizadores, gestão de eventos, relatório de assiduidade). Carrega primeiro o módulo `src/supabase.js` (empacotado pelo Vite: `supabase-js` do npm, `import.meta.env.VITE_*`), que cria o cliente e o põe em `window.supabaseClient`, e depois o `main.js` com `defer`. A ordem dos dois scripts importa.
- **`main.js`**: toda a lógica da app (cerca de 1600 linhas), carregada como script clássico (não é módulo ES). O Vite não o empacota: um plugin no `vite.config.mjs` copia-o tal como está para `dist/main.js` (até à tarefa 1.4). As funções são chamadas a partir de atributos `onclick`/`onsubmit` inline, por isso têm de ser globais (declarações de função de topo ou `window.fn = ...`). Se converteres o ficheiro para módulo, partem-se todos os handlers inline. O teste `tests/smoke/build.spec.mjs` verifica que todos os handlers inline existem como funções globais.
  - Estado global em variáveis de topo: `currentUser`, `userTeams`, `selectedTeam`, `editingEventId`, `reportData`.
  - Navegação: `showScreen(screenId)` esconde todos os ecrãs e mostra um. Ao adicionar um ecrã novo, acrescenta o id à lista `allScreens` dentro de `showScreen`.
  - O padrão habitual é `showX()` (mudar de ecrã) seguido de `loadX()` (consulta ao Supabase e renderização via template strings em `innerHTML`).
  - Existem helpers de debug `window.test*` (ex.: `testConnection`, `testGetMyTeams`) para usar na consola do browser.

## Modelo de dados e autenticação (Supabase)

- Tabelas usadas pelo frontend: `users`, `teams`, `user_teams` (ligação utilizador↔equipa com `role`), `events`, `athletes`, `attendances`, `justifications`. As tabelas `messages`, `competition_series` e `competition_standings` ainda existem na base de dados, mas já não são usadas (saem numa migração da Fase 2). O esquema atual (tabelas, colunas, políticas RLS, privilégios e triggers) está documentado em `docs/esquema-atual.md`, e a consulta para o voltar a levantar em `docs/consulta-esquema.sql`. Ainda não há migrações versionadas.
- As presenças e o relatório de assiduidade baseiam-se na tabela `athletes`, não em `users` (houve uma migração recente nesse sentido).
- Autenticação por username: o username é convertido em `${username}@LVC.local` antes de chamar o Supabase Auth.
- Papéis: `super_admin` (global, em `users.role`; dá acesso ao ecrã de gestão), e `coordenador`, `treinador` e `jogador` (por equipa, em `user_teams.role`).
- A criação de utilizadores chama `supabaseClient.auth.admin.createUser`, o que exige a service role key e por isso não funciona com a anon key no browser.

## Convenções

- Commits no estilo conventional (`feat:`, `fix:`, `refactor:`, `style:`, `chore:`).
- A app é usada sobretudo em telemóvel: as alterações de layout têm de funcionar em ecrãs estreitos (ver as media queries em `style.css`).
