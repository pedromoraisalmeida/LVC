-- =============================================================================
-- Lote da Fase 2 em produção: estado da base de dados (só leitura)
-- =============================================================================
-- Usado em vários passos de docs/lote-fase2-producao.md: depois de cada
-- migração, depois da limpeza e no fim. Funciona em qualquer ponto do lote
-- (antes, a meio e depois das migrações): só usa o catálogo e conta as linhas
-- das tabelas que existirem. Não altera nada.
--
-- Colunas: verificacao, resultado e o que se espera no fim do lote (depois das
-- migrações E da limpeza). "ok_no_fim" compara os dois; antes da limpeza é
-- normal haver linhas com false nas contagens de dados.
--
-- A conta a manter está em params (username, sem o @lvc.local).
-- =============================================================================

with params as (
  select 'pedroalmeida'::text as username
),
conta as (
  select a.id, a.email_confirmed_at, a.banned_until,
         to_jsonb(u) ->> 'role' as role, to_jsonb(u) ->> 'ativo' as ativo,
         u.id as perfil_id
  from auth.users a
  left join public.users u on u.id = a.id
  where lower(a.email) = (select username from params) || '@lvc.local'
),
motivos (tipo) as (
  values ('Doença'), ('Lesão'), ('Escola/Exames'), ('Compromisso familiar'),
         ('Transporte'), ('Outro')
),
-- Linhas por tabela, só das que existem (query_to_xml corre a contagem como
-- SQL dinâmico; uma tabela que não existe dá "não existe").
contagens (n, tabela, esperado) as (
  values (20, 'users', '1'), (21, 'teams', '0'), (22, 'team_coaches', '0'),
         (23, 'athletes', '0'), (24, 'athlete_teams', '0'), (25, 'athlete_contacts', '0'),
         (26, 'events', '0'), (27, 'attendances', '0'), (28, 'messages', '0'),
         (29, 'competition_series', '0'), (30, 'competition_standings', '0'),
         (31, 'justifications', '6'), (32, 'escaloes', '9'), (33, 'epocas', '1'),
         (34, 'user_teams', 'não existe')
),
linhas as (
  select c.n, c.tabela, c.esperado,
         case when to_regclass('public.' || c.tabela) is null then 'não existe'
              else (xpath('/row/n/text()',
                          query_to_xml(format('select count(*) as n from public.%I', c.tabela),
                                       false, true, '')))[1]::text
         end as resultado
  from contagens c
),
verificacoes (n, verificacao, resultado, esperado_no_fim) as (
  select 1, 'Migração 20261203180000_motivos_justificacao (motivos presentes)',
         (select count(*) from motivos m
          where exists (select 1 from public.justifications j
                        where lower(btrim(j.tipo)) = lower(m.tipo))) || '/6',
         '6/6'
  union all
  select 2, 'Migração 20261204100000_papeis_epocas_escaloes (2.1)',
         case when to_regclass('public.escaloes') is not null
               and to_regclass('public.epocas') is not null
               and exists (select 1 from information_schema.columns
                           where table_schema = 'public' and table_name = 'users'
                             and column_name = 'username')
              then 'aplicada' else 'não aplicada' end,
         'aplicada'
  union all
  select 3, 'Migração 20261205100000_equipas_epoca (2.2)',
         case when to_regclass('public.team_coaches') is not null
               and to_regclass('public.user_teams') is null
              then 'aplicada' else 'não aplicada' end,
         'aplicada'
  union all
  select 4, 'Migração 20261206100000_atletas_inscricoes (2.3)',
         case when to_regclass('public.athlete_teams') is not null
               and to_regclass('public.athlete_contacts') is not null
              then 'aplicada' else 'não aplicada' end,
         'aplicada'
  union all
  -- Em produção já era "sim" antes da migração (privilégios por omissão do
  -- projeto antigo); por isso esta linha não prova que a migração correu.
  select 5, 'Migração 20261207100000_privilegios_service_role (service_role escreve em users e tem defaults em public)',
         case when has_table_privilege('service_role', 'public.users', 'SELECT')
               and has_table_privilege('service_role', 'public.users', 'INSERT')
               and has_table_privilege('service_role', 'public.users', 'UPDATE')
               and has_table_privilege('service_role', 'public.users', 'DELETE')
               and exists (select 1 from pg_default_acl d
                           join pg_namespace n on n.oid = d.defaclnamespace
                           cross join lateral aclexplode(d.defaclacl) x
                           where n.nspname = 'public' and d.defaclobjtype = 'r'
                             and d.defaclrole = 'postgres'::regrole
                             and x.grantee = 'service_role'::regrole
                             and x.privilege_type = 'INSERT')
              then 'sim' else 'não' end,
         'sim'
  union all
  select 6, 'Cópias de segurança migracao_2_1/2_2/2_3',
         coalesce((select string_agg(nspname, ', ' order by nspname) from pg_namespace
                   where nspname like 'migracao\_2\_%'), 'nenhuma'),
         'migracao_2_1, migracao_2_2, migracao_2_3'
  union all
  select 7, 'Época atual',
         case when to_regclass('public.epocas') is null then 'não existe'
              else coalesce((xpath('/row/nome/text()',
                     query_to_xml('select nome from public.epocas where atual', false, true, '')))[1]::text,
                   'nenhuma') end,
         '2026/27'
  union all
  select 8, 'Conta ' || (select username from params) || ' no Auth',
         coalesce((select coalesce(nullif(concat_ws(', ',
                     case when email_confirmed_at is null then 'email por confirmar' end,
                     case when banned_until > now() then 'banida até ' || banned_until end), ''),
                     'existe, confirmada, sem ban') from conta), 'não existe'),
         'existe, confirmada, sem ban'
  union all
  select 9, 'Conta ' || (select username from params) || ': perfil em public.users',
         coalesce((select case when perfil_id is null then 'sem perfil'
                               else concat_ws(', ', role,
                                              case ativo when 'true' then 'ativa'
                                                         when 'false' then 'INATIVA'
                                                         else 'sem coluna ativo' end) end
                   from conta), 'não existe'),
         'super_admin, ativa'
  union all
  select 10, 'Outras contas no Auth',
         (select count(*) from auth.users a
          where lower(a.email) <> (select username from params) || '@lvc.local')::text,
         '0'
  union all
  select 11, 'Perfis em public.users sem conta no Auth',
         (select count(*) from public.users u
          where not exists (select 1 from auth.users a where a.id = u.id))::text,
         '0'
  union all
  select 12, 'FK users_id_fkey (public.users -> auth.users)',
         coalesce((select case when convalidated then 'validada' else 'NOT VALID' end
                   from pg_constraint
                   where conrelid = 'public.users'::regclass and conname = 'users_id_fkey'),
                  'não existe'),
         'validada'
  union all
  select 13, 'Tabelas e vistas de public com algum privilégio para anon',
         coalesce((select string_agg(c.relname, ', ' order by c.relname)
                   from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
                     and has_table_privilege('anon', c.oid,
                           'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')),
                  'nenhuma'),
         'nenhuma'
  union all
  select n, 'Linhas em ' || tabela, resultado, esperado from linhas
)
select n, verificacao, resultado, esperado_no_fim,
       resultado = esperado_no_fim as ok_no_fim
from verificacoes
order by n;
