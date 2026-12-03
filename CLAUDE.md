# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Visão geral

"Lousã Volei" (LVC): app web de gestão de equipas de voleibol (eventos/calendário, presenças, classificações, chat de equipa, mensagens diretas, gestão de utilizadores, relatório de assiduidade). Frontend em JavaScript puro, sem framework e sem bundling; o backend é Supabase (Auth, Postgres, Realtime). UI e comentários em português.

## Executar localmente

Não há passo de build nem linter. Os ficheiros são servidos tal como estão.

Testes (ver `tests/README.md`): `npm run test:unit` (Vitest) e `npm run test:smoke` (Playwright contra o LVC-dev; precisa de `.env.test`). O `.env.test` tem credenciais do LVC-dev: não o leias nem mostres o conteúdo.

1. O `index.html` carrega `env.js` (não está versionado), que tem de definir `window.ENV = { SUPABASE_URL, SUPABASE_KEY }`. Para o gerar a partir das variáveis de ambiente (usar só um projeto Supabase de desenvolvimento):
   ```
   VITE_SUPABASE_URL=... VITE_SUPABASE_KEY=... node build-env.js
   ```
   O `env.js` está no `.gitignore`.
2. Servir a raiz do repositório com qualquer servidor estático, por exemplo `python3 -m http.server 3000`.

Atenção a dois pontos:
- O `node_modules/` não é versionado e a app não precisa dele. O `npm install` só faz falta para usar o Vite, que é opcional. O `package.json` não declara as dependências que o `package-lock.json` lista (`@supabase/supabase-js`, `vite`).
- Deploy: a Vercel corre `node build-env.js` e serve a raiz (`vercel.json`). Não faças deploy.

## Arquitetura

- **`index.html`**: todos os ecrãs são `<div class="screen">` estáticos (login, dashboard, calendário, detalhes do evento, presenças, classificações, chat, DMs, gestão de utilizadores, gestão de eventos, relatório de assiduidade). O cliente Supabase vem do CDN (`window.supabase`), não do npm.
- **`main.js`**: toda a lógica da app (cerca de 2000 linhas), carregada como script clássico (não é módulo ES). As funções são chamadas a partir de atributos `onclick`/`onsubmit` inline, por isso têm de ser globais (declarações de função de topo ou `window.fn = ...`). Se converteres o ficheiro para módulo, partem-se todos os handlers inline.
  - Estado global em variáveis de topo: `currentUser`, `userTeams`, `selectedTeam`, `chatSubscription`, `editingEventId`, `reportData`.
  - Navegação: `showScreen(screenId)` esconde todos os ecrãs e mostra um. Ao adicionar um ecrã novo, acrescenta o id à lista `allScreens` dentro de `showScreen`.
  - O padrão habitual é `showX()` (mudar de ecrã) seguido de `loadX()` (consulta ao Supabase e renderização via template strings em `innerHTML`).
  - Existem helpers de debug `window.test*` (ex.: `testConnection`, `testGetMyTeams`) para usar na consola do browser.

## Modelo de dados e autenticação (Supabase)

- Tabelas usadas: `users`, `teams`, `user_teams` (ligação utilizador↔equipa com `role`), `events`, `athletes`, `attendances`, `justifications`, `messages`, `competition_series`, `competition_standings`. O esquema atual (tabelas, colunas, políticas RLS, privilégios e triggers) está documentado em `docs/esquema-atual.md`, e a consulta para o voltar a levantar em `docs/consulta-esquema.sql`. Ainda não há migrações versionadas.
- As presenças e o relatório de assiduidade baseiam-se na tabela `athletes`, não em `users` (houve uma migração recente nesse sentido).
- Autenticação por username: o username é convertido em `${username}@LVC.local` antes de chamar o Supabase Auth.
- Papéis: `super_admin` (global, em `users.role`; dá acesso ao ecrã de gestão), e `coordenador`, `treinador` e `jogador` (por equipa, em `user_teams.role`). Um `jogador` só pode enviar DMs a treinadores e coordenadores.
- O chat de equipa usa Supabase Realtime (`supabaseClient.channel(...)`) e tem de fazer unsubscribe no logout.
- A criação de utilizadores chama `supabaseClient.auth.admin.createUser`, o que exige a service role key e por isso não funciona com a anon key no browser.

## Convenções

- Commits no estilo conventional (`feat:`, `fix:`, `refactor:`, `style:`, `chore:`).
- A app é usada sobretudo em telemóvel: as alterações de layout têm de funcionar em ecrãs estreitos (ver as media queries em `style.css`).
