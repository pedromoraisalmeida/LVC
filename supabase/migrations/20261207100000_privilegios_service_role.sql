-- =============================================================================
-- Privilégios do service_role em public (correção, antes da tarefa 2.4)
-- =============================================================================
-- Causa: a baseline e as migrações 2.1–2.3 só dão privilégios explícitos ao
-- anon e ao authenticated. O service_role dependia dos privilégios por omissão
-- do projeto, que em produção (projeto antigo) dão tudo ao service_role e no
-- LVC-dev (projeto novo) só REFERENCES, TRIGGER e TRUNCATE. Resultado no dev: a
-- Edge Function admin-users falha com "permission denied" em public.users.
-- (O levantamento de produção, docs/consulta-esquema.sql, filtrava os
-- privilégios por anon/authenticated e não lia pg_default_acl.)
--
-- Esta migração dá explicitamente ao service_role:
--   * os privilégios de dados em todas as tabelas, vistas, vistas materializadas
--     e tabelas estrangeiras de public, e nas sequências;
--   * EXECUTE em todas as funções e procedimentos de public (exceto os que
--     pertencem a extensões, geridas pelo Supabase);
--   * os mesmos privilégios por omissão para objetos futuros criados pelo
--     postgres (SQL Editor e migrações) em public.
--
-- Não toca no anon nem no authenticated. O service_role já ignora o RLS
-- (BYPASSRLS) e a chave só existe no servidor: os clientes não ganham nada.
--
-- Idempotente: GRANT e ALTER DEFAULT PRIVILEGES ... GRANT de algo que já existe
-- não fazem nada. Lista explícita de privilégios em vez de ALL: no PG17, ALL
-- inclui MAINTAIN, que produção pode não ter, e aqui não pode mudar nada.
-- Aplica-se no LVC-dev e, no fim da Fase 2, em produção (em lote), onde não
-- deve ter efeito.
--
-- Sem reversão em supabase/reversoes/: revogar devolvia o dev ao estado
-- partido e, em produção, tirava privilégios que existiam antes desta migração.
-- Testes: supabase/tests/privilegios_service_role.sql
-- =============================================================================

begin;

grant usage on schema public to service_role;

-- -----------------------------------------------------------------------------
-- 1. Objetos existentes
-- -----------------------------------------------------------------------------

-- "all tables" abrange tabelas, vistas, vistas materializadas, tabelas
-- particionadas e estrangeiras.
grant select, insert, update, delete, truncate, references, trigger
  on all tables in schema public to service_role;

grant usage, select, update on all sequences in schema public to service_role;

-- Funções, procedimentos e agregados de public, exceto os de extensões (como
-- na 2.1). "routine" serve para todos os tipos.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_proc'::regclass
                        and d.objid = p.oid
                        and d.deptype = 'e')
  loop
    execute format('grant execute on routine %s to service_role', f.assinatura);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Objetos futuros criados pelo postgres em public
-- -----------------------------------------------------------------------------

alter default privileges for role postgres in schema public
  grant select, insert, update, delete, truncate, references, trigger on tables to service_role;
alter default privileges for role postgres in schema public
  grant usage, select, update on sequences to service_role;
alter default privileges for role postgres in schema public
  grant execute on functions to service_role;

commit;
