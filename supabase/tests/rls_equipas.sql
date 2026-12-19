-- =============================================================================
-- Testes RLS e de triggers da tarefa 2.2 (teams por época, team_coaches,
-- estados, teams_alertas, events e attendances), mais o teste 18 da tarefa 3.1
-- (ecrã "Equipas" do coordenador) e o 19 da 3.2 (treinadores de cada equipa),
-- ambos sem migração, e os 20 a 23 da 3.3 (recusa de propostas; precisam da
-- migração 20261209100000_recusa_propostas)
-- =============================================================================
-- Como correr: colar o ficheiro TODO no SQL Editor do LVC-dev e carregar em Run
-- (ou: psql "$DEV_DB_URL" -f supabase/tests/rls_equipas.sql), depois de aplicar
-- a migração 20261205100000_equipas_epoca (desde a 2.3 o cenário usa
-- athlete_teams: correr depois da 20261206100000).
-- Resultado: uma tabela com uma linha por teste (✅ passou / ❌ falhou, com o
-- detalhe do erro) e uma última linha com o resumo.
--
-- Não deixa nada na base de dados: cada teste corre num bloco que termina com
-- um erro propositado (SQLSTATE LVC00), o que desfaz tudo o que o teste criou.
-- As funções auxiliares ficam em pg_temp e desaparecem com a sessão.
--
-- Os papéis são simulados como no PostgREST: set local role authenticated e
-- request.jwt.claims com o "sub" do utilizador. pg_temp._como só pode ser
-- chamada como postgres (fazer "reset role" antes de mudar de utilizador).
-- =============================================================================

-- Conta de teste no Auth (mesma assinatura que em rls_utilizadores.sql, para os
-- dois ficheiros poderem correr na mesma sessão).
create or replace function pg_temp._conta(
  p_id uuid, p_username text, p_app jsonb default '{}', p_user jsonb default '{}'
) returns void language sql as $$
  insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, aud, role)
  values (p_id, p_username || '@lvc.local', p_app, p_user, 'authenticated', 'authenticated');
$$;

-- Passa a agir como o utilizador p_id (até ao próximo "reset role").
create or replace function pg_temp._como(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Cenário (criado como postgres, sem as regras de cliente):
--   treinadores A, B, C e D; coordenador; super_admin; conta inativa.
--   época antiga 1990/91 (não atual).
--   E1 (época atual, juvenis):   A e B           -> ativa
--   E2 (época atual, iniciados): C               -> aprovada
--   E3 (época 1990/91, minis):   A               -> ativa
--   um evento e uma atleta em E1 e em E2.
create or replace function pg_temp._cenario() returns void language plpgsql as $$
begin
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000002a1', 'rls_teste_eq_treinador_a', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000002a2', 'rls_teste_eq_treinador_b', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000002a3', 'rls_teste_eq_treinador_c', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000002a7', 'rls_teste_eq_treinador_d', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000002a4', 'rls_teste_eq_coordenador', '{"role":"coordenador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000002a5', 'rls_teste_eq_super_admin', '{"role":"super_admin"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000002a6', 'rls_teste_eq_inativo');

  insert into public.epocas (id, nome, data_inicio, data_fim)
  values ('7e570000-0000-4000-8000-0000000002d1', '1990/91', '1990-09-01', '1991-08-31');

  insert into public.teams (id, nome, escalao, estado, epoca_id) values
    ('7e570000-0000-4000-8000-0000000002c1', 'RLS Eq 1', 'juvenis', 'aprovada', null),
    ('7e570000-0000-4000-8000-0000000002c2', 'RLS Eq 2', 'iniciados', 'aprovada', null),
    ('7e570000-0000-4000-8000-0000000002c3', 'RLS Eq Antiga', 'minis', 'ativa',
     '7e570000-0000-4000-8000-0000000002d1');

  insert into public.team_coaches (team_id, user_id) values
    ('7e570000-0000-4000-8000-0000000002c1', '7e570000-0000-4000-8000-0000000002a1'),
    ('7e570000-0000-4000-8000-0000000002c1', '7e570000-0000-4000-8000-0000000002a2'),
    ('7e570000-0000-4000-8000-0000000002c2', '7e570000-0000-4000-8000-0000000002a3'),
    ('7e570000-0000-4000-8000-0000000002c3', '7e570000-0000-4000-8000-0000000002a1');

  insert into public.events (id, team_id, tipo, data, hora, local) values
    ('7e570000-0000-4000-8000-0000000002e1', '7e570000-0000-4000-8000-0000000002c1', 'treino', current_date, '18:00', 'RLS'),
    ('7e570000-0000-4000-8000-0000000002e2', '7e570000-0000-4000-8000-0000000002c2', 'treino', current_date, '18:00', 'RLS');

  -- Desde a 2.3: a atleta é a pessoa e a equipa vem da inscrição.
  insert into public.athletes (id, nome) values
    ('7e570000-0000-4000-8000-0000000002b1', 'RLS Atleta 1'),
    ('7e570000-0000-4000-8000-0000000002b2', 'RLS Atleta 2');
  insert into public.athlete_teams (athlete_id, team_id, numero) values
    ('7e570000-0000-4000-8000-0000000002b1', '7e570000-0000-4000-8000-0000000002c1', 901),
    ('7e570000-0000-4000-8000-0000000002b2', '7e570000-0000-4000-8000-0000000002c2', 902);
end;
$$;

create or replace function pg_temp.testes_rls_equipas()
returns table (n int, teste text, resultado text, detalhe text)
language plpgsql
as $$
declare
  c_ok     constant text := '✅ passou';
  c_falha  constant text := '❌ falhou';
  v_a      constant uuid := '7e570000-0000-4000-8000-0000000002a1';
  v_b      constant uuid := '7e570000-0000-4000-8000-0000000002a2';
  v_c      constant uuid := '7e570000-0000-4000-8000-0000000002a3';
  v_d      constant uuid := '7e570000-0000-4000-8000-0000000002a7';
  v_coord  constant uuid := '7e570000-0000-4000-8000-0000000002a4';
  v_admin  constant uuid := '7e570000-0000-4000-8000-0000000002a5';
  v_inativo constant uuid := '7e570000-0000-4000-8000-0000000002a6';
  v_e1     constant uuid := '7e570000-0000-4000-8000-0000000002c1';
  v_e2     constant uuid := '7e570000-0000-4000-8000-0000000002c2';
  v_e3     constant uuid := '7e570000-0000-4000-8000-0000000002c3';
  v_ep_antiga constant uuid := '7e570000-0000-4000-8000-0000000002d1';
  v_ev1    constant uuid := '7e570000-0000-4000-8000-0000000002e1';
  v_ev2    constant uuid := '7e570000-0000-4000-8000-0000000002e2';
  v_at1    constant uuid := '7e570000-0000-4000-8000-0000000002b1';
  v_at2    constant uuid := '7e570000-0000-4000-8000-0000000002b2';
  v_equipas constant uuid[] := array['7e570000-0000-4000-8000-0000000002c1',
    '7e570000-0000-4000-8000-0000000002c2', '7e570000-0000-4000-8000-0000000002c3']::uuid[];
  v_total  int := 0;
  v_passou int := 0;
  v_txt    text;
  v_num    int;
  v_id     uuid;
  v_ids    uuid[];
  v_falhas text[];
  v_rec    record;
begin
  -- ---------------------------------------------------------------------------
  n := 1; teste := 'esquema: user_teams não existe; teams sem name/ativo; anon sem acesso a team_coaches e teams_alertas';
  begin
    v_falhas := '{}';
    if to_regclass('public.user_teams') is not null then
      v_falhas := v_falhas || 'user_teams ainda existe'::text;
    end if;
    select string_agg(column_name, ', ') into v_txt
    from information_schema.columns
    where table_schema = 'public' and table_name = 'teams' and column_name in ('name', 'ativo');
    if v_txt is not null then v_falhas := v_falhas || ('teams ainda tem: ' || v_txt); end if;
    if has_table_privilege('anon', 'public.team_coaches', 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('anon', 'public.teams_alertas', 'SELECT') then
      v_falhas := v_falhas || 'anon tem privilégios em team_coaches ou teams_alertas'::text;
    end if;
    if has_table_privilege('authenticated', 'public.team_coaches', 'UPDATE') then
      v_falhas := v_falhas || 'authenticated tem UPDATE em team_coaches'::text;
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
  n := 2; teste := 'dados migrados: equipas com época, estado e escalão válidos; ≤ 2 treinadores; ligações de treinador passaram';
  begin
    v_falhas := '{}';
    select string_agg(nome, ', ') into v_txt
    from public.teams t
    where (select count(*) from public.team_coaches tc where tc.team_id = t.id) > 2;
    if v_txt is not null then v_falhas := v_falhas || ('mais de 2 treinadores: ' || v_txt); end if;

    select string_agg(nome, ', ') into v_txt
    from public.teams
    where estado = 'ativa' and ativada_em is null
       or estado in ('aprovada', 'ativa') and aprovada_em is null;
    if v_txt is not null then v_falhas := v_falhas || ('datas de aprovação/ativação em falta: ' || v_txt); end if;

    -- Só enquanto existir a cópia de segurança da migração.
    if to_regclass('migracao_2_2.user_teams') is not null then
      execute $q$
        select string_agg(format('%s/%s', b.team_id, b.user_id), ', ')
        from migracao_2_2.user_teams b
        join public.users u on u.id = b.user_id
        join public.teams t on t.id = b.team_id
        where b.role = 'treinador' and u.ativo and u.role in ('treinador', 'coordenador')
          and t.estado <> 'arquivada'
          and not exists (select 1 from public.team_coaches tc
                          where tc.team_id = b.team_id and tc.user_id = b.user_id)
      $q$ into v_txt;
      if v_txt is not null then v_falhas := v_falhas || ('ligações que não passaram: ' || v_txt); end if;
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
  n := 3; teste := 'cenário: aprovada + 2 treinadores = ativa; com 1 fica aprovada';
  begin
    perform pg_temp._cenario();
    select string_agg(format('%s=%s', nome, estado), ', ' order by nome) into v_txt
    from public.teams where id = any(v_equipas);
    if v_txt is distinct from 'RLS Eq 1=ativa, RLS Eq 2=aprovada, RLS Eq Antiga=ativa' then
      raise exception using errcode = 'LVC01', message = 'estados: ' || coalesce(v_txt, '(nenhum)');
    end if;
    if (select ativada_em from public.teams where id = v_e1) is null then
      raise exception using errcode = 'LVC01', message = 'E1 ativa sem ativada_em';
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 4; teste := 'visibilidade de teams: treinador só as suas; coordenador e super_admin todas; inativo nenhuma';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    for v_rec in
      select * from (values
        (v_a,       array[v_e1, v_e3]),
        (v_b,       array[v_e1]),
        (v_c,       array[v_e2]),
        (v_d,       '{}'::uuid[]),
        (v_coord,   v_equipas),
        (v_admin,   v_equipas),
        (v_inativo, '{}'::uuid[])
      ) as t(quem, esperado)
    loop
      perform pg_temp._como(v_rec.quem);
      select coalesce(array_agg(id order by id), '{}') into v_ids
      from public.teams where id = any(v_equipas);
      reset role;
      if v_ids is distinct from coalesce((select array_agg(x order by x) from unnest(v_rec.esperado) x), '{}') then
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
  n := 5; teste := 'proposta do treinador: fica pendente, proposta por ele, na época atual e com ele como treinador';
  begin
    perform pg_temp._cenario();
    perform pg_temp._como(v_a);
    -- tenta falsificar estado, proponente, aprovação e autoria
    insert into public.teams (nome, escalao, estado, proposta_por, aprovada_por, aprovada_em, ativada_em, criado_por)
    values ('RLS Proposta', 'minis', 'ativa', v_c, v_coord, '2000-01-01', '2000-01-01', v_c)
    returning id into v_id;
    -- o proponente vê a proposta e a própria linha em team_coaches
    select count(*) into v_num from public.team_coaches where team_id = v_id and user_id = v_a;
    reset role;

    select format('%s/%s/%s/%s/%s/%s', estado, proposta_por = v_a, aprovada_por is null,
                  aprovada_em is null and ativada_em is null, criado_por = v_a,
                  epoca_id = (select id from public.epocas where atual))
      into v_txt from public.teams where id = v_id;
    if v_txt is distinct from 'pendente/t/t/t/t/t' or v_num <> 1 then
      raise exception using errcode = 'LVC01',
        message = format('estado/proposta_por/aprovada_por nulo/datas nulas/criado_por/época atual = %s; treinador associado: %s', v_txt, v_num);
    end if;

    -- proposta para uma época que já acabou
    perform pg_temp._como(v_a);
    begin
      insert into public.teams (nome, escalao, epoca_id) values ('RLS Proposta Antiga', 'minis', v_ep_antiga);
      raise exception using errcode = 'LVC01', message = 'o treinador propôs uma equipa numa época que já acabou';
    exception when raise_exception then null;
    end;
    reset role;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 6; teste := 'treinador: edita a sua proposta pendente; não a aprova; não edita outras equipas; não apaga';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    insert into public.teams (nome, escalao) values ('RLS Proposta', 'minis') returning id into v_id;

    update public.teams set nome = 'RLS Proposta Editada', descricao = 'x' where id = v_id;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || format('editar a proposta: %s linhas', v_num); end if;

    begin
      update public.teams set estado = 'aprovada' where id = v_id;
      v_falhas := v_falhas || 'aprovou a própria proposta'::text;
    exception when raise_exception then
      if sqlerrm not like 'Só o coordenador%' then v_falhas := v_falhas || ('erro inesperado: ' || sqlerrm); end if;
    end;

    update public.teams set nome = 'Intruso' where id in (v_e1, v_e2, v_e3);
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || format('editou %s equipas que não são propostas pendentes dele', v_num); end if;

    delete from public.teams where id in (v_id, v_e1);
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || format('apagou %s equipas', v_num); end if;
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
  n := 7; teste := 'team_coaches: treinador lê só as linhas das suas equipas; não insere nem apaga';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    select string_agg(format('%s:%s', t.nome, u.username), ', ' order by t.nome, u.username) into v_txt
    from public.team_coaches tc
    join public.teams t on t.id = tc.team_id
    join public.users u on u.id = tc.user_id
    where tc.team_id = any(v_equipas);
    if v_txt is distinct from 'RLS Eq 1:rls_teste_eq_treinador_a, RLS Eq 1:rls_teste_eq_treinador_b, RLS Eq Antiga:rls_teste_eq_treinador_a' then
      v_falhas := v_falhas || ('vê: ' || coalesce(v_txt, '(nada)'));
    end if;
    begin
      insert into public.team_coaches (team_id, user_id) values (v_e2, v_a);
      v_falhas := v_falhas || 'inseriu em team_coaches'::text;
    exception when insufficient_privilege then null;
    end;
    delete from public.team_coaches where team_id = v_e1;
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || format('apagou %s linhas de team_coaches', v_num); end if;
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
  n := 8; teste := 'coordenador aprova com 1 treinador: aprovada; ao juntar o 2.º: ativa';
  begin
    perform pg_temp._cenario();
    perform pg_temp._como(v_c);
    insert into public.teams (nome, escalao) values ('RLS Proposta C', 'minis') returning id into v_id;
    reset role;

    perform pg_temp._como(v_coord);
    update public.teams set estado = 'aprovada', aprovada_por = v_a where id = v_id;
    reset role;
    select format('%s/%s/%s', estado, aprovada_por = v_coord, aprovada_em is not null)
      into v_txt from public.teams where id = v_id;
    if v_txt is distinct from 'aprovada/t/t' then
      raise exception using errcode = 'LVC01', message = 'depois de aprovar (estado/aprovada_por/aprovada_em): ' || v_txt;
    end if;

    perform pg_temp._como(v_coord);
    insert into public.team_coaches (team_id, user_id) values (v_id, v_d);
    reset role;
    select format('%s/%s', estado, ativada_em is not null) into v_txt from public.teams where id = v_id;
    if v_txt is distinct from 'ativa/t' then
      raise exception using errcode = 'LVC01', message = 'depois do 2.º treinador (estado/ativada_em): ' || v_txt;
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 9; teste := 'proposta que já tem 2 treinadores fica pendente e passa a ativa logo na aprovação';
  begin
    perform pg_temp._cenario();
    perform pg_temp._como(v_c);
    insert into public.teams (nome, escalao) values ('RLS Proposta C', 'minis') returning id into v_id;
    reset role;

    perform pg_temp._como(v_coord);
    insert into public.team_coaches (team_id, user_id) values (v_id, v_d);
    reset role;
    select estado into v_txt from public.teams where id = v_id;
    if v_txt <> 'pendente' then
      raise exception using errcode = 'LVC01', message = 'com 2 treinadores e sem aprovação ficou ' || v_txt;
    end if;

    perform pg_temp._como(v_coord);
    update public.teams set estado = 'aprovada' where id = v_id;
    reset role;
    select format('%s/%s/%s', estado, aprovada_por = v_coord, ativada_em is not null)
      into v_txt from public.teams where id = v_id;
    if v_txt is distinct from 'ativa/t/t' then
      raise exception using errcode = 'LVC01', message = 'depois de aprovar (estado/aprovada_por/ativada_em): ' || v_txt;
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 10; teste := '3.º treinador rejeitado (pelo coordenador e mesmo como postgres)';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    perform pg_temp._como(v_coord);
    begin
      insert into public.team_coaches (team_id, user_id) values (v_e1, v_d);
      v_falhas := v_falhas || 'coordenador juntou um 3.º treinador'::text;
    exception when raise_exception then
      if sqlerrm not like '%2 treinadores%' then v_falhas := v_falhas || ('erro inesperado: ' || sqlerrm); end if;
    end;
    reset role;
    begin
      insert into public.team_coaches (team_id, user_id) values (v_e1, v_d);
      v_falhas := v_falhas || 'postgres juntou um 3.º treinador'::text;
    exception when raise_exception then null;
    end;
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
  n := 11; teste := 'só treinadores e coordenadores ativos treinam; nunca numa equipa arquivada';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    perform pg_temp._como(v_coord);
    foreach v_id in array array[v_admin, v_inativo] loop
      begin
        insert into public.team_coaches (team_id, user_id) values (v_e2, v_id);
        v_falhas := v_falhas || format('aceitou %s como treinador', v_id);
      exception when raise_exception then null;
      end;
    end loop;
    -- um coordenador pode treinar (e completa a equipa: fica ativa)
    insert into public.team_coaches (team_id, user_id) values (v_e2, v_coord);
    select estado into v_txt from public.teams where id = v_e2;
    if v_txt <> 'ativa' then v_falhas := v_falhas || ('E2 com o coordenador ficou ' || v_txt); end if;
    -- equipa arquivada
    delete from public.team_coaches where team_id = v_e2 and user_id = v_coord;
    update public.teams set estado = 'arquivada' where id = v_e2;
    begin
      insert into public.team_coaches (team_id, user_id) values (v_e2, v_d);
      v_falhas := v_falhas || 'associou um treinador a uma equipa arquivada'::text;
    exception when raise_exception then null;
    end;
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
  n := 12; teste := 'saída de um treinador: a equipa continua ativa e aparece em teams_alertas (só para o coordenador)';
  begin
    perform pg_temp._cenario();
    perform pg_temp._como(v_coord);
    delete from public.team_coaches where team_id = v_e1 and user_id = v_b;
    select estado into v_txt from public.teams where id = v_e1;
    if v_txt <> 'ativa' then
      raise exception using errcode = 'LVC01', message = 'E1 com 1 treinador ficou ' || v_txt;
    end if;
    select n_treinadores into v_num from public.teams_alertas where team_id = v_e1;
    if v_num is distinct from 1 then
      raise exception using errcode = 'LVC01', message = format('teams_alertas para E1: %s (esperado 1 treinador)', v_num);
    end if;
    -- E2 (aprovada, não ativa) não é alerta
    if exists (select 1 from public.teams_alertas where team_id = v_e2) then
      raise exception using errcode = 'LVC01', message = 'E2 (aprovada) aparece em teams_alertas';
    end if;
    reset role;

    perform pg_temp._como(v_a);
    select count(*) into v_num from public.teams_alertas;
    reset role;
    if v_num <> 0 then
      raise exception using errcode = 'LVC01', message = format('o treinador vê %s alertas', v_num);
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 13; teste := 'estados: ninguém põe ativa à mão; transições inválidas e mudança de época rejeitadas';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    perform pg_temp._como(v_coord);
    begin
      update public.teams set estado = 'ativa' where id = v_e2;
      v_falhas := v_falhas || 'aprovada -> ativa à mão'::text;
    exception when raise_exception then null;
    end;
    begin
      update public.teams set estado = 'pendente' where id = v_e1;
      v_falhas := v_falhas || 'ativa -> pendente'::text;
    exception when raise_exception then null;
    end;
    begin
      insert into public.teams (nome, escalao, estado) values ('RLS Ativa Direta', 'minis', 'ativa');
      v_falhas := v_falhas || 'coordenador inseriu uma equipa ativa'::text;
    exception when raise_exception then null;
    end;
    begin
      update public.teams set epoca_id = v_ep_antiga where id = v_e1;
      v_falhas := v_falhas || 'mudou a época de uma equipa'::text;
    exception when raise_exception then null;
    end;
    -- arquivar e desarquivar: com 2 treinadores volta logo a ativa
    update public.teams set estado = 'arquivada' where id = v_e1;
    update public.teams set estado = 'aprovada' where id = v_e1;
    select estado into v_txt from public.teams where id = v_e1;
    if v_txt <> 'ativa' then v_falhas := v_falhas || ('E1 desarquivada ficou ' || v_txt); end if;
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
  n := 14; teste := 'equipa criada pelo coordenador: aprovada por ele, sem proponente nem treinadores automáticos';
  begin
    perform pg_temp._cenario();
    perform pg_temp._como(v_coord);
    insert into public.teams (nome, escalao, estado, proposta_por)
    values ('RLS Coord', 'infantis', 'aprovada', v_a) returning id into v_id;
    reset role;
    select format('%s/%s/%s/%s', estado, proposta_por is null, aprovada_por = v_coord,
                  (select count(*) from public.team_coaches where team_id = v_id))
      into v_txt from public.teams where id = v_id;
    if v_txt is distinct from 'aprovada/t/t/0' then
      raise exception using errcode = 'LVC01',
        message = 'estado/proposta_por nulo/aprovada_por/n.º treinadores = ' || v_txt;
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 15; teste := 'escalão fora da lista rejeitado; nome único por época (repetível noutra época)';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    begin
      insert into public.teams (nome, escalao) values ('RLS Escalão Mau', 'Juvenis');
      v_falhas := v_falhas || 'aceitou o escalão "Juvenis" (texto em vez do código)'::text;
    exception when foreign_key_violation then null;
    end;
    begin
      insert into public.teams (nome, escalao) values ('RLS Eq 1', 'minis');
      v_falhas := v_falhas || 'aceitou um nome repetido na mesma época'::text;
    exception when unique_violation then null;
    end;
    insert into public.teams (nome, escalao, epoca_id) values ('RLS Eq 1', 'minis', v_ep_antiga);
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
  n := 16; teste := 'autoria de teams e team_coaches pelo trigger, nunca pelo cliente';
  begin
    perform pg_temp._cenario();
    perform pg_temp._como(v_coord);
    update public.teams
    set descricao = 'editada', criado_por = v_a, criado_em = '2000-01-01', atualizado_por = v_a
    where id = v_e2;
    insert into public.team_coaches (team_id, user_id, criado_por, criado_em)
    values (v_e2, v_d, v_a, '2000-01-01');
    reset role;
    select format('%s/%s/%s', criado_por is null, criado_em > '2001-01-01', atualizado_por = v_coord)
      into v_txt from public.teams where id = v_e2;
    if v_txt is distinct from 't/t/t' then
      raise exception using errcode = 'LVC01',
        message = 'teams (criado_por intacto/criado_em intacto/atualizado_por): ' || v_txt;
    end if;
    select format('%s/%s', criado_por = v_coord, criado_em > '2001-01-01')
      into v_txt from public.team_coaches where team_id = v_e2 and user_id = v_d;
    if v_txt is distinct from 't/t' then
      raise exception using errcode = 'LVC01', message = 'team_coaches (criado_por/criado_em): ' || v_txt;
    end if;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 17; teste := 'events e attendances: treinador só nas suas equipas; coordenador em todas';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    select coalesce(array_agg(id order by id), '{}') into v_ids from public.events where id in (v_ev1, v_ev2);
    if v_ids is distinct from array[v_ev1] then v_falhas := v_falhas || format('A vê os eventos %s', v_ids); end if;
    insert into public.attendances (event_id, athlete_id, status) values (v_ev1, v_at1, 'confirmado');
    begin
      insert into public.attendances (event_id, athlete_id, status) values (v_ev2, v_at2, 'confirmado');
      v_falhas := v_falhas || 'A marcou presença noutra equipa'::text;
    exception when insufficient_privilege then null;
    end;
    reset role;

    perform pg_temp._como(v_coord);
    select count(*) into v_num from public.events where id in (v_ev1, v_ev2);
    if v_num <> 2 then v_falhas := v_falhas || format('o coordenador vê %s eventos', v_num); end if;
    insert into public.attendances (event_id, athlete_id, status) values (v_ev2, v_at2, 'confirmado');
    select count(*) into v_num from public.attendances where event_id in (v_ev1, v_ev2);
    if v_num <> 2 then v_falhas := v_falhas || format('o coordenador vê %s presenças', v_num); end if;
    reset role;

    perform pg_temp._como(v_c);
    select count(*) into v_num from public.attendances where event_id in (v_ev1, v_ev2);
    reset role;
    if v_num <> 1 then v_falhas := v_falhas || format('C vê %s presenças (esperado 1)', v_num); end if;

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
  -- Tarefa 3.1 (ecrã "Equipas" do coordenador): sem migração; confirma as
  -- regras de que o ecrã depende.
  n := 18; teste := 'ecrã Equipas: coordenador edita e arquiva; treinador não edita equipas aprovadas ou ativas; arquivar tira os contactos do EE ao treinador';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    insert into public.athlete_contacts (athlete_id, ee_nome, ee_telefone)
    values (v_at1, 'RLS EE 1', '900000018');

    -- coordenador edita nome, escalão e descrição de uma equipa ativa: o estado não muda
    perform pg_temp._como(v_coord);
    update public.teams set nome = 'RLS Eq 1 Editada', escalao = 'juniores', descricao = 'nova'
    where id = v_e1;
    get diagnostics v_num = row_count;
    reset role;
    select format('%s/%s/%s/%s', nome, escalao, descricao, estado) into v_txt
    from public.teams where id = v_e1;
    if v_num <> 1 or v_txt is distinct from 'RLS Eq 1 Editada/juniores/nova/ativa' then
      v_falhas := v_falhas || format('edição do coordenador: %s linha(s), %s', v_num, v_txt);
    end if;

    -- treinador A (E1, ativa) e C (E2, aprovada) não editam as suas equipas
    perform pg_temp._como(v_a);
    update public.teams set nome = 'RLS Treinador A' where id = v_e1;
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || 'treinador editou a sua equipa ativa'::text; end if;
    reset role;
    perform pg_temp._como(v_c);
    update public.teams set descricao = 'RLS Treinador C' where id = v_e2;
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || 'treinador editou a sua equipa aprovada'::text; end if;
    reset role;

    -- antes de arquivar: A vê o contacto do EE da atleta de E1
    perform pg_temp._como(v_a);
    select count(*) into v_num from public.athlete_contacts where athlete_id = v_at1;
    reset role;
    if v_num <> 1 then v_falhas := v_falhas || format('antes de arquivar, A vê %s contactos', v_num); end if;

    -- coordenador arquiva E1
    perform pg_temp._como(v_coord);
    update public.teams set estado = 'arquivada' where id = v_e1;
    reset role;

    -- depois: A deixa de ver o contacto, mas continua a ver a atleta e a equipa
    perform pg_temp._como(v_a);
    select count(*) into v_num from public.athlete_contacts where athlete_id = v_at1;
    if v_num <> 0 then v_falhas := v_falhas || 'treinador ainda vê o contacto do EE de uma equipa arquivada'::text; end if;
    select count(*) into v_num from public.athletes where id = v_at1;
    if v_num <> 1 then v_falhas := v_falhas || 'treinador deixou de ver o nome da atleta (histórico)'::text; end if;
    select count(*) into v_num from public.teams where id = v_e1 and estado = 'arquivada';
    if v_num <> 1 then v_falhas := v_falhas || 'treinador deixou de ver a equipa arquivada'::text; end if;
    reset role;

    -- o coordenador continua a ver o contacto
    perform pg_temp._como(v_coord);
    select count(*) into v_num from public.athlete_contacts where athlete_id = v_at1;
    reset role;
    if v_num <> 1 then v_falhas := v_falhas || 'coordenador deixou de ver o contacto'::text; end if;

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
  -- Tarefa 3.2 (treinadores de cada equipa, no ecrã Equipas): sem migração;
  -- percorre o fluxo da janela "Treinadores" como coordenador e super_admin.
  n := 19; teste := 'atribuir treinadores: 2 -> ativa; 3.º rejeitado; tirar 1 -> continua ativa e em teams_alertas; repor tira o alerta; pendente; treinador não mexe';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';

    -- E2 (aprovada, só C): o coordenador junta D -> ativa, sem alerta
    perform pg_temp._como(v_coord);
    insert into public.team_coaches (team_id, user_id) values (v_e2, v_d);
    select estado into v_txt from public.teams where id = v_e2;
    if v_txt <> 'ativa' then v_falhas := v_falhas || ('E2 com 2 treinadores ficou ' || v_txt); end if;
    if exists (select 1 from public.teams_alertas where team_id = v_e2) then
      v_falhas := v_falhas || 'E2 com 2 treinadores aparece em teams_alertas'::text;
    end if;

    -- 3.º treinador rejeitado
    begin
      insert into public.team_coaches (team_id, user_id) values (v_e2, v_a);
      v_falhas := v_falhas || 'coordenador juntou um 3.º treinador a E2'::text;
    exception when raise_exception then
      if sqlerrm not like '%2 treinadores%' then v_falhas := v_falhas || ('erro inesperado: ' || sqlerrm); end if;
    end;
    reset role;

    -- o treinador D não retira o colega C nem se junta a outra equipa
    perform pg_temp._como(v_d);
    delete from public.team_coaches where team_id = v_e2 and user_id = v_c;
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || 'treinador retirou o colega'::text; end if;
    -- A equipa-alvo tem de ter vaga (E3 só tem A): o trigger BEFORE INSERT
    -- corre antes da verificação RLS (WITH CHECK), por isso numa equipa cheia
    -- como E1 o erro seria o do trigger ("já tem 2 treinadores") e não o do RLS.
    begin
      insert into public.team_coaches (team_id, user_id) values (v_e3, v_d);
      v_falhas := v_falhas || 'treinador juntou-se a outra equipa'::text;
    exception
      when insufficient_privilege then null;
      when raise_exception then
        v_falhas := v_falhas || ('treinador a juntar-se a E3: erro do trigger em vez do RLS: ' || sqlerrm);
    end;
    reset role;

    -- o coordenador retira C: E2 continua ativa e aparece em teams_alertas com 1
    perform pg_temp._como(v_coord);
    delete from public.team_coaches where team_id = v_e2 and user_id = v_c;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || format('coordenador retirou %s linhas', v_num); end if;
    select estado into v_txt from public.teams where id = v_e2;
    if v_txt <> 'ativa' then v_falhas := v_falhas || ('E2 depois de tirar 1 ficou ' || v_txt); end if;
    select n_treinadores into v_num from public.teams_alertas where team_id = v_e2;
    if v_num is distinct from 1 then
      v_falhas := v_falhas || format('teams_alertas para E2: %s (esperado 1)', v_num);
    end if;
    reset role;

    -- o super_admin junta A: E2 sai do alerta e continua ativa
    perform pg_temp._como(v_admin);
    insert into public.team_coaches (team_id, user_id) values (v_e2, v_a);
    if exists (select 1 from public.teams_alertas where team_id = v_e2) then
      v_falhas := v_falhas || 'E2 continua em teams_alertas depois de repor o 2.º treinador'::text;
    end if;
    select estado into v_txt from public.teams where id = v_e2;
    if v_txt <> 'ativa' then v_falhas := v_falhas || ('E2 depois de repor ficou ' || v_txt); end if;
    reset role;

    -- equipa pendente: o coordenador junta-lhe 2 treinadores e ela continua
    -- pendente (só a aprovação a torna ativa, 3.3)
    insert into public.teams (id, nome, escalao, estado)
    values ('7e570000-0000-4000-8000-0000000002c9', 'RLS Eq Pendente', 'minis', 'pendente');
    perform pg_temp._como(v_coord);
    insert into public.team_coaches (team_id, user_id) values
      ('7e570000-0000-4000-8000-0000000002c9', v_c),
      ('7e570000-0000-4000-8000-0000000002c9', v_d);
    select estado into v_txt from public.teams where id = '7e570000-0000-4000-8000-0000000002c9';
    if v_txt <> 'pendente' then v_falhas := v_falhas || ('pendente com 2 treinadores ficou ' || v_txt); end if;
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
  -- Tarefa 3.3 (migração 20261209100000_recusa_propostas): recusar uma
  -- proposta é arquivá-la com motivo; aprovar escolhendo o 2.º treinador.
  n := 20; teste := 'recusa pelo coordenador: pendente -> arquivada com motivo aparado, recusada_por e recusada_em; motivo > 300 rejeitado';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    insert into public.teams (nome, escalao) values ('RLS Proposta Recusada', 'minis') returning id into v_id;
    reset role;

    perform pg_temp._como(v_coord);
    begin
      update public.teams set estado = 'arquivada', motivo_recusa = repeat('x', 301) where id = v_id;
      v_falhas := v_falhas || 'aceitou um motivo com 301 caracteres'::text;
    exception when check_violation then null;
    end;
    update public.teams set estado = 'arquivada', motivo_recusa = '  Já há equipa de minis.  ',
                            recusada_por = v_a, recusada_em = '2000-01-01'
    where id = v_id;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || format('recusa: %s linhas', v_num); end if;
    reset role;

    select format('%s/%s/%s/%s', estado, motivo_recusa, recusada_por = v_coord,
                  recusada_em > now() - interval '1 minute')
      into v_txt from public.teams where id = v_id;
    if v_txt is distinct from 'arquivada/Já há equipa de minis./t/t' then
      v_falhas := v_falhas || ('estado/motivo/recusada_por/recusada_em = ' || coalesce(v_txt, 'null'));
    end if;

    -- o super_admin também recusa; motivo só com espaços fica null
    perform pg_temp._como(v_b);
    insert into public.teams (nome, escalao) values ('RLS Proposta B', 'minis') returning id into v_id;
    reset role;
    perform pg_temp._como(v_admin);
    update public.teams set estado = 'arquivada', motivo_recusa = '   ' where id = v_id;
    reset role;
    select format('%s/%s/%s', estado, motivo_recusa is null, recusada_por = v_admin)
      into v_txt from public.teams where id = v_id;
    if v_txt is distinct from 'arquivada/t/t' then
      v_falhas := v_falhas || ('recusa pelo super_admin: ' || coalesce(v_txt, 'null'));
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
  n := 21; teste := 'recusa: o treinador não escreve as colunas da recusa nem recusa; o proponente lê o motivo; outro treinador não vê a proposta';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    -- tenta gravar a recusa ao propor e ao editar
    insert into public.teams (nome, escalao, motivo_recusa, recusada_por, recusada_em)
    values ('RLS Proposta', 'minis', 'falso', v_coord, '2000-01-01') returning id into v_id;
    update public.teams set descricao = 'x', motivo_recusa = 'falso', recusada_por = v_coord,
                            recusada_em = '2000-01-01'
    where id = v_id;
    begin
      update public.teams set estado = 'arquivada', motivo_recusa = 'auto-recusa' where id = v_id;
      v_falhas := v_falhas || 'o treinador recusou a própria proposta'::text;
    exception when raise_exception then
      if sqlerrm not like 'Só o coordenador%' then v_falhas := v_falhas || ('erro inesperado: ' || sqlerrm); end if;
    end;
    reset role;
    select format('%s/%s/%s/%s', estado, motivo_recusa is null, recusada_por is null, recusada_em is null)
      into v_txt from public.teams where id = v_id;
    if v_txt is distinct from 'pendente/t/t/t' then
      v_falhas := v_falhas || ('colunas da recusa escritas pelo treinador: ' || coalesce(v_txt, 'null'));
    end if;

    -- o coordenador recusa
    perform pg_temp._como(v_coord);
    update public.teams set estado = 'arquivada', motivo_recusa = 'Falta um treinador.' where id = v_id;
    reset role;

    -- o proponente lê o motivo e já não edita a proposta (deixou de estar pendente)
    perform pg_temp._como(v_a);
    select motivo_recusa into v_txt from public.teams where id = v_id and recusada_em is not null;
    if v_txt is distinct from 'Falta um treinador.' then
      v_falhas := v_falhas || ('o proponente leu o motivo: ' || coalesce(v_txt, 'null'));
    end if;
    update public.teams set motivo_recusa = null, nome = 'Outra' where id = v_id;
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || 'o proponente editou a proposta recusada'::text; end if;
    reset role;

    -- outro treinador não vê a proposta
    perform pg_temp._como(v_b);
    select count(*) into v_num from public.teams where id = v_id;
    if v_num <> 0 then v_falhas := v_falhas || 'outro treinador vê a proposta recusada'::text; end if;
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
  n := 22; teste := 'recusa: arquivar uma pendente sem motivo (frontend anterior) é recusa sem motivo; desarquivar limpa; arquivar ativa ou aprovada não é recusa; o motivo não muda depois';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    insert into public.teams (nome, escalao) values ('RLS Proposta', 'minis') returning id into v_id;
    reset role;

    perform pg_temp._como(v_coord);
    -- como o frontend anterior: só o estado
    update public.teams set estado = 'arquivada' where id = v_id;
    select format('%s/%s', recusada_em is not null, motivo_recusa is null) into v_txt
    from public.teams where id = v_id;
    if v_txt <> 't/t' then v_falhas := v_falhas || ('arquivar pendente sem motivo: ' || v_txt); end if;

    -- o motivo não se acrescenta nem muda depois da recusa
    update public.teams set motivo_recusa = 'tarde demais' where id = v_id;
    select motivo_recusa into v_txt from public.teams where id = v_id;
    if v_txt is not null then v_falhas := v_falhas || ('motivo mudado depois da recusa: ' || v_txt); end if;

    -- desarquivar: aprovada e sem recusa
    update public.teams set estado = 'aprovada' where id = v_id;
    select format('%s/%s/%s/%s', estado, recusada_em is null, recusada_por is null, motivo_recusa is null)
      into v_txt from public.teams where id = v_id;
    if v_txt <> 'aprovada/t/t/t' then v_falhas := v_falhas || ('desarquivar: ' || v_txt); end if;

    -- arquivar uma ativa (E1) e uma aprovada (E2): não são recusas
    update public.teams set estado = 'arquivada', motivo_recusa = 'não é recusa' where id in (v_e1, v_e2);
    select count(*) into v_num from public.teams
    where id in (v_e1, v_e2) and (recusada_em is not null or recusada_por is not null or motivo_recusa is not null);
    if v_num <> 0 then v_falhas := v_falhas || format('%s equipas não pendentes arquivadas como recusa', v_num); end if;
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
  n := 23; teste := 'fluxo 3.3: treinador propõe para a época atual e futura; coordenador junta o 2.º treinador e aprova -> ativa; sem 2.º fica aprovada';
  begin
    perform pg_temp._cenario();
    v_falhas := '{}';
    insert into public.epocas (id, nome, data_inicio, data_fim)
    values ('7e570000-0000-4000-8000-0000000002d2', '2990/91', '2990-09-01', '2991-08-31');

    perform pg_temp._como(v_c);
    insert into public.teams (nome, escalao) values ('RLS Proposta Atual', 'minis') returning id into v_id;
    insert into public.teams (nome, escalao, epoca_id)
    values ('RLS Proposta Futura', 'minis', '7e570000-0000-4000-8000-0000000002d2');
    reset role;

    -- aprovar escolhendo o 2.º treinador (como a janela "Aprovar proposta")
    perform pg_temp._como(v_coord);
    insert into public.team_coaches (team_id, user_id) values (v_id, v_d);
    update public.teams set estado = 'aprovada' where id = v_id;
    select format('%s/%s/%s', estado, aprovada_por = v_coord, ativada_em is not null)
      into v_txt from public.teams where id = v_id;
    if v_txt is distinct from 'ativa/t/t' then
      v_falhas := v_falhas || ('aprovar com o 2.º treinador: ' || coalesce(v_txt, 'null'));
    end if;

    -- "Escolher depois": aprovada só com o proponente
    update public.teams set estado = 'aprovada' where nome = 'RLS Proposta Futura';
    select format('%s/%s', estado, (select count(*) from public.team_coaches tc where tc.team_id = t.id))
      into v_txt from public.teams t where nome = 'RLS Proposta Futura';
    if v_txt is distinct from 'aprovada/1' then
      v_falhas := v_falhas || ('aprovar sem o 2.º treinador: ' || coalesce(v_txt, 'null'));
    end if;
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
  n := 99;
  teste := 'RESUMO';
  resultado := format('%s/%s passaram', v_passou, v_total);
  detalhe := case when v_passou = v_total then 'tudo certo' else 'ver as linhas ❌ acima' end;
  return next;
end;
$$;

select * from pg_temp.testes_rls_equipas();
