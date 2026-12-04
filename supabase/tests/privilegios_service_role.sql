-- =============================================================================
-- Testes dos privilégios do service_role em public
-- (migração 20261207100000_privilegios_service_role)
-- =============================================================================
-- Como correr: colar o ficheiro TODO no SQL Editor do LVC-dev e carregar em Run
-- (ou: psql "$DEV_DB_URL" -f supabase/tests/privilegios_service_role.sql).
-- Resultado: uma tabela com uma linha por teste (✅ passou / ❌ falhou, com o
-- detalhe do erro) e uma última linha com o resumo.
--
-- Não deixa nada na base de dados: cada teste corre num bloco que termina com
-- um erro propositado (SQLSTATE LVC00), o que desfaz tudo o que o teste criou
-- (incluindo a tabela, a sequência e a função de teste em public).
--
-- O service_role é simulado com set local role service_role, como o PostgREST
-- faz para pedidos com a chave de serviço (a Edge Function admin-users).
-- =============================================================================

create or replace function pg_temp.testes_privilegios_service_role()
returns table (n int, teste text, resultado text, detalhe text)
language plpgsql
as $$
declare
  c_ok     constant text := '✅ passou';
  c_falha  constant text := '❌ falhou';
  v_total  int := 0;
  v_passou int := 0;
  v_txt    text;
  v_falhas text[];
  v_sql    text;
begin
  -- ---------------------------------------------------------------------------
  n := 1; teste := 'service_role: SELECT, INSERT, UPDATE e DELETE em todas as tabelas e vistas de public';
  begin
    select string_agg(c.relname, ', ' order by c.relname) into v_txt
    from pg_class c
    where c.relnamespace = 'public'::regnamespace
      and c.relkind in ('r', 'v', 'm', 'p', 'f')
      and not (has_table_privilege('service_role', c.oid, 'SELECT')
               and has_table_privilege('service_role', c.oid, 'INSERT')
               and has_table_privilege('service_role', c.oid, 'UPDATE')
               and has_table_privilege('service_role', c.oid, 'DELETE'));
    if v_txt is not null then
      raise exception using errcode = 'LVC01', message = 'sem privilégios de dados em: ' || v_txt;
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 2; teste := 'service_role: USAGE, SELECT e UPDATE em todas as sequências de public';
  begin
    select string_agg(c.relname, ', ' order by c.relname) into v_txt
    from pg_class c
    where c.relnamespace = 'public'::regnamespace
      and c.relkind = 'S'
      and not (has_sequence_privilege('service_role', c.oid, 'USAGE')
               and has_sequence_privilege('service_role', c.oid, 'SELECT')
               and has_sequence_privilege('service_role', c.oid, 'UPDATE'));
    if v_txt is not null then
      raise exception using errcode = 'LVC01', message = 'sem privilégios em: ' || v_txt;
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 3; teste := 'service_role: EXECUTE em todas as funções de public (exceto de extensões)';
  begin
    select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text) into v_txt
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
      and not has_function_privilege('service_role', p.oid, 'EXECUTE');
    if v_txt is not null then
      raise exception using errcode = 'LVC01', message = 'sem EXECUTE em: ' || v_txt;
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 4; teste := 'privilégios por omissão do postgres em public incluem o service_role (tabelas, sequências, funções)';
  begin
    v_falhas := '{}';
    with esperado (tipo, privilegio) as (
      values ('r', 'SELECT'), ('r', 'INSERT'), ('r', 'UPDATE'), ('r', 'DELETE'),
             ('S', 'USAGE'), ('S', 'SELECT'), ('S', 'UPDATE'),
             ('f', 'EXECUTE')
    ), atual as (
      select d.defaclobjtype::text as tipo, a.privilege_type as privilegio
      from pg_default_acl d
      cross join lateral aclexplode(d.defaclacl) a
      where d.defaclrole = 'postgres'::regrole
        and d.defaclnamespace = 'public'::regnamespace
        and a.grantee = 'service_role'::regrole
    )
    select array_agg(e.tipo || ':' || e.privilegio order by e.tipo, e.privilegio) into v_falhas
    from esperado e
    where not exists (select 1 from atual x where x.tipo = e.tipo and x.privilegio = e.privilegio);
    if v_falhas is not null then
      raise exception using errcode = 'LVC01',
        message = 'em falta nos privilégios por omissão: ' || array_to_string(v_falhas, ', ');
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 5; teste := 'objetos criados depois da migração: o service_role recebe privilégios, o anon não';
  begin
    v_falhas := '{}';
    create table public._teste_lvc_sr (x int);
    create sequence public._teste_lvc_sr_seq;
    create function public._teste_lvc_sr_fn() returns int language sql as 'select 1';

    if not (has_table_privilege('service_role', 'public._teste_lvc_sr', 'SELECT')
            and has_table_privilege('service_role', 'public._teste_lvc_sr', 'INSERT')
            and has_table_privilege('service_role', 'public._teste_lvc_sr', 'UPDATE')
            and has_table_privilege('service_role', 'public._teste_lvc_sr', 'DELETE')) then
      v_falhas := v_falhas || 'service_role sem privilégios na tabela nova'::text;
    end if;
    if not (has_sequence_privilege('service_role', 'public._teste_lvc_sr_seq', 'USAGE')
            and has_sequence_privilege('service_role', 'public._teste_lvc_sr_seq', 'SELECT')
            and has_sequence_privilege('service_role', 'public._teste_lvc_sr_seq', 'UPDATE')) then
      v_falhas := v_falhas || 'service_role sem privilégios na sequência nova'::text;
    end if;
    if not has_function_privilege('service_role', 'public._teste_lvc_sr_fn()', 'EXECUTE') then
      v_falhas := v_falhas || 'service_role sem EXECUTE na função nova'::text;
    end if;
    if has_table_privilege('anon', 'public._teste_lvc_sr', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_sequence_privilege('anon', 'public._teste_lvc_sr_seq', 'USAGE,SELECT,UPDATE')
       or has_function_privilege('anon', 'public._teste_lvc_sr_fn()', 'EXECUTE') then
      v_falhas := v_falhas || 'anon recebeu privilégios num objeto novo'::text;
    end if;

    if cardinality(v_falhas) > 0 then
      raise exception using errcode = 'LVC01', message = array_to_string(v_falhas, '; ');
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 6; teste := 'como a Edge Function admin-users: o service_role lê e escreve users e team_coaches e lê as vistas';
  begin
    v_falhas := '{}';
    set local role service_role;
    foreach v_sql in array array[
      'select id, role, ativo from public.users limit 1',
      'select count(*) from public.users where username = ''rls_teste_inexistente''',
      'update public.users set ativo = ativo where false',
      'update public.users set role = role where false',
      'select tc.team_id from public.team_coaches tc join public.teams t on t.id = tc.team_id where t.estado <> ''arquivada'' limit 1',
      'delete from public.team_coaches where false',
      'select * from public.teams_alertas limit 1',
      'select * from public.v_historico_atleta limit 1'
    ] loop
      begin
        execute v_sql;
      exception when insufficient_privilege then
        v_falhas := v_falhas || (v_sql || ' → ' || sqlerrm);
      end;
    end loop;
    reset role;

    if cardinality(v_falhas) > 0 then
      raise exception using errcode = 'LVC01', message = array_to_string(v_falhas, '; ');
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 7; teste := 'anon continua sem privilégios em public (tabelas, sequências e funções)';
  begin
    select string_agg(nome, ', ' order by nome) into v_txt
    from (
      select c.relname::text as nome
      from pg_class c
      where c.relnamespace = 'public'::regnamespace
        and ((c.relkind in ('r', 'v', 'm', 'p', 'f')
              and (has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                   or has_any_column_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')))
             or (c.relkind = 'S' and has_sequence_privilege('anon', c.oid, 'USAGE,SELECT,UPDATE')))
      union all
      select p.oid::regprocedure::text
      from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and not exists (select 1 from pg_depend d
                        where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
        and has_function_privilege('anon', p.oid, 'EXECUTE')
    ) s;
    if v_txt is not null then
      raise exception using errcode = 'LVC01', message = 'anon tem privilégios em: ' || v_txt;
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 99;
  teste := 'RESUMO';
  resultado := format('%s/%s passaram', v_passou, v_total);
  detalhe := case when v_passou = v_total then 'tudo certo' else 'ver as linhas ❌ acima' end;
  return next;
end;
$$;

select * from pg_temp.testes_privilegios_service_role();
