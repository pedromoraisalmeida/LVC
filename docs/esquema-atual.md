# Esquema atual da base de dados (antes da Fase 2)

Tarefa 0.4 do `PLAN.md`. Fotografia do esquema `public` tal como está hoje, antes das migrações da Fase 2.

- **Origem:** projeto Supabase de **produção**, SQL Editor, 2026-12-03.
- **Consulta:** [`consulta-esquema.sql`](consulta-esquema.sql). Só lê o catálogo do Postgres; não lê dados das tabelas.
- **Alterações posteriores:** depois da consulta foram feitas correções manuais em produção (secção 7). As secções 1 a 5 mostram o estado **antes** dessas correções.
- **LVC-dev:** ainda não existe. Quando for criado, as migrações deixam os dois ambientes iguais.

Notas de leitura:
- Todas as colunas `criado_em`/`atualizado_em` são `timestamp without time zone` com `DEFAULT now()`. Não há triggers que atualizem `atualizado_em`.
- Não há vistas, tipos enumerados nem colunas com privilégios próprios.
- Os valores de "estado" (`status`, `role`, `tipo`…) são `varchar` sem `CHECK`: a base de dados aceita qualquer texto.

---

## 1. Tabelas e colunas

Todas as tabelas estão em `public` e têm **RLS ligado** (nenhuma tem `FORCE ROW LEVEL SECURITY`). A chave primária é sempre `id uuid DEFAULT gen_random_uuid()`, exceto onde indicado.

### `users`
| Coluna | Tipo | Nulo | Default |
|---|---|---|---|
| `id` | uuid | não | `gen_random_uuid()` |
| `email` | varchar(255) | não | |
| `role` | varchar(50) | não | |
| `nome` | varchar(255) | não | |
| `numero` | integer | sim | |
| `posicao` | varchar(100) | sim | |
| `criado_em`, `atualizado_em` | timestamp | sim | `now()` |

Restrições: `UNIQUE (email)`. **Não há FK para `auth.users`**: a ligação ao Auth é só por convenção (`users.id = auth.users.id`, criada pelo trigger da secção 4).

### `teams`
| Coluna | Tipo | Nulo | Default |
|---|---|---|---|
| `id` | uuid | não | `gen_random_uuid()` |
| `name` | varchar(255) | não | |
| `escalao` | varchar(100) | não | |
| `descricao` | text | sim | |
| `ativo` | boolean | sim | `true` |
| `criado_em`, `atualizado_em` | timestamp | sim | `now()` |

Nota: a coluna chama-se `name` (inglês), não `nome`.

### `user_teams`
| Coluna | Tipo | Nulo | Default |
|---|---|---|---|
| `id` | uuid | não | `gen_random_uuid()` |
| `user_id` | uuid | não | FK → `users(id)` `ON DELETE CASCADE` |
| `team_id` | uuid | não | FK → `teams(id)` `ON DELETE CASCADE` |
| `role` | varchar(50) | não | |
| `criado_em` | timestamp | sim | `now()` |

Restrições: `UNIQUE (user_id, team_id)`.

### `athletes`
| Coluna | Tipo | Nulo | Default |
|---|---|---|---|
| `id` | uuid | não | `gen_random_uuid()` |
| `team_id` | uuid | não | FK → `teams(id)` `ON DELETE CASCADE` |
| `nome` | varchar(255) | não | |
| `numero` | integer | **não** | |
| `posicao` | varchar(50) | **não** | |
| `ativo` | boolean | sim | `true` |
| `criado_em`, `atualizado_em` | timestamp | sim | `now()` |

Restrições: `UNIQUE (team_id, numero)`. O número e a posição são obrigatórios.

### `events`
| Coluna | Tipo | Nulo | Default |
|---|---|---|---|
| `id` | uuid | não | `gen_random_uuid()` |
| `team_id` | uuid | não | FK → `teams(id)` (sem cascade) |
| `serie_id` | uuid | sim | **sem FK** (tem índice) |
| `tipo` | varchar(50) | não | |
| `data` | date | não | |
| `hora` | time | não | |
| `local` | varchar(255) | não | |
| `oponente` | varchar(255) | sim | |
| `descricao` | text | sim | |
| `sets_nós` | integer | sim | |
| `sets_oponente` | integer | sim | |
| `resultado_confirmado` | boolean | sim | `false` |
| `criado_em`, `atualizado_em` | timestamp | sim | `now()` |

Não existe coluna `titulo`, o que confirma o que o plano suspeitava sobre a gestão de eventos.

### `attendances`
| Coluna | Tipo | Nulo | Default |
|---|---|---|---|
| `id` | uuid | não | `gen_random_uuid()` |
| `user_id` | uuid | sim | FK → `users(id)` (resto do modelo antigo) |
| `athlete_id` | uuid | sim | FK → `athletes(id)` `ON DELETE CASCADE` |
| `event_id` | uuid | não | FK → `events(id)` (sem cascade) |
| `status` | varchar(50) | não | |
| `justification_id` | uuid | sim | FK → `justifications(id)` |
| `notas` | text | sim | |
| `marcado_em` | timestamp | sim | `now()` |
| `confirmado_em` | timestamp | sim | |
| `atualizado_em` | timestamp | sim | `now()` |

**Não há `UNIQUE (event_id, athlete_id)`**: a mesma atleta pode ter várias marcações no mesmo evento, e um upsert não é possível sem essa restrição. `athlete_id` e `user_id` podem estar ambos a nulo.

### `justifications`
`id`, `tipo` varchar(100) não nulo, `descricao` text, `criado_em`.

### `messages` (sai na tarefa 1.2)
`id`, `team_id` (FK → `teams`), `autor_id` (FK → `users`), `tipo` varchar(50) não nulo, `titulo`, `conteudo` text não nulo, `anexo_url`, `visibility` (default `'all'`), `tipo_mensagem` (default `'grupo'`), `destinatario_id` (sem FK), `criado_em`, `atualizado_em`.

### `competition_series` e `competition_standings` (saem na tarefa 1.2)
- `competition_series`: `id`, `team_id` (FK → `teams`), `nome`, `temporada`, `tipo`, `descricao`, `ativo`, `criado_em`, `atualizado_em`.
- `competition_standings`: `id`, `serie_id` (FK → `competition_series`), `posicao`, `equipa_nome`, `jogos`, `vitorias`, `derrotas`, `sets_favor`, `sets_contra`, `pontos` (todos `integer DEFAULT 0`), `atualizado_em`.

### Índices
Além das PK e UNIQUE: `athletes(numero)`, `athletes(team_id)`, `attendances(athlete_id)`, `attendances(event_id)`, `attendances(user_id)`, `competition_series(team_id)`, `competition_standings(serie_id)`, `events(serie_id)`, `events(team_id)`, `messages(team_id)`, `user_teams(team_id)`, `user_teams(user_id)`.

---

## 2. Políticas RLS

Todas são `PERMISSIVE`. "papel `public`" significa que a política se aplica a **todos** os papéis do Postgres, incluindo `anon` (sem login).

| Tabela | Política | Comando | Papel | Regra (resumo) |
|---|---|---|---|---|
| `users` | Users - Allow select | SELECT | public | `auth.uid() IS NOT NULL` (qualquer utilizador autenticado vê todos) |
| `teams` | teams_accessible | SELECT | public | equipas onde estou em `user_teams`, ou tenho `user_teams.role` `coordenador`/`super_admin` em qualquer equipa |
| `teams` | teams_super_admin_select | SELECT | authenticated | `users.role = 'super_admin'` |
| `user_teams` | super_admin_see_all_user_teams | SELECT | public | super_admin, ou as minhas linhas |
| `user_teams` | uper_admin_manage_all_user_teams *(sic)* | INSERT | public | super_admin |
| `user_teams` | super_admin_manage_all_user_teams | UPDATE | public | super_admin |
| `user_teams` | super_admin_manage_all_user_teams_delete | DELETE | public | super_admin |
| `athletes` | Ler athletes | SELECT | public → **authenticated** (secção 7) | **`true`** |
| `athletes` | Gerenciar athletes | ALL | public | super_admin |
| `events` | events_team_member_select | SELECT | public | membro da equipa, ou coordenador de qualquer equipa |
| `attendances` | attendances_team_member_crud | SELECT | public | membro da equipa do evento, ou coordenador de qualquer equipa |
| `attendances` | attendances_team_member_insert | INSERT | public | idem (WITH CHECK) |
| `attendances` | attendances_team_member_update | UPDATE | public | idem (USING e WITH CHECK) |
| `attendances` | attendances_team_member_delete | DELETE | public | idem |
| `justifications` | Justifications - Public read | SELECT | public → **authenticated** (secção 7) | **`true`** |
| `messages` | messages_team_member_select | SELECT | public | membro da equipa, ou coordenador de qualquer equipa |
| `messages` | messages_team_member_insert | INSERT | public | membro da equipa, ou coordenador (não verifica `autor_id`) |
| `messages` | messages_author_only | UPDATE | public | autor, ou coordenador |
| `messages` | messages_author_only_Delete | DELETE | public | autor, ou coordenador |
| `competition_series` | Series - View own teams | SELECT | public | membro da equipa, ou coordenador |
| `competition_series` | Series - Insert own teams | INSERT | public | treinador/coordenador da equipa |
| `competition_series` | Series - Update own teams | UPDATE | public | treinador/coordenador da equipa |
| `competition_standings` | Standings - View own series | SELECT | public | membro da equipa da série, ou coordenador |

"super_admin" nas regras acima significa `EXISTS (SELECT 1 FROM users WHERE id = auth.uid() AND role = 'super_admin')`. "coordenador" significa ter `user_teams.role = 'coordenador'` em **qualquer** equipa.

### Comandos sem política (bloqueados pelo RLS)

Sem política, o RLS recusa a operação para `anon` e `authenticated`. No caso de UPDATE e DELETE, o PostgREST não devolve erro: afeta 0 linhas.

| Tabela | Sem política para |
|---|---|
| `users` | INSERT, UPDATE, DELETE |
| `teams` | INSERT, UPDATE, DELETE |
| `events` | INSERT, UPDATE, DELETE |
| `justifications` | INSERT, UPDATE, DELETE |
| `competition_series` | DELETE |
| `competition_standings` | INSERT, UPDATE, DELETE |

---

## 3. Privilégios de tabela

No levantamento, `anon` e `authenticated` tinham **todos** os privilégios em todas as tabelas de `public` (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN`). É o comportamento por omissão do Supabase: o controlo de acesso fica todo no RLS. Não há privilégios por coluna.

O `TRUNCATE` não passa pelo RLS. Foi revogado a 2026-12-03 (secção 7). Os restantes privilégios de `anon` saem na tarefa 2.1.

---

## 4. Triggers e funções

Um único trigger, em `auth.users`:

```sql
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION handle_new_user();
```

```sql
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.users (id, email, role, nome)
  VALUES (NEW.id, NEW.email, 'jogador', SPLIT_PART(NEW.email, '@', 1));
  RETURN NEW;
END;
$function$
```

`EXECUTE` só para `postgres` e `service_role`. Não há outras funções em `public`, nem triggers nas tabelas de `public`.

## 5. Realtime

A publicação `supabase_realtime` **não tem nenhuma tabela**. A subscrição do chat (`postgres_changes` em `messages`, `main.js:908`) nunca recebe eventos. Não tem importância, porque o chat sai na tarefa 1.2.

---

## 6. Conclusões para o plano

### Segurança

1. **R2 (mudar o próprio `role`): não acontece hoje.** `users` não tem política de UPDATE, por isso nenhum cliente consegue alterar `users`, nem o próprio registo. A tarefa 2.1 continua necessária para quando se abrir a edição do `nome`.
2. **`athletes` podia ser lida sem login. Corrigido a 2026-12-03.** A política `Ler athletes` era `USING (true)` para o papel `public`, que inclui `anon`: quem tivesse a anon key (que vai no `env.js`, público) lia os nomes, números e posições de todas as atletas, que são menores. O mesmo acontecia com `justifications`. As duas políticas passaram para `authenticated` (secção 7). Continua a ser `USING (true)`, ou seja, qualquer utilizador com login vê todas as atletas. Isto fica resolvido na tarefa 2.3.
3. **O registo público criava contas com papel. Desligado a 2026-12-03.** O `handle_new_user` cria uma linha em `users` com `role = 'jogador'` para qualquer conta nova do Auth. Com o registo público ligado, qualquer pessoa com a anon key podia criar uma conta e ver todos os `users` (emails e papéis). O registo está desligado no Auth de produção (secção 7). O trigger continua ativo e é substituído na tarefa 2.1.
4. **Um coordenador de uma equipa vê e edita tudo.** Em `teams`, `events`, `attendances`, `messages` e `competition_*`, ter `user_teams.role = 'coordenador'` em qualquer equipa dá acesso a todas. Isto bate certo com o plano (o coordenador passa a ser global), mas hoje é atribuído por equipa.
5. **`messages`: o INSERT não verifica `autor_id = auth.uid()`**, por isso um membro pode publicar em nome de outro. Sai com a tarefa 1.2.
6. **Um `jogador` pode marcar presenças.** As políticas de `attendances` aceitam qualquer membro da equipa, seja qual for o papel.

### Funcionalidades que falham hoje por causa do RLS

- **Gestão de utilizadores** (`main.js:1319`, `1344`, `1364`): o INSERT em `users` falha. O `update({ role })` e o `delete()` afetam 0 linhas sem erro, mesmo para o super_admin. O `auth.admin.createUser` também falha com a anon key.
- **Gestão de equipas:** não é possível criar, editar ou apagar equipas a partir do cliente.
- **Gestão de eventos** (`main.js:1715`, `1724`, `1750`): `events` só tem política de SELECT, por isso a escrita de eventos **nunca funcionou**. Além disso, o código usa a coluna `titulo`, que não existe.
- **Gestão de atletas:** só o super_admin consegue escrever. Treinadores e coordenadores não conseguem.

### Integridade de dados

- `attendances` sem `UNIQUE (event_id, athlete_id)` (permite duplicados) e com a coluna antiga `user_id`.
- `events.serie_id` e `messages.destinatario_id` sem FK.
- `users.id` sem FK para `auth.users`. Se uma conta for apagada no Auth, a linha em `users` fica órfã.
- `attendances.event_id` e `events.team_id` sem `ON DELETE CASCADE`: apagar um evento com presenças, ou uma equipa com eventos, falha.
- Nenhum `CHECK` nos campos de estado e papel.
- Timestamps sem fuso horário.

### Correções ao `PLAN.md`

Aplicadas neste PR:
- Secção 1, "Autenticação": o registo público **cria** linha em `users` (via `handle_new_user`, com `role = 'jogador'`) e está desligado em produção desde 2026-12-03.
- Secção 1, "Eventos": a escrita de eventos nunca funcionou (só há política de SELECT).
- Secção 1, "RLS": já se conhece o esquema e as políticas de todas as tabelas (este documento), incluindo as correções manuais.
- R1 e R2: atualizados com o que este levantamento mostrou.
- Tarefa 2.1: revogar os privilégios de `anon`, substituir o `handle_new_user` e versionar as correções manuais numa migração.
- D3: feita em produção. O LVC-dev ainda não existe.

---

## 7. Alterações manuais em produção (2026-12-03)

Feitas à mão no SQL Editor e no painel do Supabase, **depois** do levantamento. Ainda não estão versionadas: a migração da tarefa 2.1 tem de as incluir, para que o LVC-dev fique igual a produção.

| Alteração | Antes | Depois |
|---|---|---|
| Política `Ler athletes` (`athletes`, SELECT) | papel `public` (inclui `anon`) | papel `authenticated` |
| Política `Justifications - Public read` (`justifications`, SELECT) | papel `public` (inclui `anon`) | papel `authenticated` |
| Privilégio `TRUNCATE` | concedido a `anon` e `authenticated` em todas as tabelas de `public` | revogado |
| Registo público no Auth | ligado | desligado |

Para confirmar, basta voltar a correr `consulta-esquema.sql`. As secções `05_politicas_rls` e `06_privilegios_tabela` devem refletir a tabela acima. O registo público não aparece na consulta, porque é uma definição do Auth e não do Postgres.
