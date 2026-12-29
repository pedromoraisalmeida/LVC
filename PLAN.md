# PLAN.md — Próxima fase do LVC (perfis, equipas, épocas e assiduidade)

## Contexto

A app hoje serve sobretudo para consultar o calendário e marcar presenças, e foi pensada para atletas com conta (papel `jogador`). A nova fase muda o modelo:
- as atletas deixam de ter conta;
- há treinadores e coordenadores com responsabilidades diferentes;
- as equipas passam por aprovação e pertencem a uma época desportiva;
- a assiduidade passa a ser a funcionalidade principal.

Decisões já tomadas:
- O chat, as mensagens diretas e as classificações saem do código. A integração com a federação fica para uma fase futura.
- Os testes de fumo correm contra o **LVC-dev**.
- Produção só tem dados de teste e **ainda não está em uso**: até ao lançamento, as migrações em produção podem ser aplicadas em lote no fim de cada fase.
- Frontend em **módulos ES com build Vite**.
- **Épocas desportivas entram já no modelo** (Fase 2).

Todas as alterações de interface têm de funcionar em ecrãs estreitos (largura de referência: 360–390 px).

## Mínimo utilizável (★)

O primeiro marco é os treinadores conseguirem usar a app no dia a dia. Inclui:
- contas criadas pelo coordenador;
- equipas (com época e aprovação);
- atletas;
- treinos recorrentes;
- marcação rápida;
- grelha de assiduidade.

As tarefas marcadas com **★** nas tabelas da secção 4 fazem parte deste marco e são feitas primeiro, pela ordem numérica. As restantes ficam para depois do marco.

---

## 1. O que existe hoje, face aos requisitos

| Área | Estado atual (código) | Diferença para o pedido |
|---|---|---|
| Autenticação | Username convertido em `${username}@LVC.local` (`main.js`, `handleAuth`). O trigger `handle_new_user` cria a linha em `users` com `role = 'jogador'` para qualquer conta nova. O registo público ("Criar nova") está desligado no Auth de produção desde 2026-12-03, mas o formulário continua no frontend (ver `docs/esquema-atual.md`). | Remover o registo público; contas criadas só por coordenador ou super_admin. |
| Criação de utilizadores | `createUser` chama `auth.admin.createUser` no browser. Com a anon key falha sempre; só funcionaria com a service_role key no browser. `deleteUser` só apaga `public.users`, não o Auth. `editUser` aceita qualquer papel escrito num `prompt()`. | Edge Function no servidor. Hoje `users` não tem políticas de escrita, por isso criar, editar e apagar falham sempre no cliente. |
| Papéis | `users.role` é global (só o `super_admin` é usado). `user_teams.role` é por equipa (`jogador`, `treinador`, `coordenador`). | O coordenador passa a ser global (e pode também treinar uma equipa); o treinador fica associado a equipas; o `jogador` desaparece. |
| Equipas | `teams`: `name`, `escalao` (texto livre), `descricao`, `ativo`. Não há estado, proponente, aprovação nem época. A RLS foi corrigida a 28/11 (`teams_accessible` + `teams_super_admin_select`). | Época, estados, proposta e aprovação, 2 treinadores, escalões de uma lista fixa. |
| Atletas | `athletes`: `nome`, `numero`, `posicao`, `team_id`, presas a uma equipa. | Pessoa separada da inscrição por época; contacto do EE; dados mínimos; histórico entre épocas e escalões. |
| Eventos | `events`: `tipo`, `data`, `hora`, `local`, `oponente`, `descricao`, mais colunas de resultado (`sets_nós`…). `events` só tem política de SELECT, por isso a escrita de eventos nunca funcionou. Além disso, a gestão de eventos escreve `titulo`, uma coluna que não existe. O botão "Gerenciar" está sempre escondido (`showCalendar`). | Treinos recorrentes com exceções e cancelamentos; jogos com convocatória. |
| Presenças | `attendances` com `status` `confirmado`/`ausente`/`justificado` e `justification_id` a apontar para `justifications` (`tipo` + `descricao` em texto livre). Leitura e escrita em dois passos, sem upsert. Só guarda `marcado_em`/`confirmado_em`, sem registo de quem marcou. | 5 estados, motivo apenas como categoria, registo de quem marcou e quando, marcação rápida. |
| Relatório | Escreve-se `ausente` mas conta-se `falta`, por isso as faltas aparecem sempre a 0. O filtro `.eq('events.team_id', …)` sobre a relação embebida, sem `!inner`, não filtra por equipa nem por período. "Mês Atual" são os últimos 30 dias. As datas são calculadas em UTC. A exportação é só um placeholder. | Grelha, dashboards por papel, exportação para Excel e PDF. |
| Chat, DMs, classificações | Código existe, mas os botões estão escondidos (TODO em `showCalendar`). | Remover. |
| Segurança do frontend | Dados inseridos no HTML com `innerHTML` sem escapar (nomes, descrições, mensagens), o que permite XSS. | Escapar ou usar `textContent`. |
| RLS | Documentado em `docs/esquema-atual.md` (tarefa 0.4). Correções manuais a 2026-12-03: as políticas de leitura de `athletes` e `justifications` passaram de `public` para `authenticated`, e o `TRUNCATE` foi revogado a `anon` e `authenticated`. `anon` mantém os restantes privilégios em todas as tabelas. `users`, `teams` e `events` não têm políticas de escrita. | Esquema e políticas versionados em `supabase/migrations/`. |
| Estrutura | `main.js` com cerca de 2000 linhas, script clássico, supabase-js do CDN sem versão fixa, sem testes. | Módulos ES + Vite, dependências com versão fixa, testes de fumo. |

---

## 2. Modelo de dados proposto

Convenções:
- Nomes em português.
- Valores enumerados com `CHECK` ou tabelas de referência.
- RLS ativo em todas as tabelas.
- `created_at`/`created_by` e `updated_at`/`updated_by` preenchidos por trigger a partir de `auth.uid()`; nunca vêm do cliente.

### Tabelas

- **`escaloes`** (referência, populada pela migração): `codigo` (PK), `nome`, `ordem`. Valores: GiraVolei, Minis A, Minis, Infantis, Iniciados, Juvenis, Juniores, Seniores M, Seniores F.
- **`epocas`**: `id`, `nome` (ex.: `2026/27`), `data_inicio`, `data_fim`, `atual` (bool; um índice único parcial garante que só há uma época atual). A app abre por defeito na época atual.
- **`users`** (perfil 1:1 com `auth.users`): `id`, `username`, `nome`, `role` (`super_admin` | `coordenador` | `treinador`), `ativo`. O cliente só pode alterar o próprio `nome` (privilégios por coluna); `role` e `ativo` só mudam pela Edge Function.
- **`teams`** (uma linha por equipa **por época**): `id`, `epoca_id`, `nome`, `escalao`, `descricao`, `estado`, `proposta_por`, `aprovada_por`, `aprovada_em`, `ativada_em`, `equipa_anterior_id` (liga à mesma equipa na época anterior, para o histórico).
  - Os estados são `pendente`, `aprovada`, `ativa` e `arquivada`.
  - Um trigger passa a equipa a `ativa` quando ela está aprovada **e** tem 2 treinadores.
  - Uma equipa ativa **continua ativa** se um treinador sair (A1). A vista `teams_alertas` assinala ao coordenador as equipas ativas com menos de 2 treinadores, para nomear um substituto.
- **`team_coaches`**: `team_id`, `user_id`, PK composta. Um trigger rejeita um 3.º treinador em simultâneo e aceita apenas utilizadores com papel `treinador` ou `coordenador`.
- **`athletes`** (a pessoa, independente da época): `id`, `nome`, `ano_nascimento` (opcional, para sugerir o escalão), `anonimizada_em`. Não guarda morada, cartão de cidadão, fotografia nem notas livres.
- **`athlete_contacts`** (1:1 com `athletes`, desde a 2.3): `ee_nome`, `ee_telefone`, `ee_email` (opcional). O treinador só os vê enquanto a atleta tiver uma inscrição em vigor numa equipa sua não arquivada; depois continua a ver o nome, para o histórico.
- **`athlete_teams`** (inscrição da atleta numa equipa de uma época): `athlete_id`, `team_id`, `numero` (opcional), `posicoes` (opcional, várias, da lista fixa Distribuidora, Oposta, Central, Zona 4, Líbero e, desde a 3.4, Universal), `entrada_em`, `saida_em`, com PK (`athlete_id`, `team_id`). A `saida_em` é o último dia em que a atleta conta.
  - "Remover" uma atleta, para o treinador, preenche `saida_em`. Apagar definitivamente fica só para o coordenador.
  - O histórico da atleta entre épocas e escalões é a lista destas inscrições (vista `v_historico_atleta`).
  - Uma atleta pode estar inscrita em 2 equipas da mesma época (A7). As presenças e a % são sempre calculadas por equipa.
- **`training_series`**: `id`, `team_id`, `dias_semana` (`smallint[]`, 1=seg … 7=dom), `hora_inicio`, `hora_fim`, `local`, `data_inicio`, `data_fim` (por defeito, as datas da época).
- **`events`**: `id`, `team_id`, `tipo` (`treino` | `jogo`), `series_id`, `data`, `hora_inicio`, `hora_fim`, `local`, `adversario`, `casa_fora`, `estado` (`agendado` | `cancelado`), `motivo_cancelamento`, `alterado` (marca uma exceção à série), `notas`.
  - (4.3) Um evento cancelado tem sempre motivo. As presenças que já tinha ficam guardadas, não contam para as estatísticas e só voltam a poder mudar se o cancelamento for anulado.
  - A função `gerar_eventos_serie(series_id)` cria os treinos da série. Quando a série é editada, regenera só os eventos futuros sem presenças marcadas e que não sejam exceções.
  - (4.1) `data_original`: dia da série de onde o treino veio, único por série, para um treino mudado de dia não ser gerado outra vez. `hora`, `oponente` e `descricao` ficam iguais a `hora_inicio`, `adversario` e `notas` (trigger); a interface deixou de as ler na 4.2 e saem na 4.4.
- **`epoca_pausas`** (4.1): `epoca_id`, `nome`, `tipo` (`feriado` | `ferias`), `data_inicio`, `data_fim`. Os feriados nacionais são pré-preenchidos em cada época; o coordenador acrescenta o municipal e as férias. As séries com `saltar_pausas` (por defeito) não geram treinos nesses dias.
- **`attendances`**: PK (`event_id`, `athlete_id`); `estado` (`presente` | `falta` | `falta_justificada` | `atraso` | `saida_antecipada`); `motivo` (`doenca` | `escola` | `lesao` | `outro`).
  - Um `CHECK` obriga a ter motivo quando o estado é `falta_justificada` e a não ter nos outros estados.
  - Um trigger rejeita atletas que não estavam inscritas na equipa na data do evento.
  - A escrita é feita por upsert.
  - (5.1) A regra da inscrição vale ao criar; uma presença já marcada pode ser corrigida se a inscrição ou a data do evento mudarem depois. `events.data` já é a data de Lisboa. `status`, `justification_id` e `id` ficam até à 5.2, sincronizados por trigger.
- **`attendance_log`**: `event_id`, `athlete_id`, `estado_antes`/`estado_depois`, `motivo_antes`/`motivo_depois`, `alterado_por`, `alterado_em`, `operacao`. É preenchida por um trigger `SECURITY DEFINER`; os clientes não têm permissão de escrita.
  - (5.1) `alterado_por` é sempre `auth.uid()`. Tem `team_id` (para o RLS) e não tem FK para o evento, a atleta nem a equipa. As contas apagadas ficam a nulo.
- **`unavailabilities`** (só jogos): PK (`event_id`, `athlete_id`), `motivo` (mesma categoria).
- **`callups`** (convocatória): PK (`event_id`, `athlete_id`). Um trigger rejeita atletas indisponíveis ou que não estejam inscritas na equipa.
- **Vistas de estatística** (`security_invoker`): `v_assiduidade_atleta`, `v_assiduidade_equipa_mes` e `v_treinos_por_marcar`. Regra de cálculo (A3):
  - contam como presença `presente`, `atraso` e `saida_antecipada`;
  - a percentagem só considera eventos não cancelados que já tenham marcação;
  - os eventos passados, não cancelados e sem nenhuma marcação aparecem à parte como "treinos por marcar".

### Removido do esquema
`user_teams`, `justifications`, `messages`, `competition_series` e `competition_standings`.

### Funções auxiliares de RLS
Todas `SECURITY DEFINER`, `STABLE`, com `search_path` fixo:
- `app_role()`: papel do utilizador autenticado;
- `is_coord()`: verdadeiro para `coordenador` e `super_admin`;
- `is_coach_of(team_id)`: o utilizador treina essa equipa;
- `can_manage_team(team_id)` = `is_coord() OR is_coach_of(team_id)`;
- `can_see_athlete(athlete_id)`: coordenador, ou treinador de uma equipa onde a atleta esteja ou tenha estado inscrita.

### Políticas RLS por papel

| Tabela | treinador | coordenador | super_admin |
|---|---|---|---|
| `escaloes`, `epocas` | Lê. | Lê; gere as épocas. | Igual ao coordenador. |
| `users` | Vê-se a si e aos colegas das suas equipas. Edita só o próprio `nome`. | Vê todos. Sem escrita direta (usa a Edge Function). | Igual. |
| `teams` | Vê as equipas que treina e as que propôs. Insere com `estado` forçado a `pendente`. Edita só as suas propostas enquanto pendentes. | Tudo. É o único que aprova (validado por trigger). | Igual. |
| `team_coaches` | Lê as linhas das suas equipas. Quem propõe é associado automaticamente. | CRUD; escolhe o 2.º treinador na aprovação (A2). | CRUD. |
| `athletes`, `athlete_teams` | CRUD nas inscrições das suas equipas (atletas pendentes incluídas, A6); "remover" = `saida_em`. | CRUD em todas; delete definitivo. | Igual. |
| `training_series`, `events` | CRUD nas suas equipas ativas. | CRUD em todas (A4). | Igual. |
| `attendances`, `unavailabilities`, `callups` | CRUD nos eventos das suas equipas. | CRUD em todas. | Igual. |
| `attendance_log` | Lê o das suas equipas; ninguém escreve diretamente. | Lê tudo. | Lê tudo. |

As políticas atuais de `teams` são substituídas por estas. Desaparece assim também o problema de um coordenador de uma equipa ver todas.

### Criação de utilizadores
Edge Function `admin-users` (Deno), com as ações `criar`, `repor_password` e `desativar`:
- valida o JWT de quem chama;
- o coordenador gere apenas treinadores; o super_admin gere coordenadores e treinadores;
- usa a `SUPABASE_SERVICE_ROLE_KEY` dos secrets da função, que nunca sai do servidor;
- cria a conta no Auth e a linha em `users` e, se a segunda falhar, desfaz a primeira.

O registo público é desligado no Auth do Supabase e o formulário sai do frontend.

### Retenção de dados (A5, a validar com a direção)
- O responsável pelo tratamento é o clube (direção). O consentimento é recolhido na inscrição.
- O contacto do EE é apagado no fim da época seguinte à saída da atleta, e o histórico de presenças é anonimizado.
- Implementação: a função `anonimizar_atletas_saidas(epoca_id)` limpa `ee_*`, substitui o nome por um identificador e marca `anonimizada_em`. Corre no fecho de cada época (tarefa 3.7) e não apaga as presenças.
- `attendance_log` (5.1): não tem nomes, mas o `athlete_id` liga à atleta e os motivos `doenca` e `lesao` são dados de saúde. A 3.7 tem de, por esta ordem e na mesma transação: (1) passar os motivos de `attendances` da atleta a `outro` (o CHECK exige um motivo); (2) pôr a nulo `motivo_antes` e `motivo_depois` das linhas dela em `attendance_log`, incluindo as que o passo 1 acabou de criar. As linhas ficam, para os estados e as datas continuarem coerentes. Só uma função `SECURITY DEFINER` o pode fazer, porque os clientes não escrevem no registo. As cópias `migracao_5_1*` têm os motivos originais e têm de ser apagadas antes.

### Migrações
- Ficheiros em `supabase/migrations/AAAAMMDDHHMMSS_<nome>.sql`, no formato da CLI do Supabase.
- Aplicas tu no LVC-dev ao longo de cada fase. **Até ao lançamento**, em produção aplicas em lote no fim de cada fase. Depois do lançamento passa a ser migração a migração, antes do merge.
- Cada migração vem com testes de RLS em SQL, `supabase/tests/rls_<tema>.sql`. Correm numa transação com `ROLLBACK`, simulando cada papel com `set local role authenticated` e `request.jwt.claims`, e lançam erro se alguma regra falhar. Podes corrê-los no SQL Editor do dev; se me deres a connection string do dev num `.env` local, corro-os eu com `psql`.

---

## 3. Testes de fumo (primeira tarefa a sério)

- **Ferramentas:** `@playwright/test` com Chromium e dois perfis, telemóvel (390×844, toque) e desktop. Vitest para funções puras: recorrência, cálculo de percentagens, períodos e épocas.
- **Comandos:**
  - `npm run test:smoke`: Playwright contra a app local, ligada ao LVC-dev.
  - `npm run test:unit`: Vitest.
  - `BASE_URL=<url-preview> npm run test:smoke -- --grep @readonly`: só os testes que não escrevem, contra um preview da Vercel.
- **Credenciais:** em `.env.test`, ignorado pelo git: URL e anon key do LVC-dev, mais um utilizador de teste por papel.
- **Dados de teste:** uma equipa "E2E Teste" no LVC-dev, criada por um seed que se pode reaplicar (`supabase/seed/e2e.sql`).
- **Cobertura inicial**, sobre a app atual:
  - login e logout;
  - o dashboard carrega sem erros na consola;
  - calendário e detalhe de evento;
  - marcar e desmarcar uma presença;
  - o treinador não vê equipas que não são suas.
- **Daí em diante:** cada PR acrescenta os seus testes. Um PR só está "feito" se `test:smoke` e `test:unit` passarem.

---

## 4. Fases e tarefas (um PR cada)

Notas para todas as fases:
- "Preview" é o deploy de preview que a Vercel cria para o PR. **Pressupõe-se a decisão D1**: as variáveis do preview apontam para o LVC-dev.
- Antes de cada PR com migração, aplicas a migração no LVC-dev.
- Todos os ecrãs são verificados a 390 px de largura (DevTools → modo dispositivo) e num telemóvel real.
- **★** = faz parte do mínimo utilizável.

### Fase 0 — Manutenção
| # | PR | Feito quando | Testar no preview |
|---|---|---|---|
| 0.1 ★ | `.vercelignore` (exclui `CLAUDE.md`, `PLAN.md`, `supabase/`, `tests/`, `docs/`) | `/CLAUDE.md` deixa de ser servido | `<preview>/CLAUDE.md` → 404 |
| 0.2 ★ | Remover `api.js` e corrigir o comentário em `main.js:1382` | Nenhuma referência ao ficheiro | O login e o dashboard funcionam como antes |
| 0.3 | Favicon (a partir de `logo.png`) | Ícone visível no separador | `<preview>/favicon.ico` → 200 |
| 0.4 ★ | Documentar o esquema atual em `docs/esquema-atual.md` (consulta D3) | Tabelas, colunas e políticas atuais documentadas | Não se aplica |

### Fase 1 — Fundações
| # | PR | Feito quando | Testar no preview |
|---|---|---|---|
| 1.1 ★ | Testes de fumo (Playwright + Vitest) sobre a app atual | `npm run test:smoke` passa contra o LVC-dev, telemóvel e desktop | Não se aplica; anexo o relatório ao PR |
| 1.2 ★ | Remover chat, DMs e classificações (HTML, JS, CSS) | Zero referências a `messages` e `competition_*`; testes verdes | Dashboard, calendário e presenças funcionam; consola limpa |
| 1.3 ★ | `package.json` alinhado com o lockfile, Vite como build, `vercel.json` a apontar para `dist/`, `import.meta.env.VITE_*` em vez de `env.js`/`build-env.js`, supabase-js do npm com versão fixa | `npm ci && npm run build` funciona em Linux; testes verdes contra `vite preview` | O build log mostra `vite build`; a app abre; a Network não pede `env.js` |
| 1.4 ★ | Conversão **mínima** para módulos ES: `main.js` passa a módulo e os handlers inline são expostos explicitamente em `window`. Código novo nasce em módulos próprios; o antigo é removido à medida que cada ecrã é substituído | Testes verdes; nenhum handler inline partido | Percorrer todos os ecrãs; consola limpa |
| 1.5 ★ | Helper `escapeHtml` (`src/ui/escape.js`) aplicado aos ecrãs antigos que continuam em uso | O nome de atleta `<img src=x onerror=alert(1)>` aparece como texto | Criar essa atleta no dev e ver que aparece como texto |

### Fase 2 — Esquema, RLS, épocas e contas
| # | PR | Feito quando | Testar no preview |
|---|---|---|---|
| 2.1 ★ | Migração: versionar as correções manuais de 2026-12-03 (`docs/esquema-atual.md`, secção 7); revogar os privilégios de `anon` em `public`; `escaloes`, `epocas`, `users` com os papéis novos, substituir o `handle_new_user`, funções auxiliares de RLS, privilégios por coluna em `users` | Testes RLS: um treinador não muda o próprio `role`; `anon` não lê nem escreve nenhuma tabela | Login com os 3 papéis |
| 2.2 ★ | Migração: `teams` por época com estados, `team_coaches` (treinador ou coordenador, máximo 2), triggers de ativação e aprovação, `teams_alertas`; apaga `user_teams`. Mais a adaptação do dashboard (equipas da época atual) | Testes RLS e de triggers passam; testes de fumo verdes | Treinador vê só as suas equipas; coordenador vê todas |
| 2.3 ★ | Migração: `athletes` + `athlete_teams` + `v_historico_atleta` + RLS | Testes RLS passam | Os ecrãs existentes continuam a mostrar as atletas da equipa |
| 2.4 ★ | Edge Function `admin-users` (código e testes no repo; o deploy é teu) | Testes Deno passam; o README da função explica o deploy | Depois do deploy no dev: o coordenador cria um treinador e esse treinador faz login |
| 2.5 ★ | Remover o registo público; gestão de utilizadores através da Edge Function | `auth.admin` não aparece no código; "Criar nova" desaparece | Criar e desativar um treinador |

### Fase 3 — Equipas e atletas por papel
| # | PR | Feito quando | Testar no preview |
|---|---|---|---|
| 3.1 ★ | Ecrã "Equipas" do coordenador: lista por época com estado, criar, editar e arquivar, escalão da lista fixa | CRUD coberto por testes | Criar equipa → fica "aprovada" mas não "ativa" |
| 3.2 ★ | Atribuir treinadores (coordenador), com aviso de equipa ativa com 1 só treinador | 3.º treinador rejeitado; a equipa ativa continua ativa quando um treinador sai, e o aviso aparece | Atribuir 2 → "ativa"; tirar 1 → continua ativa e aparece o aviso |
| 3.3 ★ | Proposta de equipa pelo treinador; aprovação pelo coordenador, escolhendo o 2.º treinador | A proposta entra como "pendente"; só o coordenador aprova | Propor com o treinador, aprovar com o coordenador |
| 3.4 ★ | Gestão de atletas e inscrições (treinador nas suas equipas, mesmo pendentes; coordenador em todas): formulário curto, contacto do EE, remover = saída | Testes de criar, editar e remover | A 390 px: adicionar uma atleta em menos de 30 s |
| 3.5 | Visão do coordenador: treinadores e atletas de todas as equipas, com filtros; histórico da atleta | Lista filtrável por época, equipa e escalão | Os filtros funcionam no telemóvel |
| 3.6 | Nova época (criada pelo coordenador no arranque da época, A8): copiar equipas para a época seguinte (com `equipa_anterior_id`) e passar atletas de escalão | As inscrições novas não alteram as antigas | Criar 2027/28 a partir de 2026/27 no dev |
| 3.7 | Fecho de época: `anonimizar_atletas_saidas` (só depois da validação da A5 com a direção) | Testes SQL: o contacto do EE é apagado e o nome anonimizado, as presenças mantêm-se | Correr no dev sobre dados de teste |
| 3.8 | **Pendente, antes da época 2027/28.** Inscrever uma atleta *existente* noutra equipa (A7), em vez de criar uma pessoa nova: no ecrã Atletas ("Inscrever atleta existente", com pesquisa por nome e ano) e na importação por CSV (nas possíveis duplicadas, a opção "Inscrever a existente nesta equipa"). Precisa de uma forma de inscrever sem criar a pessoa (hoje `criar_atleta_inscrita` cria sempre uma) e de decidir o que acontece ao contacto do EE | A mesma pessoa fica com 2 inscrições, sem duplicar `athletes`; as presenças e a % continuam por equipa | Inscrever a Atleta Dupla numa 3.ª equipa pelo ecrã e pelo CSV |

Fora da numeração: importação de atletas por CSV (coordenador e super_admin; PR `feat/importar-atletas`). As possíveis duplicadas ficam de fora ou são criadas como pessoa nova ("Importar mesmo assim") até à 3.8.

### Fase 4 — Calendário
| # | PR | Feito quando | Testar no preview |
|---|---|---|---|
| 4.1 ★ | Migração `training_series` + `events` novos + `gerar_eventos_serie` | Testes SQL e unitários de recorrência passam (incluindo a mudança para a hora de verão) | Não se aplica |
| 4.2 ★ | UI da série de treinos (dias, hora, período; por defeito, a época), com pré-visualização antes de gravar; pausas da época (só o coordenador); calendário em lista compacta, de há 7 dias em diante | Gera os eventos certos | "seg/qua 18:30" → eventos no calendário |
| 4.3 ★ | Exceções e cancelamentos | Um treino cancelado aparece riscado e sai das estatísticas | Cancelar um treino e mudar a hora de outro |
| 4.4 | Jogos (adversário, casa/fora, local) | CRUD de jogo | Criar um jogo no telemóvel |

### Fase 5 — Assiduidade
| # | PR | Feito quando | Testar no preview |
|---|---|---|---|
| 5.1 ★ | Migração `attendances` nova + `attendance_log` + triggers (`justifications` e as colunas antigas saem na 5.2) | Testes SQL: cada alteração gera uma linha no log com `alterado_por` | Não se aplica |
| 5.2 ★ | Migração de limpeza: apaga `justifications`, `attendances.status`, `justification_id`, `user_id`, `notas`, `marcado_em`, `confirmado_em` e `id`, e o trigger `attendances_sincronizar` (o main já não os usa desde a 5.1). Marcação rápida: botões grandes, "todas presentes", painel inferior com os 5 estados, categoria obrigatória na falta justificada, gravação imediata com indicador | Equipa de 12 marcada em menos de 1 min no teste em telemóvel | No telemóvel: marcar um treino inteiro com uma mão |
| 5.4 ★ | Grelha atletas × treinos: cor e letra por estado, legenda, % por atleta, primeira coluna fixa, scroll só dentro da grelha, contagem de "treinos por marcar" | Sem scroll horizontal da página a 360 px | Ver um mês de treinos no telemóvel |
| 5.3 | Indisponibilidade e convocatória de jogo | As indisponíveis não aparecem como convocáveis (UI e trigger) | Marcar uma indisponível → sai da convocatória |
| 5.5 | Dashboard do treinador: % por equipa e por mês, atletas abaixo de um limiar, treinos por marcar | Os números batem com a grelha (teste) | Comparar com a grelha |
| 5.6 | Dashboard do coordenador: equipa × mês, comparação entre equipas, treinos por marcar | Testes de fumo | Ver todas as equipas no telemóvel |
| 5.7 | Exportar para Excel (`write-excel-file`, carregado só quando se exporta) | Abre no Excel e no LibreOffice | Exportar e abrir |
| 5.8 | Exportar para PDF (`jspdf` + `jspdf-autotable`, carregados só quando se exporta) | PDF A4 legível, com equipa e período | Exportar e abrir |
| 5.9 | Histórico de alterações de uma presença | Quem e quando visível no detalhe | Alterar uma presença e ver o histórico |

**Marco "mínimo utilizável":** todas as ★ feitas e as migrações aplicadas em produção. Inclui lançamento com os treinadores e recolha de feedback antes das tarefas sem ★.

### Fase 6 — Opcional (decides tu)
| Proposta | Prós | Contras | Recomendação |
|---|---|---|---|
| **Modo offline** para marcar presenças | Pavilhões com pouca rede; marcação sem esperas | Conflitos entre os 2 treinadores, service worker e cache a manter; o registo de alterações tem de guardar a hora real da marcação | Medir primeiro se a rede é mesmo um problema; começar por uma fila local simples |
| **Alertas de faltas consecutivas** | Deteção precoce de abandono | Falsos positivos (lesões); exige definir o canal | Barato se for só um aviso no dashboard (5.5) |
| **Link sem login para o EE** indicar disponibilidade | Menos trabalho para o treinador | Superfície pública, tokens, abuso, dados de menores; precisa de Edge Function | Só depois da Fase 5, com tokens de uso único que expiram |

(As épocas desportivas saíram daqui: estão no modelo desde a Fase 2.)

### Fase futura (não planeada em detalhe)
Integração com resultados e classificações da federação ou associação regional. Depende de haver acesso oficial aos dados.

---

## 5. Quem faz o quê

**Depende de ti (Pedro)**
- **D1.** Vercel: variáveis do ambiente **Preview** a apontar para o **LVC-dev**; Production a apontar para produção. Se a proteção dos previews estiver ligada, preciso de um bypass token.
- **D2.** LVC-dev: utilizadores de teste (um por papel) e URL, anon key e credenciais para o `.env.test`. Opcionalmente, a connection string do dev para eu correr os testes SQL.
- **D3.** ~~Correr a consulta de leitura do esquema e colar-me o resultado (tarefa 0.4).~~ Feito em produção a 2026-12-03. O LVC-dev ainda não existe; quando for criado, as migrações deixam os dois ambientes iguais.
- **D4.** Aplicar as migrações: no dev ao longo de cada fase; em produção em lote no fim de cada fase, até ao lançamento.
- **D5.** Fazer o deploy da Edge Function `admin-users` e desligar o registo público no Auth.
- **D6.** Rever e fazer merge dos PRs; testar num telemóvel real.
- **D7.** Validar com a direção do clube a retenção e o consentimento (A5).
- Decidir a Fase 6.

**Faço eu**
- Código, migrações SQL, testes de RLS, testes de fumo e unitários, a Edge Function (código e testes) e os PRs com a descrição do que mudou e de como testei.
- Correr os testes localmente contra o LVC-dev, sem tocar em produção nem fazer deploy.
- Dizer em cada PR o que não consegui verificar.

---

## 6. Riscos e pontos em aberto

**Riscos**
- **R1. Esquema real desconhecido.** Resolvido para produção pela tarefa 0.4 (`docs/esquema-atual.md`). O LVC-dev ainda não existe: quando for criado, as migrações deixam os dois ambientes iguais. Produção tem alterações manuais por versionar (secção 7 do documento), que a 2.1 inclui.
- **R2. Escalada de privilégios.** Verificado na 0.4: hoje `users` não tem política de UPDATE, por isso ninguém altera o próprio `role`. O registo público, que dava papel `jogador` a qualquer pessoa, está desligado desde 2026-12-03. A 2.1 tem de manter isto quando abrir a edição do `nome` (privilégios por coluna), e substitui o `handle_new_user`.
- **R3. Esquema e código dessincronizados em produção.** Até ao lançamento é aceitável, porque a produção não está em uso e recebe as migrações em lote. Depois do lançamento: migração antes do merge e compatível com o código anterior.
- **R4. Dados de menores (RGPD).** Dados mínimos, sem texto livre, RLS por equipa, anonimização no fecho de época. Depende da validação da A5.
- **R5. Login por username com `@LVC.local`.** Não há recuperação de password por email. Mitigação: reposição pelo coordenador através da Edge Function.
- **R6. Fusos horários.** Datas guardadas como `date` + `time` locais (Europe/Lisbon); testes à mudança para a hora de verão.
- **R7. Previews contra o dev partilhado.** Mitigação: a equipa "E2E Teste" e um seed que se pode reaplicar.
- **R8. Épocas tornam as consultas mais complexas** (equipa por época, inscrições). Mitigação: vistas e um filtro de época atual por defeito na app.

**Decisões registadas**
- **A1.** 2 treinadores para ativar; no máximo 2 em simultâneo. Se um sair, a equipa continua ativa e o coordenador vê um aviso.
- **A2.** O coordenador escolhe o 2.º treinador na aprovação.
- **A3.** Atraso e saída antecipada contam como presença; eventos sem marcação ficam fora da %; os dashboards mostram os "treinos por marcar".
- **A4.** O coordenador pode editar o calendário de qualquer equipa.
- **A5.** *A validar com a direção:* o responsável pelo tratamento é o clube; o consentimento é recolhido na inscrição; o contacto do EE é apagado no fim da época seguinte à saída; o histórico de presenças é anonimizado.
- **A6.** Atletas de equipas pendentes podem ser registadas; calendário e presenças só com a equipa ativa.
- Um coordenador também pode ser treinador de uma equipa.
- **A7.** Uma atleta pode estar inscrita em 2 equipas na mesma época (por exemplo, a jogar no escalão acima). As presenças e a % contam por equipa.
- **A8.** A época nova é criada pelo coordenador, manualmente, no arranque da época, com a cópia da tarefa 3.6.
