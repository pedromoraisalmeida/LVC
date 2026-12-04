-- LVC: leitura do esquema atual (tarefa 0.4 / D3)
-- SÓ LEITURA: lê apenas o catálogo do Postgres. Não lê linhas das tabelas
-- e não altera nada. Devolve uma linha por secção, com o conteúdo em JSON.

with t as (
  select c.oid, c.relname, c.relkind, c.relacl
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p', 'v', 'm')
)

select '00_schemas' as secao,
  (select jsonb_agg(nspname order by nspname)
   from pg_namespace
   where nspname not like 'pg\_%' and nspname <> 'information_schema') as dados

union all
select '01_tabelas',
  (select jsonb_agg(jsonb_build_object(
      'tabela', c.relname,
      'tipo', case c.relkind when 'r' then 'tabela' when 'p' then 'tabela particionada'
                             when 'v' then 'vista' when 'm' then 'vista materializada' end,
      'rls_ativo', c.relrowsecurity,
      'rls_forcado', c.relforcerowsecurity,
      'linhas_estimadas', c.reltuples::bigint,
      'opcoes', c.reloptions,
      'comentario', obj_description(c.oid, 'pg_class')
    ) order by c.relname)
   from pg_class c join t on t.oid = c.oid)

union all
select '02_colunas',
  (select jsonb_agg(jsonb_build_object(
      'tabela', t.relname,
      'n', a.attnum,
      'coluna', a.attname,
      'tipo', format_type(a.atttypid, a.atttypmod),
      'not_null', a.attnotnull,
      'default', pg_get_expr(d.adbin, d.adrelid),
      'identity', nullif(a.attidentity::text, ''),
      'gerada', nullif(a.attgenerated::text, '')
    ) order by t.relname, a.attnum)
   from t
   join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
   left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum)

union all
select '03_restricoes',
  (select jsonb_agg(jsonb_build_object(
      'tabela', t.relname,
      'nome', co.conname,
      'tipo', case co.contype when 'p' then 'PK' when 'f' then 'FK' when 'u' then 'UNIQUE'
                              when 'c' then 'CHECK' when 'x' then 'EXCLUDE' else co.contype::text end,
      'definicao', pg_get_constraintdef(co.oid)
    ) order by t.relname, co.contype, co.conname)
   from t join pg_constraint co on co.conrelid = t.oid)

union all
select '04_indices',
  (select jsonb_agg(jsonb_build_object(
      'tabela', tablename, 'nome', indexname, 'definicao', indexdef
    ) order by tablename, indexname)
   from pg_indexes where schemaname = 'public')

union all
select '05_politicas_rls',
  (select jsonb_agg(jsonb_build_object(
      'tabela', tablename,
      'politica', policyname,
      'tipo', permissive,
      'papeis', roles,
      'comando', cmd,
      'using', qual,
      'with_check', with_check
    ) order by tablename, policyname)
   from pg_policies where schemaname = 'public')

union all
select '06_privilegios_tabela',
  (select jsonb_agg(jsonb_build_object(
      'tabela', relname, 'papel', papel, 'privilegios', privs
    ) order by relname, papel)
   from (
     select t.relname,
            case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as papel,
            jsonb_agg(a.privilege_type order by a.privilege_type) as privs
     from t cross join lateral aclexplode(t.relacl) a
     where a.grantee = 0 or pg_get_userbyid(a.grantee) in ('anon', 'authenticated', 'service_role')
     group by 1, 2
   ) s)

union all
select '07_privilegios_coluna',
  (select jsonb_agg(jsonb_build_object(
      'tabela', t.relname,
      'coluna', att.attname,
      'papel', case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
      'privilegio', a.privilege_type
    ) order by t.relname, att.attname)
   from t
   join pg_attribute att on att.attrelid = t.oid and att.attnum > 0
                        and not att.attisdropped and att.attacl is not null
   cross join lateral aclexplode(att.attacl) a
   where a.grantee = 0 or pg_get_userbyid(a.grantee) in ('anon', 'authenticated', 'service_role'))

union all
select '08_triggers',
  (select jsonb_agg(jsonb_build_object(
      'schema', n.nspname,
      'tabela', c.relname,
      'trigger', tg.tgname,
      'ativo', tg.tgenabled <> 'D',
      'definicao', pg_get_triggerdef(tg.oid)
    ) order by n.nspname, c.relname, tg.tgname)
   from pg_trigger tg
   join pg_class c on c.oid = tg.tgrelid
   join pg_namespace n on n.oid = c.relnamespace
   where not tg.tgisinternal
     and (n.nspname = 'public' or (n.nspname = 'auth' and c.relname = 'users')))

union all
select '09_funcoes',
  (select jsonb_agg(jsonb_build_object(
      'funcao', p.proname,
      'argumentos', pg_get_function_identity_arguments(p.oid),
      'devolve', pg_get_function_result(p.oid),
      'security_definer', p.prosecdef,
      'volatilidade', p.provolatile::text,
      'config', p.proconfig,
      'execute_por', case when p.proacl is null then '["PUBLIC (por omissão)"]'::jsonb
                     else (select jsonb_agg(distinct case when a.grantee = 0 then 'PUBLIC'
                                                          else pg_get_userbyid(a.grantee) end)
                           from aclexplode(p.proacl) a) end,
      'definicao', pg_get_functiondef(p.oid)
    ) order by p.proname)
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prokind in ('f', 'p')
     and not exists (select 1 from pg_depend dep where dep.objid = p.oid and dep.deptype = 'e'))

union all
select '10_vistas',
  (select jsonb_agg(jsonb_build_object('vista', viewname, 'definicao', definition) order by viewname)
   from pg_views where schemaname = 'public')

union all
select '11_enums',
  (select jsonb_agg(jsonb_build_object('tipo', typname, 'valores', valores) order by typname)
   from (
     select ty.typname, jsonb_agg(e.enumlabel order by e.enumsortorder) as valores
     from pg_type ty
     join pg_namespace n on n.oid = ty.typnamespace
     join pg_enum e on e.enumtypid = ty.oid
     where n.nspname = 'public'
     group by ty.typname
   ) s)

union all
select '12_realtime',
  (select jsonb_agg(jsonb_build_object('schema', schemaname, 'tabela', tablename) order by tablename)
   from pg_publication_tables where pubname = 'supabase_realtime')

union all
select '13_privilegios_por_omissao',
  -- Privilégios dados automaticamente a objetos futuros (pg_default_acl).
  -- Tipos: r = tabelas e vistas, S = sequências, f = funções, T = tipos, n = esquemas.
  (select jsonb_agg(jsonb_build_object(
      'dono', dono, 'esquema', esquema, 'tipo', tipo, 'papel', papel, 'privilegios', privs
    ) order by dono, esquema, tipo, papel)
   from (
     select pg_get_userbyid(d.defaclrole) as dono,
            case when d.defaclnamespace = 0 then '(todos)' else d.defaclnamespace::regnamespace::text end as esquema,
            d.defaclobjtype::text as tipo,
            case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as papel,
            jsonb_agg(a.privilege_type order by a.privilege_type) as privs
     from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a
     where d.defaclnamespace = 0 or d.defaclnamespace = 'public'::regnamespace
     group by 1, 2, 3, 4
   ) s)

order by 1;
