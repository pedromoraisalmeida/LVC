-- =============================================================================
-- Lote da Fase 2 em produção: diagnóstico ANTES das migrações (só leitura)
-- =============================================================================
-- Passo 1 de docs/lote-fase2-producao.md. Correr no SQL Editor de produção
-- antes de aplicar qualquer migração do lote. Não altera nada.
--
-- Pressupõe o esquema de antes da Fase 2 (docs/esquema-atual.md). Se der erro
-- "column ... does not exist" ou "relation ... does not exist", parte da Fase 2
-- já foi aplicada: parar e correr supabase/lote_fase2/verificacao.sql.
--
-- Uma linha por verificação:
--   * tipo "bloqueia": com ok = false, uma migração aborta ou ficas sem acesso.
--     Resolver antes de começar (o documento diz como, linha a linha).
--   * tipo "info": não impede nada; serve para saber o que a limpeza vai apanhar.
--
-- A conta a manter está em params (username, sem o @lvc.local).
-- =============================================================================

with params as (
  select 'pedroalmeida'::text as username
),
-- Lista de escalões criada pela 2.1 (igual à da migração).
escaloes_fase2 (codigo, nome) as (
  values ('giravolei', 'GiraVolei'), ('minis_a', 'Minis A'), ('minis', 'Minis'),
         ('infantis', 'Infantis'), ('iniciados', 'Iniciados'), ('juvenis', 'Juvenis'),
         ('juniores', 'Juniores'), ('seniores_m', 'Seniores M'), ('seniores_f', 'Seniores F')
),
-- Políticas que as migrações alteram ou apagam pelo nome: se faltar alguma, a
-- migração falha com "policy ... does not exist".
politicas_usadas (tabela, politica) as (
  values ('athletes', 'Ler athletes'),
         ('athletes', 'Gerenciar athletes'),
         ('justifications', 'Justifications - Public read'),
         ('users', 'Users - Allow select'),
         ('teams', 'teams_accessible'),
         ('teams', 'teams_super_admin_select'),
         ('events', 'events_team_member_select'),
         ('attendances', 'attendances_team_member_crud'),
         ('attendances', 'attendances_team_member_insert'),
         ('attendances', 'attendances_team_member_update'),
         ('attendances', 'attendances_team_member_delete'),
         ('messages', 'messages_team_member_select'),
         ('messages', 'messages_team_member_insert'),
         ('messages', 'messages_author_only'),
         ('messages', 'messages_author_only_Delete'),
         ('competition_series', 'Series - View own teams'),
         ('competition_series', 'Series - Insert own teams'),
         ('competition_series', 'Series - Update own teams'),
         ('competition_standings', 'Standings - View own series')
),
-- Colunas que as migrações leem, renomeiam ou apagam.
colunas_usadas (tabela, coluna) as (
  values ('users', 'email'), ('users', 'role'), ('users', 'numero'), ('users', 'posicao'),
         ('user_teams', 'user_id'), ('user_teams', 'team_id'), ('user_teams', 'role'),
         ('user_teams', 'criado_em'),
         ('teams', 'name'), ('teams', 'escalao'), ('teams', 'ativo'),
         ('teams', 'criado_em'), ('teams', 'atualizado_em'),
         ('athletes', 'team_id'), ('athletes', 'nome'), ('athletes', 'numero'),
         ('athletes', 'posicao'), ('athletes', 'ativo'),
         ('athletes', 'criado_em'), ('athletes', 'atualizado_em'),
         ('justifications', 'tipo')
),
tabelas_conhecidas (tabela) as (
  values ('users'), ('teams'), ('user_teams'), ('athletes'), ('events'), ('attendances'),
         ('justifications'), ('messages'), ('competition_series'), ('competition_standings')
),
conta as (
  select a.id, a.email_confirmed_at, a.banned_until, u.id as perfil_id, u.role
  from auth.users a
  left join public.users u on u.id = a.id
  where lower(a.email) = (select username from params) || '@lvc.local'
),
motivos (tipo) as (
  values ('Doença'), ('Lesão'), ('Escola/Exames'), ('Compromisso familiar'),
         ('Transporte'), ('Outro')
),
verificacoes (n, tipo, verificacao, resultado, ok) as (

  -- 1. Nada da Fase 2 existe ainda
  select 1, 'bloqueia', 'Fase 2 ainda não aplicada',
         coalesce('já existe: ' || string_agg(o, ', '), 'nada da Fase 2'),
         count(o) = 0
  from (
    select 'tabela ' || t as o
    from unnest(array['escaloes', 'epocas', 'team_coaches', 'athlete_teams', 'athlete_contacts']) t
    where to_regclass('public.' || t) is not null
    union all
    select 'esquema ' || nspname from pg_namespace where nspname like 'migracao\_2\_%'
    union all
    select 'coluna users.' || column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'users' and column_name in ('username', 'ativo')
  ) f(o)

  -- 2 a 4. A conta a manter
  union all
  select 2, 'bloqueia', 'Conta ' || (select username from params) || ' no Auth',
         (select count(*) from conta) || ' conta(s)',
         (select count(*) from conta) = 1
  union all
  select 3, 'bloqueia', 'Conta ' || (select username from params) || ': email confirmado e sem ban',
         coalesce((select coalesce(nullif(concat_ws(', ',
                     case when email_confirmed_at is null then 'email por confirmar' end,
                     case when banned_until > now() then 'banida até ' || banned_until end), ''), 'ok')
                   from conta), '(sem conta)'),
         coalesce((select email_confirmed_at is not null
                          and (banned_until is null or banned_until <= now()) from conta), false)
  union all
  select 4, 'bloqueia', 'Conta ' || (select username from params) || ': perfil super_admin em public.users',
         coalesce((select case when perfil_id is null then 'sem linha em public.users'
                               else 'role = ' || role end from conta), '(sem conta)'),
         coalesce((select role = 'super_admin' from conta), false)

  -- 5. 2.1 aborta com usernames repetidos
  union all
  select 5, 'bloqueia', 'Usernames repetidos (a 2.1 aborta)',
         coalesce(string_agg(u, ', '), 'nenhum'), count(u) = 0
  from (select split_part(lower(email), '@', 1) as u
        from public.users group by 1 having count(*) > 1) r

  -- 6 a 8. 2.2 aborta
  union all
  select 6, 'bloqueia', 'Escalões de teams sem correspondência na lista fixa (a 2.2 aborta)',
         coalesce(string_agg(distinct format('"%s" (%s)', t.escalao, t.name), ', '), 'nenhum'),
         count(t.id) = 0
  from public.teams t
  where not exists (select 1 from escaloes_fase2 e
                    where lower(btrim(t.escalao)) in (lower(e.nome), e.codigo,
                                                      replace(lower(e.nome), ' ', '_')))
  union all
  select 7, 'bloqueia', 'Nomes de equipa repetidos (a 2.2 aborta)',
         coalesce(string_agg(name, ', '), 'nenhum'), count(name) = 0
  from (select name from public.teams group by name having count(*) > 1) r
  union all
  -- Depois da 2.1, quem tem uma ligação 'treinador' fica ativo; só o
  -- super_admin não conta para o limite de 2.
  select 8, 'bloqueia', 'Equipas com mais de 2 treinadores (a 2.2 aborta)',
         coalesce(string_agg(format('%s (%s)', name, n), ', '), 'nenhuma'), count(name) = 0
  from (select t.name, count(*) as n
        from public.user_teams ut
        join public.users u on u.id = ut.user_id
        join public.teams t on t.id = ut.team_id
        where ut.role = 'treinador' and u.role <> 'super_admin'
        group by t.id, t.name having count(*) > 2) r

  -- 9 e 10. Objetos que as migrações usam pelo nome
  union all
  select 9, 'bloqueia', 'Políticas que as migrações alteram ou apagam',
         coalesce('em falta: ' || string_agg(format('%s em %s', p.politica, p.tabela), '; '), 'todas presentes'),
         count(p.politica) = 0
  from politicas_usadas p
  where not exists (select 1 from pg_policies pp
                    where pp.schemaname = 'public' and pp.tablename = p.tabela
                      and pp.policyname = p.politica)
  union all
  select 10, 'bloqueia', 'Colunas que as migrações usam',
         coalesce('em falta: ' || string_agg(c.tabela || '.' || c.coluna, ', '), 'todas presentes'),
         count(c.coluna) = 0
  from colunas_usadas c
  where not exists (select 1 from information_schema.columns ic
                    where ic.table_schema = 'public' and ic.table_name = c.tabela
                      and ic.column_name = c.coluna)

  -- 11 em diante: informação
  union all
  select 11, 'info', 'Motivos de justificação já presentes (migração 20261203180000)',
         count(j.tipo) || '/6' || coalesce(' (faltam: ' || string_agg(m.tipo, ', ') filter (where j.tipo is null) || ')', ''),
         count(j.tipo) = 6
  from motivos m
  left join lateral (select j.tipo from public.justifications j
                     where lower(btrim(j.tipo)) = lower(m.tipo) limit 1) j on true
  union all
  select 12, 'info', 'Perfis em public.users sem conta no Auth (a limpeza apaga-os)',
         count(*) || '', null
  from public.users u where not exists (select 1 from auth.users a where a.id = u.id)
  union all
  select 13, 'info', 'Tabelas de public fora do esquema conhecido (a limpeza não lhes toca)',
         coalesce(string_agg(c.relname, ', '), 'nenhuma'), count(c.relname) = 0
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
    and c.relname not in (select tabela from tabelas_conhecidas)
  union all
  -- Uma FK destas pode fazer a limpeza falhar (ou apagar em cascata noutro sítio).
  select 14, 'info', 'FK de outras tabelas para auth.users ou para as tabelas a limpar',
         coalesce(string_agg(format('%s -> %s', con.conrelid::regclass, con.confrelid::regclass), ', '), 'nenhuma'),
         count(con.oid) = 0
  from pg_constraint con
  join pg_class c on c.oid = con.conrelid
  join pg_namespace n on n.oid = c.relnamespace
  where con.contype = 'f'
    and (con.confrelid = 'auth.users'::regclass
         or con.confrelid in (select to_regclass('public.' || tabela) from tabelas_conhecidas))
    and n.nspname <> 'auth'
    and not (n.nspname = 'public' and c.relname in (select tabela from tabelas_conhecidas))
  union all
  select 15, 'info', 'pgcrypto disponível em extensions (para repor a password por SQL)',
         case when to_regprocedure('extensions.crypt(text, text)') is not null then 'sim' else 'não' end,
         to_regprocedure('extensions.crypt(text, text)') is not null
  union all
  select 16, 'info', 'service_role com escrita em public.users (a migração 20261207100000 não deve mudar nada)',
         case when has_table_privilege('service_role', 'public.users', 'SELECT')
               and has_table_privilege('service_role', 'public.users', 'UPDATE') then 'sim' else 'não' end,
         null
  union all
  select 17, 'info', 'Linhas a limpar',
         format('contas Auth %s, users %s, teams %s, user_teams %s, athletes %s, events %s, attendances %s, messages %s, competition_series %s, competition_standings %s, justifications %s',
                (select count(*) from auth.users), (select count(*) from public.users),
                (select count(*) from public.teams), (select count(*) from public.user_teams),
                (select count(*) from public.athletes), (select count(*) from public.events),
                (select count(*) from public.attendances), (select count(*) from public.messages),
                (select count(*) from public.competition_series),
                (select count(*) from public.competition_standings),
                (select count(*) from public.justifications)),
         null
)
select n, tipo, verificacao, resultado, ok
from verificacoes
order by n;
