# Testes

| Comando | O que corre | Precisa de |
|---|---|---|
| `npm run test:unit` | Vitest: funções puras (`tests/unit/`) | nada |
| `npm run test:deno` | Deno: Edge Functions (`supabase/functions/*/index_test.ts`), sem rede | `deno` no `PATH` |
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

O LVC-dev tem de ter as migrações e o seed aplicados (`supabase/migrations/`, `supabase/seed/e2e.sql`) e as contas `e2e_admin`, `e2e_coordenador` e `e2e_treinador`. As contas criadas no painel do Auth ficam inativas até se voltar a correr o seed, que lhes dá o papel. Desde a 4.1 o seed cria uma série de treinos seg/qua na "E2E Outra Equipa" (4 treinos, de dia do seed + 20 a + 33, um deles mudado para as 20:00 e, desde a 4.3, o último cancelado); nas últimas 3 semanas da época atual não cabe e o seed falha. Desde a 3.2 o seed cria também o perfil `e2e_treinador2` (treinador ativo, sem password nem equipa), que os testes dos treinadores usam como 3.ª conta elegível. Os testes usam os UUID fixos do seed. Se os dados ficarem num estado estranho, voltar a correr o seed repõe-nos.

## Como funcionam

- O Playwright faz `vite build` e serve o `dist/` com `vite preview` na porta 4173: os testes correm sempre contra o build de produção. O Vite lê `VITE_SUPABASE_URL`/`VITE_SUPABASE_KEY` do ambiente, que o `playwright.config.mjs` carrega do `.env.test`. Se já houver um servidor na 4173, fora de CI é reutilizado: parar o servidor antigo para testar um build novo.
- `build.spec.mjs` verifica que todos os handlers inline (`onclick`, `onsubmit`, ...) do `index.html` e dos templates do `main.js` existem como funções globais, e que a app não pede `env.js` nem o CDN.
- Para testar contra o servidor de desenvolvimento: `npm run dev` (com as variáveis no ambiente) e `BASE_URL=http://127.0.0.1:3000 npm run test:smoke`.
- Os testes que escrevem dados (ex.: `presencas.spec.mjs`) **não** têm a tag `@readonly`. Correm um de cada vez e deixam os dados como estavam, com uma exceção: o teste de criar, desativar e reativar em `gestao-utilizadores.spec.mjs` cria uma conta `e2e_tmp_<timestamp>` por execução e por projeto (a Edge Function não apaga contas). A conta fica desativada, e voltar a correr o seed apaga todas as `e2e_tmp_*`.
- Um teste sem credenciais para o papel de que precisa é saltado (skip), com a indicação da variável em falta.
- As datas do seed são relativas ao dia em que foi corrido (`current_date`). Os testes não podem contar com "hoje": comparam as datas do seed entre si (ex.: o treino e1 é antes da saída da Atleta Teste Saída, o e5 é depois) ou, quando a app usa a data de hoje, fixam o relógio do browser no dia do seed com `fixarDiaDoSeed(page)` (`helpers.mjs`; ex.: o período "Mês Atual" do relatório). Também não devem exigir que o LVC-dev só tenha os dados do seed (ex.: as equipas de uma conta verificam-se com "contém").
- Alguns testes de fumo verificam valores exatos do seed (ex.: cartões do relatório de assiduidade). Valores que a app mostra mal hoje estão marcados `DEFEITO CONHECIDO` no código do teste: o teste descreve o comportamento atual, e muda quando o defeito for corrigido.
- `linhaDoEvento` e `abrirEvento` (`helpers.mjs`) ligam "Mostrar anteriores" no calendário, que por omissão só mostra de há 7 dias em diante. `series-treinos.spec.mjs` cria equipas `E2E Tmp Séries *` e pausas `E2E Tmp Pausa *` e apaga-as no fim. `excecoes-treinos.spec.mjs` faz o mesmo com equipas `E2E Tmp Exceções *`, e precisa da migração e do seed da 4.3.
- **Duas passagens:** `npm run test:smoke` (`tests/smoke/correr.mjs`) corre primeiro os `@readonly`, 3 em paralelo, e depois os que escrevem, um de cada vez. Os argumentos a seguir a `--` vão para as duas (ex.: `npm run test:smoke -- propostas`). Não passar `--workers` acima de 1 nos que escrevem. `npx playwright test` direto corre tudo numa só passagem, um teste de cada vez.
- **Sessões guardadas:** o setup (`sessoes.setup.mjs`) entra uma vez por papel e guarda a sessão em `tests/.auth/`. `entrar(page, papel)` usa-a sem fazer login; chamada outra vez na mesma página, troca de utilizador. Os ficheiros têm tokens: estão no `.gitignore` e não se abrem nem se mostram. O papel `treinador2` só é guardado se houver `E2E_TREINADOR2_USER`/`E2E_TREINADOR2_PASSWORD` (o seed cria a conta sem password).
- **Login à mão:** os testes do login, do logout e das contas desativadas usam `entrarManual`. O Auth limita os logins (429, "Request rate limit reached"), por isso só esses o devem usar.
- **Logout:** o "Sair" da app termina todas as sessões do utilizador, incluindo a guardada. `entrarManual` troca o pedido para `scope=local` (só a sessão da página) e `entrar` não o deixa chegar ao servidor. Um teste que faça logout sem passar por estas funções parte os outros.
- Depois de uma falha: relatório em `playwright-report/leitura` ou `playwright-report/escrita` (`npx playwright show-report playwright-report/leitura`) e traces em `test-results/`.

## Testes de SQL (RLS e privilégios)

Ficheiros `supabase/tests/rls_<tema>.sql`. Correm-se no SQL Editor do LVC-dev depois de aplicar a migração respetiva: colar o ficheiro todo e carregar em Run (ou `psql "<connection string do dev>" -f supabase/tests/rls_<tema>.sql`).

- O resultado é uma tabela com uma linha por teste (`✅ passou` / `❌ falhou`, com o detalhe do erro) e uma linha final `RESUMO` (ex.: `12/12 passaram`).
- Não deixam nada na base de dados: cada teste corre num bloco que acaba com um erro propositado (SQLSTATE `LVC00`) e desfaz o que criou, incluindo as contas de teste em `auth.users` (usernames `rls_teste_*`).
- Os papéis são simulados como no PostgREST: `set local role authenticated`/`anon` e `request.jwt.claims` com o `sub` do utilizador.

| Ficheiro | Migração | O que testa |
|---|---|---|
| `rls_utilizadores.sql` | `20261204100000_papeis_epocas_escaloes` (desde a 2.2 o cenário usa `team_coaches`: correr depois da `20261205100000`) | `anon` sem privilégios (tabelas, funções, objetos futuros); `users` (papéis, privilégios por coluna, visibilidade); `handle_new_user` (incluindo a ordem do Auth, com o `app_metadata` gravado depois do INSERT); `epocas`; `escaloes`; dados migrados |
| `rls_equipas.sql` | `20261205100000_equipas_epoca` (desde a 2.3 o cenário usa `athlete_teams`: correr depois da `20261206100000`) | `user_teams` apagada; dados migrados; visibilidade de `teams`; proposta do treinador; aprovação só pelo coordenador; ativação com 2 treinadores; máximo de 2 treinadores; equipa ativa que perde um treinador e `teams_alertas`; transições de estado; escalão e nome por época; autoria; `events` e `attendances` por equipa; (3.1, teste 18) edição e arquivo pelo coordenador, treinador sem edição de equipas aprovadas ou ativas, contactos do EE escondidos ao treinador depois de arquivar; (3.2, teste 19) atribuir e retirar treinadores; (3.3, testes 20 a 23, precisam da `20261209100000_recusa_propostas`) recusa com motivo (só o coordenador, colunas protegidas, o proponente lê o motivo), arquivar sem motivo, desarquivar limpa a recusa, fluxo de proposta e aprovação |
| `rls_atletas.sql` | `20261206100000_atletas_inscricoes` | esquema novo de `athletes` e políticas antigas fora; `anon` sem acesso; colunas protegidas; dados migrados; visibilidade por papel (incluindo a atleta em 2 equipas); contactos do EE só com inscrição em vigor e equipa não arquivada; criar e inscrever (com `RETURNING`); não inscrever atletas de outras equipas; equipa pendente aceite e arquivada recusada; saída, número livre e número repetido; só o coordenador apaga; `CHECK` de datas e posições; edição; `v_historico_atleta` |
| `rls_atletas_gestao.sql` | `20261221100000_gestao_atletas` (teste 9: `20261221120000_posicao_universal`) | (3.4) `criar_atleta_inscrita`: privilégios e SECURITY INVOKER; treinador cria na equipa ativa e na pendente (A6), com e sem contacto do EE; tudo ou nada (equipa de outro treinador, arquivada, número repetido, posição inválida, nome vazio não deixam atleta solta); número de quem saiu fica livre; coordenador em qualquer equipa; conta inativa recusada; editar, remover e anular a saída; apagar só sem presenças (23001, também como `postgres`); contactos do EE depois da saída; (teste 9) posição universal aceite e ordenada depois do líbero, um só CHECK nas posições |
| `rls_series_treinos.sql` | `20261223100000_series_treinos` | (4.1) `gerar_eventos_serie` SECURITY DEFINER com `search_path = public, pg_temp` e sem EXECUTE para PUBLIC e `anon` (também na prática); feriados nacionais pré-preenchidos e Páscoa; série criada pelo treinador (datas da época, dias normalizados, sem feriados, autoria); hora de verão (domingos de 31/03/2041 e 27/10/2040, com o fuso Europe/Lisbon); pausas (saltar ou não, refazer ao criar e apagar, só o coordenador escreve); permissões por equipa e estado; validações; editar a série sem mexer em passados, exceções, cancelados e eventos com presenças; treino mudado de dia não volta a ser gerado e gerar outra vez não duplica; encurtar a série; apagar a série; colunas protegidas e CHECK de `events`; compatibilidade com as colunas antigas que o main lê. Usa uma época de teste 2040/41, para não depender do dia em que corre |
| `rls_excecoes_cancelamentos.sql` | `20261224100000_excecoes_cancelamentos` | (4.3) cancelar com motivo obrigatório e anular, por papel (treinador da equipa, de outra, equipa arquivada, coordenador, `anon`); mudar a data, a hora e o local só de um treino; editar a série ou criar uma pausa não mexe nos cancelados nem nos alterados; anular depois de a série mudar deixa o treino como exceção; data dentro da época; presenças de um cancelado guardadas e sem alterações até anular; apagar a série. Usa a época de teste 2040/41 |
| `privilegios_service_role.sql` | `20261207100000_privilegios_service_role` | `service_role` com privilégios de dados em todas as tabelas, vistas e sequências de `public` e `EXECUTE` nas funções; privilégios por omissão para objetos futuros (tabela, sequência e função criadas no teste); acesso como a Edge Function `admin-users` (`users`, `team_coaches`, vistas); `anon` continua sem nada |

A reversão de cada migração está em `supabase/reversoes/` e as previsões (só leitura, para correr antes de aplicar) em `supabase/diagnostico/`: `previsao_papeis_2_1.sql` (papéis) e `previsao_equipas_2_2.sql` (equipas e ligações de treinador) e `previsao_atletas_2_3.sql` (inscrição de cada atleta e posições que não convertem). A reversão da posição universal (`20261221120000_posicao_universal.down.sql`) pára se alguma inscrição já a tiver, e corre antes da reversão da 3.4. A reversão da 4.3 (`20261224100000_excecoes_cancelamentos.down.sql`) corre antes da reversão da 4.1 e não mexe em dados: os treinos cancelados ficam cancelados. A reversão da 4.1 (`20261223100000_series_treinos.down.sql`) apaga as séries e as pausas, mas deixa os eventos já gerados como eventos normais (o cabeçalho tem o `delete` para os tirar antes, se for preciso). A reversão da 3.4 (`20261221100000_gestao_atletas.down.sql`) tira a função e o trigger, e com isso apagar uma atleta volta a apagar as presenças dela. A `20261207100000_privilegios_service_role` não tem reversão (revogar voltava a partir a Edge Function no dev). As reversões correm pela ordem inversa: a da 2.3 antes da da 2.2, e esta antes da da 2.1.

## Testes das Edge Functions (Deno)

`npm run test:deno` (ou `deno test --no-lock supabase/functions/`). Na VM claude-dev, o Deno está em `~/.deno/bin`. Os testes trocam o Auth e a BD por falsos: não precisam de rede nem de credenciais. O deploy é feito à mão no painel; ver o `README.md` de cada função (ex.: `supabase/functions/admin-users/README.md`).

## Testes unitários

Os testes importam diretamente os módulos de `src/`. Os testes em `periodos.test.mjs` (sobre `src/relatorio/periodos.js`) descrevem o comportamento **atual**, incluindo defeitos conhecidos (marcados `DEFEITO CONHECIDO`). Quando esse código for substituído, os testes passam a importar os módulos novos.
