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

- **`index.html`**: todos os ecrãs são `<div class="screen">` estáticos (login, dashboard, calendário, detalhes do evento, presenças, gestão de utilizadores, gestão de eventos, relatório de assiduidade). Carrega um único `<script type="module" src="/main.js">`, que o Vite empacota com as suas dependências.
- **`src/supabase.js`**: cria o cliente Supabase (`supabase-js` do npm, `import.meta.env.VITE_*`) e exporta-o; também o põe em `window.supabaseClient`, que os testes de fumo usam.
- **`main.js`**: quase toda a lógica da app (cerca de 1600 linhas), num módulo ES (strict mode). Importa o cliente de `src/supabase.js`. As funções de topo de um módulo não são globais, mas as que são chamadas a partir de atributos `onclick`/`onsubmit` inline têm de ser: estão expostas no bloco `Object.assign(window, { ... })` no fim do ficheiro (ou definidas como `window.fn = ...`). Ao chamar uma função nova num handler inline, acrescenta-a a esse bloco. O teste `tests/smoke/build.spec.mjs` verifica que todos os handlers inline existem como funções globais. Código novo vai para módulos próprios em `src/` (ex.: `src/relatorio/periodos.js`).
  - Estado global em variáveis de topo: `currentUser`, `userTeams`, `selectedTeam`, `editingEventId`, `reportData`.
  - Navegação: `showScreen(screenId)` esconde todos os ecrãs e mostra um. Ao adicionar um ecrã novo, acrescenta o id à lista `allScreens` dentro de `showScreen`.
  - O padrão habitual é `showX()` (mudar de ecrã) seguido de `loadX()` (consulta ao Supabase e renderização via template strings em `innerHTML`).
  - Cabeçalho dos ecrãs: `<div class="header">` é filho direto do `.screen` (antes do `.container`) e é `position: sticky`, por isso não precisa de compensação de altura no conteúdo. Leva `[.btn-back] [h1] [.header-acoes]`; os botões de ação vão dentro de `.header-acoes`, que abaixo de 600 px passa a uma 2.ª linha. O teste `tests/smoke/cabecalho.spec.mjs` verifica, em cada ecrã, que nada fica tapado, que o título fica numa linha e que não há scroll horizontal.

## Modelo de dados e autenticação (Supabase)

- Tabelas usadas pelo frontend: `users`, `epocas`, `escaloes`, `teams`, `team_coaches` (treinadores de cada equipa), `events`, `athletes`, `athlete_teams`, `athlete_contacts`, `attendances`, `justifications`. As tabelas `messages`, `competition_series` e `competition_standings` ainda existem na base de dados, mas já não são usadas (saem numa migração da Fase 2). O esquema de produção antes da Fase 2 (tabelas, colunas, políticas RLS, privilégios e triggers) está documentado em `docs/esquema-atual.md`, e a consulta para o voltar a levantar em `docs/consulta-esquema.sql`. As alterações desde então estão nas migrações. As tabelas `escaloes` e `epocas` existem desde a 2.1; `team_coaches` desde a 2.2, que apagou `user_teams`; `athlete_teams` e `athlete_contacts` desde a 2.3.
- As presenças e o relatório de assiduidade baseiam-se na tabela `athletes`, não em `users`.
- Atletas (desde a tarefa 2.3): `athletes` é a pessoa, sem época nem equipa (`nome`, `ano_nascimento`, `anonimizada_em`). A equipa vem de `athlete_teams` (inscrição: `numero`, `posicoes` como array de códigos da lista fixa `distribuidora`/`oposta`/`central`/`zona_4`/`libero`, `entrada_em`, `saida_em`). A atleta conta no dia `d` se `entrada_em <= d <= saida_em` (sem saída, conta sempre); "remover" é preencher `saida_em`, e só o coordenador apaga. Uma atleta pode estar em 2 equipas (A7). Os contactos do EE estão em `athlete_contacts` (1:1), que o treinador só vê enquanto a atleta tiver uma inscrição em vigor numa equipa sua não arquivada (`can_edit_athlete`); o nome continua visível pelo histórico (`can_see_athlete`, vista `v_historico_atleta`). O ecrã de presenças lista as inscritas na data do evento mais quem já tem presença marcada (`src/atletas/inscricoes.js`).
- Autenticação por username: o username é convertido em `<username em minúsculas>@lvc.local` (`emailDeUsername`, `src/utilizadores/contas.js`) antes de chamar o Supabase Auth. Não há registo público (desde a 2.5): as contas são criadas na Gestão.
- Papéis (desde a tarefa 2.1): `users.role` é `super_admin`, `coordenador` ou `treinador`, todos globais, e `users.ativo` desliga uma conta (o RLS não lhe dá acesso a nada além da própria linha). O papel `jogador` desapareceu. O cliente só pode alterar o próprio `users.nome` (privilégios por coluna); o papel de uma conta nova vem de `raw_app_meta_data.role` (trigger `handle_new_user`), e sem ele a conta fica inativa. Isto só vale para contas inseridas diretamente (seed, SQL): o Auth (`auth.admin.createUser`) grava o `app_metadata` depois do INSERT, e a Edge Function `admin-users` define o perfil (`role`, `nome`, `ativo`) a seguir.
- `anon` não tem privilégios em `public`, e as funções de `public` não têm `EXECUTE` para `PUBLIC`: uma função nova chamada pelo cliente precisa de `grant execute ... to authenticated`. Helpers de RLS: `app_role()`, `is_coord()`, `is_coach_of(team_id)`, `can_manage_team(team_id)`, `partilha_equipa(user_id)`.
- Migrações em `supabase/migrations/`, reversões em `supabase/reversoes/`, testes RLS em `supabase/tests/` (ver `tests/README.md`).
- Privilégios: não depender dos privilégios por omissão do projeto, que diferem entre produção (projeto antigo, dá tudo a todos) e o LVC-dev (projeto novo, quase nada). Cada objeto novo leva `grant`s explícitos para `authenticated`. O `service_role` (Edge Functions) tem privilégios explícitos em tudo o que está em `public` e nos privilégios por omissão do `postgres` desde a migração `20261207100000_privilegios_service_role`.
- Equipas (desde a tarefa 2.2): uma linha de `teams` por equipa **por época** (`epoca_id`; o nome é `nome` e o escalão é o código de `escaloes`), com `estado` `pendente` → `aprovada` → `ativa` (ou `arquivada`). Os treinadores estão em `team_coaches` (no máximo 2, só contas ativas `treinador`/`coordenador`). Os triggers fazem cumprir as regras para pedidos de clientes: o treinador só propõe (fica `pendente` e associado como treinador), só o coordenador aprova, e uma equipa aprovada com 2 treinadores passa a `ativa` sozinha (nunca se põe `ativa` à mão). Se um treinador sair, a equipa continua ativa e aparece na vista `teams_alertas`. O dashboard mostra as equipas não arquivadas da época atual (`src/equipas/`). O ecrã "Equipas" (desde a 3.1, só coordenador e super_admin, botão no dashboard) lista as equipas por época e cria, edita, arquiva e desarquiva (`src/equipas/gestao.js`); a equipa criada pelo coordenador fica `aprovada`. Desde a 3.2, a janela "Treinadores" de cada equipa não arquivada (pendentes incluídas) retira e adiciona treinadores (`src/equipas/treinadores.js`), e as equipas ativas com menos de 2 treinadores (`teams_alertas`) aparecem num aviso no ecrã Equipas e no dashboard do coordenador. É o único sítio onde se atribuem treinadores: a Gestão de Utilizadores só mostra as equipas de cada conta.
- Gestão de contas (desde a 2.5): o ecrã de Gestão (super_admin e coordenador) usa só a Edge Function, através de `chamarAdminUsers` (`src/utilizadores/contas.js`); o frontend não usa `auth.admin` nem `signUp` (o teste `build.spec.mjs` verifica-o). As ações visíveis em cada linha seguem `acoesPermitidas`, que espelha as regras da função. A Edge Function `admin-users` (desde a 2.4, `supabase/functions/admin-users/`) faz `criar`, `repor_password`, `desativar`, `reativar` e `alterar_papel` com a chave de serviço; o papel de quem chama vem de `public.users`. O código fica num só `index.ts` (deploy por colagem no painel, nunca pela VM); testes com `npm run test:deno`.

## Convenções

- Commits no estilo conventional (`feat:`, `fix:`, `refactor:`, `style:`, `chore:`).
- A app é usada sobretudo em telemóvel: as alterações de layout têm de funcionar em ecrãs estreitos (ver as media queries em `style.css`).
