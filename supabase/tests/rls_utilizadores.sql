-- =============================================================================
-- Testes RLS e de privilégios da tarefa 2.1 (users, epocas, escaloes, anon)
-- =============================================================================
-- Desde a tarefa 2.2 o cenário usa teams por época e team_coaches: correr depois
-- da migração 20261205100000_equipas_epoca.
-- Como correr: colar o ficheiro TODO no SQL Editor do LVC-dev e carregar em Run
-- (ou: psql "$DEV_DB_URL" -f supabase/tests/rls_utilizadores.sql).
-- Resultado: uma tabela com uma linha por teste (✅ passou / ❌ falhou, com o
-- detalhe do erro) e uma última linha com o resumo.
--
-- Não deixa nada na base de dados: cada teste corre num bloco que termina com
-- um erro propositado (SQLSTATE LVC00), o que desfaz tudo o que o teste criou
-- (contas em auth.users, equipas, épocas, tabelas e funções de teste). As
-- funções auxiliares ficam em pg_temp e desaparecem com a sessão.
--
-- Os papéis são simulados como no PostgREST: set local role authenticated/anon
-- e request.jwt.claims com o "sub" do utilizador.
-- =============================================================================

-- Conta de teste no Auth. O trigger handle_new_user cria a linha em public.users.
create or replace function pg_temp._conta(
  p_id uuid, p_username text, p_app jsonb default '{}', p_user jsonb default '{}'
) returns void language sql as $$
  insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, aud, role)
  values (p_id, p_username || '@lvc.local', p_app, p_user, 'authenticated', 'authenticated');
$$;

-- Cenário base: 2 treinadores na mesma equipa, 1 treinador noutra equipa,
-- 1 coordenador, 1 super_admin e 1 conta inativa (criada sem papel).
create or replace function pg_temp._cenario() returns void language plpgsql as $$
begin
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000000a1', 'rls_teste_treinador_a', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000000a2', 'rls_teste_treinador_b', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000000a3', 'rls_teste_treinador_c', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000000a4', 'rls_teste_coordenador', '{"role":"coordenador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000000a5', 'rls_teste_super_admin', '{"role":"super_admin"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000000a6', 'rls_teste_inativo');

  -- Desde a 2.2: equipas por época (a atual, por omissão) e team_coaches.
  insert into public.teams (id, nome, escalao, estado) values
    ('7e570000-0000-4000-8000-0000000000c1', 'RLS Teste 1', 'juvenis', 'aprovada'),
    ('7e570000-0000-4000-8000-0000000000c2', 'RLS Teste 2', 'iniciados', 'aprovada');

  insert into public.team_coaches (team_id, user_id) values
    ('7e570000-0000-4000-8000-0000000000c1', '7e570000-0000-4000-8000-0000000000a1'),
    ('7e570000-0000-4000-8000-0000000000c1', '7e570000-0000-4000-8000-0000000000a2'),
    ('7e570000-0000-4000-8000-0000000000c2', '7e570000-0000-4000-8000-0000000000a3');
end;
$$;

create or replace function pg_temp.testes_rls_utilizadores()
returns table (n int, teste text, resultado text, detalhe text)
language plpgsql
as $$
declare
  c_ok     constant text := '✅ passou';
  c_falha  constant text := '❌ falhou';
  -- ids do cenário
  v_trein_a constant uuid := '7e570000-0000-4000-8000-0000000000a1';
  v_trein_b constant uuid := '7e570000-0000-4000-8000-0000000000a2';
  v_trein_c constant uuid := '7e570000-0000-4000-8000-0000000000a3';
  v_coord   constant uuid := '7e570000-0000-4000-8000-0000000000a4';
  v_admin   constant uuid := '7e570000-0000-4000-8000-0000000000a5';
  v_inativo constant uuid := '7e570000-0000-4000-8000-0000000000a6';
  v_todos   constant uuid[] := array[
    '7e570000-0000-4000-8000-0000000000a1', '7e570000-0000-4000-8000-0000000000a2',
    '7e570000-0000-4000-8000-0000000000a3', '7e570000-0000-4000-8000-0000000000a4',
    '7e570000-0000-4000-8000-0000000000a5', '7e570000-0000-4000-8000-0000000000a6']::uuid[];
  v_total  int := 0;
  v_passou int := 0;
  v_txt    text;
  v_num    int;
  v_ids    uuid[];
  v_tab    text;
  v_tabelas text[];
  v_falhas text[];
  v_quem   uuid;
  v_ts     timestamp;
  v_rec    record;
begin
  -- ---------------------------------------------------------------------------
  n := 1; teste := 'anon: nenhum privilégio em tabelas, vistas e sequências de public';
  begin
    select string_agg(c.relname, ', ' order by c.relname) into v_txt
    from pg_class c
    join pg_namespace ns on ns.oid = c.relnamespace
    where ns.nspname = 'public'
      and (
        (c.relkind in ('r', 'v', 'm', 'p', 'f')
         and (has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
              or has_any_column_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')))
        or (c.relkind = 'S' and has_sequence_privilege('anon', c.oid, 'USAGE,SELECT,UPDATE'))
      );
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
  n := 2; teste := 'anon: SELECT em todas as tabelas de public e INSERT em epocas dão 42501';
  begin
    select array_agg(c.relname::text order by c.relname) into v_tabelas
    from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
    where ns.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p');
    v_falhas := '{}';

    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
    foreach v_tab in array v_tabelas loop
      begin
        execute format('select 1 from public.%I limit 1', v_tab);
        v_falhas := v_falhas || ('SELECT ' || v_tab);
      exception when insufficient_privilege then null;
      end;
    end loop;
    begin
      insert into public.epocas (nome, data_inicio, data_fim) values ('2099/00', '2099-09-01', '2100-08-31');
      v_falhas := v_falhas || 'INSERT epocas'::text;
    exception when insufficient_privilege then null;
    end;
    reset role;

    if cardinality(v_falhas) > 0 then
      raise exception using errcode = 'LVC01',
        message = 'anon conseguiu: ' || array_to_string(v_falhas, ', ');
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 3; teste := 'anon: sem privilégios numa tabela criada depois da migração (default privileges)';
  begin
    create table public._teste_lvc_privilegios (x int);
    if has_table_privilege('anon', 'public._teste_lvc_privilegios', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
      raise exception using errcode = 'LVC01', message = 'anon recebeu privilégios na tabela nova';
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 4; teste := 'funções de public (existentes e novas): sem EXECUTE para PUBLIC nem anon';
  begin
    -- Função nova, criada agora: testa os default privileges de functions.
    create function public._teste_lvc_funcao() returns int language sql as 'select 1';

    select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text) into v_txt
    from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public'
      and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
      and (has_function_privilege('anon', p.oid, 'EXECUTE')
           or exists (select 1
                      from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                      where a.grantee = 0  -- 0 = PUBLIC
                        and a.privilege_type = 'EXECUTE'));
    if v_txt is not null then
      raise exception using errcode = 'LVC01', message = 'EXECUTE para PUBLIC ou anon em: ' || v_txt;
    end if;

    -- E na prática: anon não chama os helpers de RLS.
    v_falhas := '{}';
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
    begin
      perform public.app_role();
      v_falhas := v_falhas || 'app_role()'::text;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.is_coord();
      v_falhas := v_falhas || 'is_coord()'::text;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public._teste_lvc_funcao();
      v_falhas := v_falhas || '_teste_lvc_funcao()'::text;
    exception when insufficient_privilege then null;
    end;
    reset role;
    if cardinality(v_falhas) > 0 then
      raise exception using errcode = 'LVC01',
        message = 'anon executou: ' || array_to_string(v_falhas, ', ');
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 5; teste := 'treinador: não muda o próprio role nem ativo, não insere nem apaga users';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_trein_a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      update public.users set role = 'coordenador' where id = v_trein_a;
      v_falhas := v_falhas || 'UPDATE role'::text;
    exception when insufficient_privilege then null;
    end;
    begin
      update public.users set ativo = false where id = v_trein_a;
      v_falhas := v_falhas || 'UPDATE ativo'::text;
    exception when insufficient_privilege then null;
    end;
    begin
      insert into public.users (id, email, username, nome, role)
      values (gen_random_uuid(), 'x@lvc.local', 'x', 'X', 'super_admin');
      v_falhas := v_falhas || 'INSERT'::text;
    exception when insufficient_privilege then null;
    end;
    begin
      delete from public.users where id = v_trein_a;
      v_falhas := v_falhas || 'DELETE'::text;
    exception when insufficient_privilege then null;
    end;
    reset role;

    select role into v_txt from public.users where id = v_trein_a;
    if cardinality(v_falhas) > 0 or v_txt <> 'treinador' then
      raise exception using errcode = 'LVC01',
        message = format('o treinador conseguiu: %s (role agora: %s)', array_to_string(v_falhas, ', '), v_txt);
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 6; teste := 'nome: o próprio muda (e atualizado_em avança); o de outro e o de um inativo não';
  begin
    perform pg_temp._cenario();
    -- data antiga escrita sem o trigger, para se ver que o update do treinador a avança
    alter table public.users disable trigger users_tocar_atualizado_em;
    update public.users set atualizado_em = '2000-01-01' where id = v_trein_a;
    alter table public.users enable trigger users_tocar_atualizado_em;

    perform set_config('request.jwt.claims',
      json_build_object('sub', v_trein_a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    update public.users set nome = 'Nome Novo' where id = v_trein_a;
    get diagnostics v_num = row_count;
    if v_num <> 1 then
      raise exception using errcode = 'LVC01', message = format('próprio nome: %s linhas (esperado 1)', v_num);
    end if;
    -- colega da mesma equipa: vê-o, mas não o pode editar
    update public.users set nome = 'Intruso' where id = v_trein_b;
    get diagnostics v_num = row_count;
    if v_num <> 0 then
      raise exception using errcode = 'LVC01', message = 'o treinador mudou o nome de um colega';
    end if;
    reset role;

    select atualizado_em into v_ts from public.users where id = v_trein_a;
    if v_ts <= '2000-01-01' then
      raise exception using errcode = 'LVC01', message = 'atualizado_em não foi atualizado';
    end if;

    perform set_config('request.jwt.claims',
      json_build_object('sub', v_inativo, 'role', 'authenticated')::text, true);
    set local role authenticated;
    update public.users set nome = 'Inativo Mudou' where id = v_inativo;
    get diagnostics v_num = row_count;
    reset role;
    if v_num <> 0 then
      raise exception using errcode = 'LVC01', message = 'uma conta inativa mudou o próprio nome';
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 7; teste := 'coordenador e super_admin: não mudam role (nem o próprio) nem apagam users';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    foreach v_quem in array array[v_coord, v_admin] loop
      perform set_config('request.jwt.claims',
        json_build_object('sub', v_quem, 'role', 'authenticated')::text, true);
      set local role authenticated;
      begin
        update public.users set role = 'super_admin' where id = v_trein_a;
        v_falhas := v_falhas || ('UPDATE role de outro por ' || v_quem);
      exception when insufficient_privilege then null;
      end;
      begin
        update public.users set role = 'treinador' where id = v_quem;
        v_falhas := v_falhas || ('UPDATE do próprio role por ' || v_quem);
      exception when insufficient_privilege then null;
      end;
      begin
        delete from public.users where id = v_trein_a;
        v_falhas := v_falhas || ('DELETE por ' || v_quem);
      exception when insufficient_privilege then null;
      end;
      reset role;
    end loop;
    if cardinality(v_falhas) > 0 then
      raise exception using errcode = 'LVC01', message = array_to_string(v_falhas, ', ');
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 8; teste := 'users visíveis: treinador vê-se a si e ao colega; coordenador vê todos; inativo só a si';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    for v_rec in
      select * from (values
        (v_trein_a, array[v_trein_a, v_trein_b]),
        (v_coord,   v_todos),
        (v_admin,   v_todos),
        (v_inativo, array[v_inativo])
      ) as t(quem, esperado)
    loop
      perform set_config('request.jwt.claims',
        json_build_object('sub', v_rec.quem, 'role', 'authenticated')::text, true);
      set local role authenticated;
      select coalesce(array_agg(id order by id), '{}') into v_ids
      from public.users where id = any(v_todos);
      reset role;
      if v_ids is distinct from (select array_agg(x order by x) from unnest(v_rec.esperado) x) then
        v_falhas := v_falhas || format('%s vê %s', v_rec.quem, v_ids);
      end if;
    end loop;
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
  n := 9; teste := 'handle_new_user: papel só de app_metadata; sem papel válido fica treinador inativo';
  begin
    perform pg_temp._conta('7e570000-0000-4000-8000-0000000000b1', 'rls_teste_sem_papel');
    perform pg_temp._conta('7e570000-0000-4000-8000-0000000000b2', 'RLS_Teste_Coord_Meta',
                           '{"role":"coordenador","nome":"Coordenadora Teste"}');
    perform pg_temp._conta('7e570000-0000-4000-8000-0000000000b3', 'rls_teste_user_meta',
                           '{}', '{"role":"super_admin"}');
    perform pg_temp._conta('7e570000-0000-4000-8000-0000000000b4', 'rls_teste_jogador',
                           '{"role":"jogador"}');

    select string_agg(format('%s=%s/%s/%s/%s', u.username, u.role, u.ativo::text, u.nome, u.email), '; ' order by u.username)
      into v_txt
    from public.users u
    where u.id in ('7e570000-0000-4000-8000-0000000000b1', '7e570000-0000-4000-8000-0000000000b2',
                   '7e570000-0000-4000-8000-0000000000b3', '7e570000-0000-4000-8000-0000000000b4');

    if v_txt is distinct from
       'rls_teste_coord_meta=coordenador/true/Coordenadora Teste/rls_teste_coord_meta@lvc.local; '
       || 'rls_teste_jogador=treinador/false/rls_teste_jogador/rls_teste_jogador@lvc.local; '
       || 'rls_teste_sem_papel=treinador/false/rls_teste_sem_papel/rls_teste_sem_papel@lvc.local; '
       || 'rls_teste_user_meta=treinador/false/rls_teste_user_meta/rls_teste_user_meta@lvc.local'
    then
      raise exception using errcode = 'LVC01', message = 'perfis criados: ' || coalesce(v_txt, '(nenhum)');
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 10; teste := 'epocas: treinador lê mas não escreve; coordenador gere; autoria pelo trigger; 1 só atual';
  begin
    perform pg_temp._cenario();

    perform set_config('request.jwt.claims',
      json_build_object('sub', v_trein_a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into v_num from public.epocas;
    if v_num = 0 then
      raise exception using errcode = 'LVC01', message = 'o treinador não vê nenhuma época';
    end if;
    begin
      insert into public.epocas (nome, data_inicio, data_fim) values ('2098/99', '2098-09-01', '2099-08-31');
      raise exception using errcode = 'LVC01', message = 'o treinador criou uma época';
    exception when insufficient_privilege then null;
    end;
    update public.epocas set nome = '2000/01' where atual;
    get diagnostics v_num = row_count;
    if v_num <> 0 then
      raise exception using errcode = 'LVC01', message = 'o treinador alterou uma época';
    end if;

    -- coordenador: cria uma época tentando falsificar a autoria
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_coord, 'role', 'authenticated')::text, true);
    insert into public.epocas (nome, data_inicio, data_fim, criado_por, criado_em)
    values ('2098/99', '2098-09-01', '2099-08-31', v_trein_a, '2000-01-01');
    update public.epocas set data_fim = '2099-07-31' where nome = '2098/99';
    reset role;

    select format('%s/%s/%s', (criado_por = v_coord)::text, (criado_em > '2001-01-01')::text,
                  (atualizado_por = v_coord)::text)
      into v_txt from public.epocas where nome = '2098/99';
    if v_txt <> 'true/true/true' then
      raise exception using errcode = 'LVC01',
        message = 'autoria errada (criado_por/criado_em/atualizado_por certos?): ' || v_txt;
    end if;

    begin
      update public.epocas set atual = true where nome = '2098/99';
      raise exception using errcode = 'LVC01', message = 'ficaram duas épocas atuais';
    exception when unique_violation then null;
    end;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 11; teste := 'escaloes: 9 escalões; nenhum utilizador autenticado (nem coordenador) escreve';
  begin
    perform pg_temp._cenario();
    select count(*) into v_num from public.escaloes;
    if v_num <> 9 then
      raise exception using errcode = 'LVC01', message = format('%s escalões (esperado 9)', v_num);
    end if;
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_coord, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into v_num from public.escaloes;
    if v_num <> 9 then
      raise exception using errcode = 'LVC01', message = format('o coordenador vê %s escalões', v_num);
    end if;
    begin
      insert into public.escaloes values ('x', 'X', 99);
      raise exception using errcode = 'LVC01', message = 'o coordenador inseriu um escalão';
    exception when insufficient_privilege then null;
    end;
    begin
      delete from public.escaloes;
      raise exception using errcode = 'LVC01', message = 'o coordenador apagou escalões';
    exception when insufficient_privilege then null;
    end;
    reset role;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  -- (user_teams saiu na 2.2; os dados de team_coaches são testados em rls_equipas.sql)
  n := 12; teste := 'dados migrados: só os 3 papéis, época atual 2026/27';
  begin
    v_falhas := '{}';
    select string_agg(distinct role, ', ') into v_txt
    from public.users where role not in ('super_admin', 'coordenador', 'treinador');
    if v_txt is not null then v_falhas := v_falhas || ('users.role: ' || v_txt); end if;

    select string_agg(format('%s (%s a %s)', nome, data_inicio, data_fim), ', ') into v_txt
    from public.epocas where atual;
    if v_txt is distinct from '2026/27 (2026-09-01 a 2027-08-31)' then
      v_falhas := v_falhas || ('época atual: ' || coalesce(v_txt, '(nenhuma)'));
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
  -- Ordem real do Auth (adminUserCreate, usado pela Edge Function admin-users):
  -- INSERT em auth.users só com o app_metadata por omissão e, na mesma
  -- transação, um UPDATE de raw_app_meta_data com o do pedido. O trigger corre
  -- só no INSERT: a linha fica treinador inativo com nome = username, e é a
  -- admin-users que define o perfil a seguir.
  n := 13; teste := 'handle_new_user com a ordem do Auth (app_metadata depois do INSERT): treinador inativo; o perfil é definido à parte';
  begin
    insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, aud, role)
    values ('7e570000-0000-4000-8000-0000000000b5', 'rls_teste_auth_api@lvc.local',
            '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated');
    update auth.users
    set raw_app_meta_data = raw_app_meta_data || '{"role":"coordenador","nome":"Pela API"}'
    where id = '7e570000-0000-4000-8000-0000000000b5';

    select format('%s/%s/%s', u.role, u.ativo::text, u.nome) into v_txt
    from public.users u where u.id = '7e570000-0000-4000-8000-0000000000b5';
    if v_txt is distinct from 'treinador/false/rls_teste_auth_api' then
      raise exception using errcode = 'LVC01',
        message = 'depois do UPDATE do app_metadata a linha devia continuar treinador inativo: ' || coalesce(v_txt, '(sem linha)');
    end if;

    -- O que a admin-users faz a seguir (passo definir_perfil).
    update public.users set role = 'coordenador', nome = 'Pela API', ativo = true
    where id = '7e570000-0000-4000-8000-0000000000b5';
    select format('%s/%s/%s', u.role, u.ativo::text, u.nome) into v_txt
    from public.users u where u.id = '7e570000-0000-4000-8000-0000000000b5';
    if v_txt is distinct from 'coordenador/true/Pela API' then
      raise exception using errcode = 'LVC01', message = 'perfil depois de definido: ' || coalesce(v_txt, '(sem linha)');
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

select * from pg_temp.testes_rls_utilizadores();
