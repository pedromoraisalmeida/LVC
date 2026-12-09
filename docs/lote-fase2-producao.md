# Lote da Fase 2 em produção

Guião para levar a produção tudo o que a Fase 2 mudou na base de dados, limpar os dados de teste e pôr a Edge Function `admin-users` a funcionar. Segue o `PLAN.md`: até ao lançamento, as migrações chegam a produção em lote no fim de cada fase (D4), e o deploy da função é teu (D5).

**Nada disto foi executado.** É para correres tu, no painel do Supabase de **produção**, pela ordem abaixo. Conta com cerca de uma hora.

Os SQL estão em ficheiros, para se poderem copiar inteiros:

| Ficheiro | Para quê | Altera dados? |
|---|---|---|
| `supabase/lote_fase2/diagnostico_antes.sql` | Diagnóstico antes das migrações (esquema antigo) | Não |
| `supabase/lote_fase2/verificacao.sql` | Estado da base em qualquer ponto do lote | Não |
| `supabase/lote_fase2/limpeza.sql` | Limpeza dos dados de teste (ensaio por omissão) | Sim, com `c_ensaio := false` |
| `supabase/diagnostico/previsao_*.sql` | Previsões de cada migração (já existiam) | Não |
| `supabase/migrations/*.sql` | As migrações | Sim |

Os três ficheiros de `supabase/lote_fase2/` usam a conta `pedroalmeida`. Se o teu username for outro, muda-o no topo de cada um (`params` ou `c_manter`).

## Resumo

| Passo | O quê | Onde |
|---|---|---|
| 0 | Preparação | Vercel, painel do Supabase |
| 1 | Diagnósticos | SQL Editor de produção |
| 2 | 5 migrações, com as previsões pelo meio | SQL Editor de produção |
| 3 | Verificação e testes SQL, antes da limpeza | SQL Editor, lvc-cyan |
| 4 | Limpeza: ensaio no dev, ensaio em produção, limpeza a sério | SQL Editor |
| 5 | Deploy da `admin-users` | Painel do Supabase |
| 6 | Verificações finais | lvc-cyan e SQL Editor |
| Anexo A | Repor a password ou o perfil da tua conta, se for preciso | SQL Editor |
| Anexo B | Reverter | SQL Editor |

## Regras para todo o lote

- **Confirma o projeto.** Antes de cada *Run*, vê no topo do painel se estás no projeto de produção e não no LVC-dev (e vice-versa no passo 4.1).
- **Um ficheiro de cada vez.** Abre um separador novo no SQL Editor, cola o ficheiro **todo**, carrega em *Run*, guarda o resultado (copiar ou captura de ecrã) e só depois passas ao seguinte.
- **Usa os ficheiros do `main`**, depois do merge deste PR.
- **Uma migração que falha não deixa nada aplicado.** Cada uma corre numa transação (`begin` … `commit`). Se, depois de um erro, o editor responder `current transaction is aborted`, corre `rollback;` sozinho ou abre um separador novo.
- **Não corras nenhuma migração duas vezes.** A única exceção é a dos motivos, que é idempotente. Na dúvida, corre `verificacao.sql`: as linhas 1 a 5 dizem o que já está aplicado.
- O SQL Editor pode pedir confirmação para operações destrutivas. Confirma só nos passos que o dizem: as migrações 2.1 a 2.3 e a limpeza a sério.

---

## 0. Preparação

1. **Código.** Faz o merge deste PR e usa os ficheiros do `main` (`git pull`).
2. **Vercel.** Em *Deployments*, o deploy de *Production* da lvc-cyan tem de ser o último commit do `main`, e as variáveis do ambiente *Production* têm de apontar para o Supabase de produção (D1). O `main` já tem o código das tarefas 2.2 a 2.5, que só funciona com o esquema novo. Por isso, até ao fim do passo 2, é normal que a lvc-cyan mostre erros (R3 do `PLAN.md`).
   - *Se o deploy de Production for de um commit antigo:* não faz mal para os passos 1 a 4. Faz o *Redeploy* do último commit do `main` antes do passo 5.
3. **Registo público desligado.** Em *Authentication → Sign In / Providers*, *Allow new users to sign up* tem de estar **desligado**. Desde 2026-12-03 está desligado em produção.
   - *Se estiver ligado:* desliga-o já. Com o registo ligado, qualquer pessoa com a chave pública pode criar contas (desde a 2.1 ficam inativas, mas continuam a ser criadas).
4. **Cópia de segurança.** Em *Database → Backups*, vê se há um backup de hoje. No plano gratuito não há backups automáticos: os dados são de teste e cada migração guarda uma cópia do que altera (esquemas `migracao_2_1`, `migracao_2_2` e `migracao_2_3`), por isso podes avançar sem backup. Se quiseres um, faz `pg_dump` a partir do teu computador (nunca da VM).

---

## 1. Diagnósticos (só leitura)

### 1.1 `supabase/lote_fase2/verificacao.sql`

É o ponto de partida. Esperado:

| Linha | Esperado agora |
|---|---|
| 1 (motivos) | `6/6` (os motivos foram inseridos em produção a 2026-12-03) |
| 2, 3, 4 (2.1, 2.2, 2.3) | `não aplicada` |
| 5 (privilégios do service_role) | `sim` (o projeto de produção já dava tudo ao `service_role`) |
| 6 (cópias `migracao_2_*`) | `nenhuma` |
| 8 (a tua conta no Auth) | `existe, confirmada, sem ban` |

**Se falhar:**
- *Alguma das linhas 2 a 4 diz `aplicada`:* parte do lote já foi feita. Não voltes a correr essas migrações. Segue o passo 2 a partir da primeira que diz `não aplicada`, e no 1.2 ignora a linha 1.
- *A linha 8 não diz `existe, confirmada, sem ban`:* resolve com o Anexo A antes de continuar.

### 1.2 `supabase/lote_fase2/diagnostico_antes.sql`

Prevê, sobre os dados atuais, o que faria abortar as migrações. Também mostra o que a limpeza vai apanhar. Tudo o que é `bloqueia` tem de ter `ok = true` antes do passo 2.

Se der o erro `column ... does not exist` ou `relation ... does not exist`, parte da Fase 2 já está aplicada: volta ao 1.1.

| Linha | Se `ok = false` |
|---|---|
| 1. Fase 2 ainda não aplicada | Já há objetos da Fase 2. Para e vê o 1.1. |
| 2. Conta no Auth | Se for `0 conta(s)`, cria-a em *Authentication → Users → Add user* (`pedroalmeida@lvc.local`, password, *Auto Confirm User*). O trigger antigo cria o perfil como `jogador`; a seguir corrige-o como na linha 4. Se for mais de 1, há contas com o mesmo email em maiúsculas e minúsculas diferentes: apaga a que não usas. |
| 3. Email confirmado e sem ban | Anexo A.1. |
| 4. Perfil super_admin | Anexo A.2 (versão "antes da 2.1"). Sem isto, a 2.1 converte a tua conta em `treinador` ou deixa-a inativa, e a limpeza recusa-se a correr. |
| 5. Usernames repetidos | São dados de teste. Apaga o perfil a mais (o SQL está a seguir a esta tabela) e a conta correspondente em *Authentication → Users*. |
| 6. Escalões sem correspondência | `update public.teams set escalao = 'Juvenis' where name = '<equipa>';` (qualquer nome da lista: GiraVolei, Minis A, Minis, Infantis, Iniciados, Juvenis, Juniores, Seniores M, Seniores F). |
| 7. Nomes de equipa repetidos | `update public.teams set name = name || ' (2)' where id = '<id>';` (os ids saem de `select id, name, escalao, ativo from public.teams where name = '<nome>';`). |
| 8. Mais de 2 treinadores | Deixa 2 por equipa: `delete from public.user_teams where team_id = '<equipa>' and user_id = '<treinador>';`. |
| 9. Políticas em falta | Alguém mudou políticas à mão desde o levantamento de 2026-12-03. Se a política foi **renomeada**, volta a dar-lhe o nome antigo: `alter policy "<nome atual>" on public.<tabela> rename to "<nome esperado>";`. Se foi **apagada**, cria uma com o nome em falta, que a migração apaga logo a seguir: `create policy "<nome>" on public.<tabela> for select to authenticated using (false);`. A exceção é a `Justifications - Public read`, que fica em uso: cria-a com `using (true)`. Se não perceberes o que mudou, para e manda-me o resultado de `select tablename, policyname, cmd, roles from pg_policies where schemaname = 'public' order by 1, 2;`. |
| 10. Colunas em falta | O esquema não é o documentado em `docs/esquema-atual.md`. Para e manda-me o resultado. |

SQL para a linha 5 (trocar `<email>` pelo email do perfil a apagar; as linhas de `user_teams` vão em cascata):

```sql
delete from public.attendances where user_id  = (select id from public.users where email = '<email>');
delete from public.messages    where autor_id = (select id from public.users where email = '<email>');
delete from public.users       where email = '<email>';
```

Linhas `info` (não impedem nada):

- **11. Motivos de justificação.** A migração dos motivos já foi aplicada em produção: o insert foi corrido a 2026-12-03 e a contagem deu 6. Esperado: `6/6`. Mesmo assim, corre-a no passo 2, para o lote ficar completo; é idempotente e lá não deve ter efeito. *Se der menos de `6/6`:* alguém apagou ou renomeou motivos depois de 3/12. A migração repõe os que faltam, mas diz-me o que mudou.
- **12. Perfis sem conta no Auth.** Com mais de 0, a 2.1 deixa a FK `users_id_fkey` como `NOT VALID` e avisa com um NOTICE. A limpeza apaga esses perfis e valida a FK.
- **13. Tabelas fora do esquema conhecido.** A limpeza não lhes toca. Se houver alguma, diz-me o que é antes do passo 4.
- **14. FK de outras tabelas.** Uma FK de uma tabela que não está na lista para `auth.users` ou para uma das tabelas a limpar pode fazer a limpeza falhar (sem apagar nada). Se aparecer alguma, trata dela antes do passo 4.
- **15. pgcrypto.** Só interessa para o Anexo A.1. Com `não`: `create extension if not exists pgcrypto with schema extensions;`.
- **16. Privilégios do service_role.** Em produção deve dar `sim`. Com `não`, a migração do passo 2.5 passa a ser indispensável para a `admin-users`.
- **17. Linhas a limpar.** Guarda estes números para comparar com o ensaio da limpeza (passo 4.2).

---

## 2. Migrações

Esta é a **lista exata e ordenada** das migrações a aplicar em produção. É a ordem dos nomes dos ficheiros, e cada uma depende da anterior.

| # | Ficheiro | Tarefa |
|---|---|---|
| 1 | `20261203180000_motivos_justificacao.sql` | Motivos de justificação (#13). Já aplicada em produção a 2026-12-03: não deve ter efeito |
| 2 | `20261204100000_papeis_epocas_escaloes.sql` | 2.1 |
| 3 | `20261205100000_equipas_epoca.sql` | 2.2 |
| 4 | `20261206100000_atletas_inscricoes.sql` | 2.3 |
| 5 | `20261207100000_privilegios_service_role.sql` | Privilégios do `service_role` (#21) |

**A baseline (`20261203141440_baseline.sql`) não se aplica:** reproduz o estado em que produção já está e só serve para criar o LVC-dev. As tarefas 2.4 e 2.5 não têm migrações: a 2.4 é a Edge Function (passo 5) e a 2.5 é só frontend.

Corre cada migração num separador novo, depois da previsão indicada. Depois de cada uma, corre `verificacao.sql` e confirma a linha da migração.

### 2.1 Motivos de justificação

Os motivos já foram inseridos em produção a 2026-12-03 (contagem 6). A migração corre-se na mesma, para o lote seguir a lista completa, mas **não deve ter efeito**: só insere os motivos que não existem (sem distinguir maiúsculas nem espaços nas pontas).

- **Correr:** `supabase/migrations/20261203180000_motivos_justificacao.sql`.
- **Esperado:** sucesso, sem inserir nada (`INSERT 0 0`, se o editor mostrar a contagem). Em `verificacao.sql`, a linha 1 dá `6/6` e a linha 31 (`justifications`) dá o mesmo número que antes.
- **Se a contagem de `justifications` aumentar:** faltava algum motivo, ou tinha outra grafia (ver a linha 11 do 1.2). Os motivos inseridos são os da lista e não fazem mal, mas diz-me qual era a diferença.
- **Se falhar:** não alterou nada. Pode correr-se outra vez. O único erro plausível é de permissões: confirma que estás no SQL Editor (papel `postgres`) e manda-me a mensagem.

### 2.2 Papéis, épocas e escalões (2.1)

1. **Previsão:** `supabase/diagnostico/previsao_papeis_2_1.sql`. Confirma:
   - a tua linha: `role_novo = super_admin` e `ativo_novo = true`;
   - `username_repetido = false` em todas as linhas;
   - as contas com `ativo_novo = false` (jogadores e contas sem equipa) ficam inativas. É o esperado, e a limpeza apaga-as.
2. **Correr:** `supabase/migrations/20261204100000_papeis_epocas_escaloes.sql`.
3. **Esperado:** sucesso, eventualmente com o NOTICE `users tem linhas sem conta no Auth: users_id_fkey fica NOT VALID.` (normal se a linha 12 do diagnóstico for maior do que 0). Em `verificacao.sql`: a linha 2 dá `aplicada`, a 7 dá `2026/27`, a 9 dá `super_admin, ativa` e a 13 dá `nenhuma`.
4. **Se falhar** (nada fica aplicado):
   - `Usernames repetidos em users: ...` → linha 5 do 1.2.
   - `policy "..." for table "..." does not exist` → linha 9 do 1.2.
   - `schema "migracao_2_1" already exists` → a migração já estava aplicada. Não a voltes a correr; confirma com `verificacao.sql`.
   - Outro erro → para e manda-me a mensagem completa.
   - **Se a migração passar mas a linha 9 não der `super_admin, ativa`:** corrige já com o Anexo A.2 (versão "depois da 2.1").

### 2.3 Equipas por época (2.2)

1. **Previsão:** `supabase/diagnostico/previsao_equipas_2_2.sql`. Não pode haver nenhuma linha com `ABORTA`. As ligações "NÃO passa" (coordenadores, jogadores) são normais.
2. **Correr:** `supabase/migrations/20261205100000_equipas_epoca.sql`.
3. **Esperado:** sucesso, talvez com o NOTICE `... ligações de user_teams não passaram para team_coaches ...` (normal). Em `verificacao.sql`, a linha 3 dá `aplicada`.
4. **Se falhar** (nada fica aplicado; `teams` e `user_teams` continuam no esquema antigo, por isso as correções são as do 1.2):
   - `Escalões de teams sem correspondência` → linha 6 do 1.2.
   - `Nomes de equipa repetidos` → linha 7.
   - `Equipas com mais de 2 treinadores` → linha 8.
   - `Não há época atual` → a 2.1 não está aplicada, ou alguém apagou a época. Corre `verificacao.sql` (linhas 2 e 7).
   - `policy ... does not exist` → linha 9.
   - `schema "migracao_2_2" already exists` → já estava aplicada.

### 2.4 Atletas e inscrições (2.3)

1. **Previsão:** `supabase/diagnostico/previsao_atletas_2_3.sql`. Nenhuma situação impede a migração. As notas `SEM POSIÇÃO`, `PARCIAL` e `homónimo` não importam aqui, porque estes dados vão ser apagados no passo 4.
2. **Correr:** `supabase/migrations/20261206100000_atletas_inscricoes.sql`.
3. **Esperado:** sucesso, talvez com NOTICEs sobre posições sem correspondência ou nomes repetidos (normal). Em `verificacao.sql`, a linha 4 dá `aplicada`.
4. **Se falhar** (nada fica aplicado):
   - `policy "Ler athletes"`/`"Gerenciar athletes" ... does not exist` → linha 9 do 1.2.
   - `schema "migracao_2_3" already exists` → já estava aplicada.
   - Outro erro → para e manda-me a mensagem.

### 2.5 Privilégios do service_role

- **Correr:** `supabase/migrations/20261207100000_privilegios_service_role.sql`.
- **Esperado:** sucesso. Em produção não deve mudar nada, porque o projeto antigo já dava estes privilégios. Em `verificacao.sql`, a linha 5 dá `sim`.
- **Se falhar:** não alterou nada, e pode correr-se outra vez (é idempotente). Não avances para o passo 5 sem ela: sem estes privilégios, a `admin-users` falha com `permission denied`. Manda-me a mensagem.

---

## 3. Verificação depois das migrações (antes da limpeza)

1. **`verificacao.sql`.** As linhas 1 a 9 e a 13 têm de ter `ok_no_fim = true`. Nas linhas 10 a 12 e nas contagens, `false` é normal enquanto não fizeres a limpeza.
2. **Testes SQL** (recomendado). Corre em produção, um de cada vez e por esta ordem: `supabase/tests/rls_utilizadores.sql`, `rls_equipas.sql`, `rls_atletas.sql` e `privilegios_service_role.sql`. Cada um acaba com uma linha `RESUMO` (`n/n passaram`).
   - Não deixam nada na base de dados: cada teste desfaz o que criou, incluindo as contas `rls_teste_*`.
   - Também comparam os dados migrados com as cópias `migracao_2_*`, por isso têm de correr **antes** da limpeza.
   - **Se algum der ❌:** não avances para a limpeza. Guarda a linha (o detalhe tem o erro) e manda-ma. Enquanto não houver limpeza, ainda é possível reverter (Anexo B).
3. **Teste rápido na lvc-cyan.** Entra como `pedroalmeida`. O dashboard deve mostrar as equipas de teste da época 2026/27, sem erros.
   - *Se o login falhar:* Anexo A.
   - *Se entrares mas a app der erros:* confirma o deploy de Production (passo 0.2) e a consola do browser (F12); manda-me o erro.

---

## 4. Limpeza dos dados de teste

`supabase/lote_fase2/limpeza.sql` apaga **todas** as linhas de `attendances`, `events`, `messages`, `competition_standings`, `competition_series`, `athlete_contacts`, `athlete_teams`, `athletes`, `team_coaches` e `teams`. Também apaga todas as contas do Auth exceto a tua (a linha de `public.users` vai em cascata) e os perfis sem conta no Auth, e valida a FK `users_id_fkey`.

**Mantém** os motivos de justificação (`justifications`), os escalões (`escaloes`), as épocas (`epocas`) e a tua conta.

Antes de apagar, o script verifica três coisas e aborta, sem apagar nada, se alguma falhar: as migrações estão todas aplicadas, a conta a manter existe e essa conta é `super_admin` ativa. Corre tudo num só comando, por isso, se algo falhar a meio, nada fica apagado.

### 4.1 Ensaio no LVC-dev (opcional)

No **LVC-dev**, com `c_manter := 'e2e_admin'` e **`c_ensaio := true`**, o script deve acabar com o erro `ENSAIO (nada foi apagado). Seria apagado: ...`.

Serve para confirmar que o script corre no Supabase real (o `delete` em `auth.users` e a validação da FK) antes de o correres em produção. **Não ponhas `c_ensaio := false` no dev.**

### 4.2 Ensaio em produção

- **Correr** em produção, com `c_manter := 'pedroalmeida'` e `c_ensaio := true` (é o que está no ficheiro).
- **Esperado:** o erro `ENSAIO (nada foi apagado). Seria apagado: attendances N, events N, ..., contas Auth N, perfis sem conta N[, users_id_fkey validada]`.
- **Compara com a linha 17 do 1.2.** As contas do Auth são o total menos 1. Atletas, eventos e presenças devem bater certo. As equipas também, a não ser que tenhas mudado alguma no 1.2.

### 4.3 Limpeza a sério

- **Correr:** no mesmo ficheiro, muda **só** `c_ensaio := false` e corre. Confirma o aviso de operação destrutiva.
- **Esperado:** uma linha `Apagado: ...` com os mesmos números do ensaio.

**Se falhar** (não apaga nada):
- `As migrações da Fase 2 não estão todas aplicadas` → passo 2.
- `Encontrei 0 contas pedroalmeida no Auth` → erro no `c_manter`, ou a conta não existe (linha 8 de `verificacao.sql`).
- `A conta ... não é super_admin ativa` → Anexo A.2, e volta a correr.
- `violates foreign key constraint ... on table "<x>"` → uma tabela fora da lista aponta para os dados a apagar (linhas 13 e 14 do 1.2). Apaga primeiro as linhas dessa tabela, ou diz-me o que é.
- `permission denied for table users` (do esquema `auth`) → o projeto não deixa apagar contas por SQL. Apaga-as no painel (*Authentication → Users*: seleciona todas menos a tua → *Delete*) e volta a correr o script. Desta vez apaga 0 contas e trata do resto.

### 4.4 Depois da limpeza

Corre `verificacao.sql`: todas as linhas devem ter `ok_no_fim = true`. Se a linha 31 (`justifications`) der mais de 6, havia motivos criados à mão. Ficam: o script não lhes toca.

Notas:
- Os esquemas `migracao_2_1`, `migracao_2_2` e `migracao_2_3` continuam lá, com cópias dos dados de teste de antes das migrações (incluindo nomes de atletas). A API não os expõe. Saem na migração de limpeza que vem a seguir ao lote (passo 7). Não os apagues à mão.
- **A partir daqui, as reversões deixam de fazer sentido** (Anexo B).

---

## 5. Deploy da `admin-users` em produção

São os mesmos passos do `supabase/functions/admin-users/README.md` ("Deploy no LVC-dev"), mas no projeto de produção:

1. Confirma que estás no projeto de **produção** e que o registo público está desligado (passo 0.3).
2. *Edge Functions → Deploy a new function → Via Editor*. Nome: **`admin-users`** (exatamente; é o nome que aparece no URL).
3. Apaga o exemplo, cola o conteúdo de `supabase/functions/admin-users/index.ts` do `main` (só este ficheiro) e carrega em *Deploy function*.
4. Nas definições da função, confirma que *Enforce JWT verification* (Verify JWT) está **ligado**. Não há secrets a criar: a chave de serviço já existe no ambiente da função.
5. Testa pela app, no passo 6.

**Se falhar** (os erros aparecem no ecrã de Gestão da lvc-cyan; o detalhe está em *Edge Functions → admin-users → Logs*):
- *O deploy falha:* tenta outra vez. Se persistir, manda-me a mensagem do painel. O import `npm:@supabase/supabase-js@2.112.3` precisa de rede no build.
- *O browser mostra um erro de CORS ou "Failed to send a request":* a função não tem o nome `admin-users` ou não arrancou. Vê os Logs (há um erro de arranque?).
- *`401`:* sessão expirada. Sai e volta a entrar. Se persistir com o Verify JWT ligado, manda-me o log.
- *`403` "origem":* estás a abrir a app noutro domínio que não `https://lvc-cyan.vercel.app`. O CORS só aceita esse domínio (e os previews); mudar isso é uma alteração ao código.
- *`403` sem permissão:* o teu perfil não é `super_admin`/`coordenador` ativo (linha 9 de `verificacao.sql`; Anexo A.2).
- *`500` com `permission denied for table users`:* faltam os privilégios do `service_role`. Volta ao passo 2.5.
- *Outro `500`:* nos Logs, a linha JSON do pedido tem `passo` e `erro`. Manda-ma (não tem passwords).
- *Para desfazer:* apagar a função no painel. Só a Gestão de utilizadores deixa de funcionar.

---

## 6. Verificações finais na lvc-cyan

Faz isto no telemóvel, em `https://lvc-cyan.vercel.app`, e repete os pontos 2 e 3 no computador com a consola aberta (F12).

1. **Login.** O ecrã de entrada não tem "Criar nova".
   - *Se tiver:* o deploy de Production não é o `main` atual (passo 0.2).
2. **Dashboard.** Entra como `pedroalmeida`. Deve aparecer "Nenhuma equipa na época 2026/27", sem erros na consola.
   - *"Não há época atual definida":* falta a época (linha 7 de `verificacao.sql`).
   - *Login recusado:* Anexo A.
   - *Erros na consola:* manda-mos.
3. **Gestão.** O botão Gestão aparece. A lista tem só a tua conta, sem botões de ação (ninguém atua sobre a própria conta).
4. **Criar.** *Novo Utilizador*: username `teste_lote`, papel treinador. A password aparece uma única vez: anota-a.
5. **Entrar com a conta nova.** Numa janela privada, entra como `teste_lote`. O dashboard aparece vazio e sem o botão Gestão.
6. **Ações.** De volta como `pedroalmeida`, sobre `teste_lote`:
   - *Repor password:* a password nova funciona;
   - *Desativar:* o login de `teste_lote` falha;
   - *Reativar:* o login volta a funcionar;
   - *Passar a coordenador:* a lista mostra o papel novo.
7. **Logs.** Em *Edge Functions → admin-users → Logs* há uma linha por pedido, sem passwords.
8. **Arrumar.** Apaga `teste_lote` em *Authentication → Users* (o perfil vai em cascata). Volta a correr `verificacao.sql`: todas as linhas devem ter `ok_no_fim = true`.
9. **Sem acesso anónimo** (opcional, de qualquer terminal; usa a chave pública, a mesma que vai no browser):

   ```bash
   curl -s "https://<ref-de-producao>.supabase.co/rest/v1/athletes?select=id" -H "apikey: <chave pública>"
   ```

   Esperado: um erro `42501` (`permission denied`).
   - *Se devolver `[]` ou dados:* o `anon` ainda tem privilégios. Vê a linha 13 de `verificacao.sql` e diz-me.

Até haver o ecrã de Equipas (tarefa 3.1), não há forma de criar equipas na app. Em produção, a app fica vazia até lá. Está de acordo com o plano: produção ainda não está em uso.

---

## 7. Depois do lote

- Diz-me quando estiver feito. Num PR à parte, atualizo o `PLAN.md` (D4 e D5 feitos para a Fase 2) e preparo a migração de limpeza, que apaga `migracao_2_1`, `migracao_2_2`, `migracao_2_3`, `messages`, `competition_series` e `competition_standings` no dev e em produção.
- Se um dia se passar a usar a CLI do Supabase em produção, as 6 versões têm de ser marcadas como aplicadas: `supabase migration repair --status applied <versão>`, para a baseline e para cada uma das 5 migrações deste lote.

---

## Anexo A. Repor o acesso à tua conta

| Sintoma | Causa provável | Solução |
|---|---|---|
| "Invalid login credentials" | Password | A.1 |
| "Email not confirmed" ou conta banida | Estado da conta no Auth | A.1 (também confirma o email e tira o ban) |
| Entras, mas não vês a Gestão ou a app diz que a conta está inativa | Perfil em `public.users` | A.2 |

### A.1 Password (SQL Editor de produção)

Troca `<password nova>` por uma password forte, com pelo menos 8 caracteres (o mínimo da `admin-users`). Por SQL, nenhuma regra de password é verificada. O SQL Editor guarda o histórico das consultas: apaga o snippet depois de correr e não cole a password em mais lado nenhum.

```sql
update auth.users
set encrypted_password = extensions.crypt('<password nova>', extensions.gen_salt('bf', 10)),
    email_confirmed_at = coalesce(email_confirmed_at, now()),
    banned_until       = null,
    updated_at         = now()
where lower(email) = 'pedroalmeida@lvc.local'
returning id, email, email_confirmed_at is not null as confirmada, banned_until;
```

- **Esperado:** 1 linha devolvida. Entras com a password nova.
- **Se falhar:**
  - *0 linhas:* o email é outro. Procura-o com `select id, email, created_at from auth.users order by created_at;`.
  - *`function extensions.crypt does not exist`:* `create extension if not exists pgcrypto with schema extensions;` e repete.
  - *O login continua a falhar com a password nova:* confirma que estás no projeto de produção e que a lvc-cyan aponta para ele (passo 0.2). Se sim, manda-me o erro que a app mostra.

Não há outra forma de repor a password: a recuperação por email não funciona com emails `@lvc.local`, e a `admin-users` não atua sobre `super_admin` nem sobre a própria conta.

### A.2 Perfil (`super_admin` ativo)

**Antes da 2.1** (esquema antigo, sem `username` nem `ativo`):

```sql
-- Perfil existe, papel errado:
update public.users set role = 'super_admin' where lower(email) = 'pedroalmeida@lvc.local';

-- Perfil não existe:
insert into public.users (id, email, role, nome)
select id, lower(email), 'super_admin', split_part(lower(email), '@', 1)
from auth.users where lower(email) = 'pedroalmeida@lvc.local';
```

**Depois da 2.1:**

```sql
-- Perfil existe, papel errado ou inativo:
update public.users
set role = 'super_admin', ativo = true
where id = (select id from auth.users where lower(email) = 'pedroalmeida@lvc.local')
returning username, role, ativo;

-- Perfil não existe:
insert into public.users (id, email, username, nome, role, ativo)
select id, lower(email), split_part(lower(email), '@', 1), split_part(lower(email), '@', 1), 'super_admin', true
from auth.users where lower(email) = 'pedroalmeida@lvc.local'
returning username, role, ativo;
```

Esperado: 1 linha afetada ou devolvida. Se der 0, a conta não existe no Auth: cria-a como na linha 2 do 1.2 e repete. Depois, sai da app e volta a entrar.

---

## Anexo B. Reverter

- **Uma migração falhou:** não há nada a reverter, porque não ficou aplicada.
- **As migrações passaram, mas algo está mal, e ainda não fizeste a limpeza:** corre as reversões pela ordem inversa: `supabase/reversoes/20261206100000_atletas_inscricoes.down.sql`, depois `20261205100000_equipas_epoca.down.sql` e depois `20261204100000_papeis_epocas_escaloes.down.sql`. Usam as cópias `migracao_2_*` para repor os dados. A dos motivos e a dos privilégios não têm reversão, nem precisam. Depois de reverter, a lvc-cyan (código do `main`) fica com erros até se voltar a aplicar o lote. É aceitável, porque produção não está em uso.
- **Depois da limpeza:** não revertas. As cópias `migracao_2_*` referem dados que já não existem. Corrige para a frente: diz-me o que falhou.

---

## Como isto foi testado

Nada foi corrido em produção nem no LVC-dev: a VM não tem acesso a nenhum dos dois. Os SQL deste lote foram testados num Postgres local (PGlite 0.5, Postgres 17), com um `auth` simplificado (`auth.users`, `auth.identities`, `auth.sessions`, `auth.uid()`), papéis `anon`/`authenticated`/`service_role` com os privilégios por omissão do projeto antigo e `pgcrypto` em `extensions`. Foi este o percurso:

1. A baseline, mais dados de teste à imagem de produção: super_admin, treinadores, jogadora, coordenador por equipa, perfil sem conta no Auth, equipa inativa, posições em texto livre, presença com `user_id`, mensagens, séries e um motivo "doença " já existente.
2. `diagnostico_antes.sql`: todas as linhas `bloqueia` com `ok = true`. Com os dados estragados de propósito (escalão "Sub-18", nome de equipa repetido, username repetido, 3 treinadores, perfil `coordenador`, política em falta, tabela extra com FK para `auth.users`), cada problema aparece na linha certa.
3. As 5 migrações pela ordem da tabela do passo 2, com as previsões pelo meio. `verificacao.sql` antes, a meio e depois.
4. Os 4 ficheiros de `supabase/tests/` sobre os dados migrados: 13/13, 17/17, 16/16 e 7/7.
5. `limpeza.sql`: abortou com uma conta que não é super_admin; o ensaio não mudou nada; a limpeza a sério deixou todas as linhas de `verificacao.sql` com `ok_no_fim = true` (as identidades e sessões das contas apagadas foram em cascata); uma segunda execução apagou 0 linhas.
6. A.1 (o hash `$2a$10$` confere com a password) e A.2 (nas quatro variantes).
7. As 3 reversões pela ordem inversa: depois delas, `diagnostico_antes.sql` volta a dar tudo `ok`.

**O que o teste local não cobre:** os pormenores do Supabase real. São eles as permissões do `postgres` sobre `auth.users`, as tabelas do Auth que não foram simuladas, o comportamento do SQL Editor (resultado da última instrução, avisos destrutivos), o deploy da função e a app na lvc-cyan. O ensaio no LVC-dev (4.1) e o ensaio em produção (4.2) servem para apanhar o que falte nos dois primeiros.
