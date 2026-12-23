-- =============================================================================
-- Testes da tarefa 4.1 (séries de treinos, events novos, pausas da época e
-- gerar_eventos_serie).
-- =============================================================================
-- Como correr: colar o ficheiro TODO no SQL Editor do LVC-dev e carregar em Run
-- (ou: psql "$DEV_DB_URL" -f supabase/tests/rls_series_treinos.sql), depois de
-- aplicar a migração 20261223100000_series_treinos.
-- Resultado: uma tabela com uma linha por teste (✅ passou / ❌ falhou, com o
-- detalhe do erro) e uma última linha com o resumo.
--
-- Não deixa nada na base de dados: cada teste corre num bloco que termina com
-- um erro propositado (SQLSTATE LVC00), o que desfaz tudo o que o teste criou.
-- As funções auxiliares ficam em pg_temp e desaparecem com a sessão.
--
-- Os papéis são simulados como no PostgREST: set local role authenticated e
-- request.jwt.claims com o "sub" do utilizador. pg_temp._como só pode ser
-- chamada como postgres. Para voltar a postgres sem utilizador: "reset role"
-- e limpar request.jwt.claims (senão auth.uid() continua a dar o último).
--
-- O cenário usa uma época de teste no futuro (2040/41), para os treinos
-- gerados não dependerem do dia em que o teste corre: o gerador só cria
-- treinos a partir de hoje.
-- =============================================================================

create or replace function pg_temp._conta(
  p_id uuid, p_username text, p_app jsonb default '{}', p_user jsonb default '{}'
) returns void language sql as $$
  insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, aud, role)
  values (p_id, p_username || '@lvc.local', p_app, p_user, 'authenticated', 'authenticated');
$$;

create or replace function pg_temp._como(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Cenário (criado como postgres, sem as regras de cliente):
--   treinadores A e C; coordenador.
--   Época de teste 2040/41 (2040-09-01 a 2041-08-31), não atual; o trigger
--   da migração pré-preenche os feriados nacionais.
--   G1 (ativa):     A
--   G2 (ativa):     C
--   G3 (aprovada):  A
--   G4 (arquivada): A (associado antes de arquivar)
--   Atleta "RLS Série Um" inscrita em G1 desde o início da época.
create or replace function pg_temp._cenario_series() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000005a1', 'rls_teste_st_treinador_a', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000005a3', 'rls_teste_st_treinador_c', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000005a4', 'rls_teste_st_coordenador', '{"role":"coordenador"}');

  insert into public.epocas (id, nome, data_inicio, data_fim) values
    ('7e570000-0000-4000-8000-0000000005f1', '2040/41', '2040-09-01', '2041-08-31');

  insert into public.teams (id, epoca_id, nome, escalao, estado) values
    ('7e570000-0000-4000-8000-0000000005c1', '7e570000-0000-4000-8000-0000000005f1', 'RLS Série Eq 1', 'juvenis',    'ativa'),
    ('7e570000-0000-4000-8000-0000000005c2', '7e570000-0000-4000-8000-0000000005f1', 'RLS Série Eq 2', 'iniciados',  'ativa'),
    ('7e570000-0000-4000-8000-0000000005c3', '7e570000-0000-4000-8000-0000000005f1', 'RLS Série Eq 3', 'minis',      'aprovada'),
    ('7e570000-0000-4000-8000-0000000005c4', '7e570000-0000-4000-8000-0000000005f1', 'RLS Série Eq 4', 'seniores_f', 'ativa');

  insert into public.team_coaches (team_id, user_id) values
    ('7e570000-0000-4000-8000-0000000005c1', '7e570000-0000-4000-8000-0000000005a1'),
    ('7e570000-0000-4000-8000-0000000005c2', '7e570000-0000-4000-8000-0000000005a3'),
    ('7e570000-0000-4000-8000-0000000005c3', '7e570000-0000-4000-8000-0000000005a1'),
    ('7e570000-0000-4000-8000-0000000005c4', '7e570000-0000-4000-8000-0000000005a1');
  update public.teams set estado = 'arquivada' where id = '7e570000-0000-4000-8000-0000000005c4';

  insert into public.athletes (id, nome) values ('7e570000-0000-4000-8000-0000000005b1', 'RLS Série Um');
  insert into public.athlete_teams (athlete_id, team_id, numero, entrada_em) values
    ('7e570000-0000-4000-8000-0000000005b1', '7e570000-0000-4000-8000-0000000005c1', 1, '2040-09-01');
end;
$$;

create or replace function pg_temp.testes_rls_series_treinos()
returns table (n int, teste text, resultado text, detalhe text)
language plpgsql
as $$
declare
  c_ok     constant text := '✅ passou';
  c_falha  constant text := '❌ falhou';
  v_a      constant uuid := '7e570000-0000-4000-8000-0000000005a1';
  v_c      constant uuid := '7e570000-0000-4000-8000-0000000005a3';
  v_coord  constant uuid := '7e570000-0000-4000-8000-0000000005a4';
  v_g1     constant uuid := '7e570000-0000-4000-8000-0000000005c1';
  v_g2     constant uuid := '7e570000-0000-4000-8000-0000000005c2';
  v_g3     constant uuid := '7e570000-0000-4000-8000-0000000005c3';
  v_g4     constant uuid := '7e570000-0000-4000-8000-0000000005c4';
  v_ep     constant uuid := '7e570000-0000-4000-8000-0000000005f1';
  v_at     constant uuid := '7e570000-0000-4000-8000-0000000005b1';
  v_s1     constant uuid := '7e570000-0000-4000-8000-0000000005d1';
  v_s2     constant uuid := '7e570000-0000-4000-8000-0000000005d2';
  v_s3     constant uuid := '7e570000-0000-4000-8000-0000000005d3';
  v_total  int := 0;
  v_passou int := 0;
  v_txt    text;
  v_num    int;
  v_num2   int;
  v_id     uuid;
  v_id2    uuid;
  v_id3    uuid;
  v_id4    uuid;
  v_dia    date;
  v_datas  date[];
  v_horas  text[];
  v_falhas text[];
begin
  -- ---------------------------------------------------------------------------
  n := 1; teste := 'privilégios: gerar_eventos_serie é SECURITY DEFINER com search_path = public, pg_temp; sem EXECUTE para PUBLIC e anon; authenticated executa; anon sem acesso às tabelas';
  begin
    v_falhas := '{}';
    if not exists (select 1 from pg_proc p where p.oid = 'public.gerar_eventos_serie(uuid)'::regprocedure and p.prosecdef) then
      v_falhas := v_falhas || 'gerar_eventos_serie não é SECURITY DEFINER'::text;
    end if;
    select array_to_string(p.proconfig, ',') into v_txt
    from pg_proc p where p.oid = 'public.gerar_eventos_serie(uuid)'::regprocedure;
    if v_txt is distinct from 'search_path=public, pg_temp' then
      v_falhas := v_falhas || format('proconfig = %L', v_txt);
    end if;
    -- PUBLIC é o grantee 0 no ACL
    if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
               where p.oid = 'public.gerar_eventos_serie(uuid)'::regprocedure
                 and x.grantee = 0 and x.privilege_type = 'EXECUTE') then
      v_falhas := v_falhas || 'PUBLIC tem EXECUTE em gerar_eventos_serie'::text;
    end if;
    if has_function_privilege('anon', 'public.gerar_eventos_serie(uuid)', 'EXECUTE') then
      v_falhas := v_falhas || 'anon executa gerar_eventos_serie'::text;
    end if;
    if not has_function_privilege('authenticated', 'public.gerar_eventos_serie(uuid)', 'EXECUTE') then
      v_falhas := v_falhas || 'authenticated não executa gerar_eventos_serie'::text;
    end if;
    -- As outras funções novas também não são de PUBLIC nem de anon
    select string_agg(p.oid::regprocedure::text, ', ') into v_txt
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('hoje_lisboa', 'can_edit_calendar', 'feriados_nacionais', 'epoca_pausas_validar',
                        'training_series_validar', 'events_validar', 'events_impedir_apagar_da_serie',
                        'training_series_gerar', 'training_series_limpar', 'epoca_pausas_regenerar',
                        'epocas_preencher_feriados')
      and (has_function_privilege('anon', p.oid, 'EXECUTE')
           or exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                      where x.grantee = 0 and x.privilege_type = 'EXECUTE'));
    if v_txt is not null then v_falhas := v_falhas || format('PUBLIC/anon executam: %s', v_txt); end if;
    if has_table_privilege('anon', 'public.training_series', 'SELECT')
       or has_table_privilege('anon', 'public.epoca_pausas', 'SELECT')
       or has_table_privilege('anon', 'public.events', 'SELECT') then
      v_falhas := v_falhas || 'anon lê training_series, epoca_pausas ou events'::text;
    end if;
    -- E, na prática, anon não a consegue chamar
    perform pg_temp._cenario_series();
    insert into public.training_series (id, team_id, dias_semana, hora_inicio, local, data_inicio, data_fim)
    values (v_s1, v_g1, '{1}', '18:30', 'Pavilhão RLS', '2041-05-01', '2041-05-31');
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
    begin
      perform public.gerar_eventos_serie(v_s1);
      v_falhas := v_falhas || 'anon chamou gerar_eventos_serie'::text;
    exception when insufficient_privilege then null;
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
  n := 2; teste := 'feriados nacionais: 13 pré-preenchidos na época nova, com a Páscoa certa (2027, 2028, 2041)';
  begin
    perform pg_temp._cenario_series();
    v_falhas := '{}';
    select count(*) into v_num from public.epoca_pausas where epoca_id = v_ep and tipo = 'feriado';
    if v_num <> 13 then v_falhas := v_falhas || format('%s feriados na época 2040/41', v_num); end if;
    select array_agg(p.data_inicio || ' ' || p.nome order by p.data_inicio) into v_horas
    from public.epoca_pausas p
    where p.epoca_id = v_ep and p.nome in ('Sexta-feira Santa', 'Páscoa', 'Corpo de Deus');
    if v_horas is distinct from array['2041-04-19 Sexta-feira Santa', '2041-04-21 Páscoa', '2041-06-20 Corpo de Deus'] then
      v_falhas := v_falhas || format('móveis 2041: %s', v_horas);
    end if;
    select data into v_dia from public.feriados_nacionais(2027) where nome = 'Páscoa';
    if v_dia is distinct from '2027-03-28'::date then v_falhas := v_falhas || format('Páscoa 2027 = %s', v_dia); end if;
    select data into v_dia from public.feriados_nacionais(2027) where nome = 'Corpo de Deus';
    if v_dia is distinct from '2027-05-27'::date then v_falhas := v_falhas || format('Corpo de Deus 2027 = %s', v_dia); end if;
    select data into v_dia from public.feriados_nacionais(2028) where nome = 'Páscoa';
    if v_dia is distinct from '2028-04-16'::date then v_falhas := v_falhas || format('Páscoa 2028 = %s', v_dia); end if;
    -- A época atual também ficou com os feriados (migração)
    if exists (select 1 from public.epocas where atual)
       and not exists (select 1 from public.epoca_pausas p join public.epocas e on e.id = p.epoca_id
                       where e.atual and p.tipo = 'feriado') then
      v_falhas := v_falhas || 'a época atual não tem feriados'::text;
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
  n := 3; teste := 'o treinador cria uma série seg/qua na sua equipa ativa: datas da época por defeito, dias normalizados, treinos gerados sem feriados, colunas antigas iguais às novas';
  begin
    perform pg_temp._cenario_series();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    insert into public.training_series (id, team_id, dias_semana, hora_inicio, hora_fim, local)
    values (v_s1, v_g1, '{3,1,1}', '18:30', '20:00', '  Pavilhão RLS  ');
    select count(*) into v_num from public.events where series_id = v_s1;
    reset role;
    perform set_config('request.jwt.claims', '', true);

    select dias_semana::text || ' ' || data_inicio || ' ' || data_fim || ' ' || local
    into v_txt from public.training_series where id = v_s1;
    if v_txt is distinct from '{1,3} 2040-09-01 2041-08-31 Pavilhão RLS' then
      v_falhas := v_falhas || format('série: %s', v_txt);
    end if;

    -- Contagem esperada, calculada à parte (seg/qua da época fora dos feriados)
    select count(*) into v_num2
    from generate_series('2040-09-01'::timestamp, '2041-08-31'::timestamp, interval '1 day') g(t)
    where extract(isodow from g.t) in (1, 3)
      and not exists (select 1 from public.epoca_pausas p
                      where p.epoca_id = v_ep and g.t::date between p.data_inicio and p.data_fim);
    if v_num <> v_num2 or v_num < 90 then
      v_falhas := v_falhas || format('A vê %s treinos, esperados %s', v_num, v_num2);
    end if;

    select count(*) into v_num from public.events
    where series_id = v_s1 and not (tipo = 'treino' and estado = 'agendado' and not alterado
      and data = data_original and extract(isodow from data) in (1, 3)
      and hora = '18:30' and hora_inicio = '18:30' and hora_fim = '20:00'
      and local = 'Pavilhão RLS' and team_id = v_g1 and criado_por = v_a);
    if v_num <> 0 then v_falhas := v_falhas || format('%s treinos com dados errados', v_num); end if;

    -- Nenhum treino cai numa pausa (ex.: 2041-06-10, Dia de Portugal, é segunda)
    select count(*) into v_num from public.events e
    where e.series_id = v_s1
      and exists (select 1 from public.epoca_pausas p
                  where p.epoca_id = v_ep and e.data between p.data_inicio and p.data_fim);
    if v_num <> 0 then v_falhas := v_falhas || format('%s treinos em feriados', v_num); end if;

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
  n := 4; teste := 'hora de verão: série ao domingo que passa por 31/03/2041 e por 27/10/2040 (fuso Europe/Lisbon) gera todos os domingos às 18:30';
  begin
    perform pg_temp._cenario_series();
    v_falhas := '{}';
    set local timezone = 'Europe/Lisbon';
    perform pg_temp._como(v_coord);
    insert into public.training_series (id, team_id, dias_semana, hora_inicio, local, data_inicio, data_fim) values
      (v_s1, v_g2, '{7}', '18:30', 'Pavilhão RLS', '2041-03-17', '2041-04-07'),
      (v_s2, v_g2, '{7}', '18:30', 'Pavilhão RLS', '2040-10-14', '2040-11-04');
    select array_agg(data order by data), array_agg(distinct hora::text)
    into v_datas, v_horas from public.events where series_id = v_s1;
    if v_datas is distinct from array['2041-03-17', '2041-03-24', '2041-03-31', '2041-04-07']::date[] then
      v_falhas := v_falhas || format('março: %s', v_datas);
    end if;
    if v_horas is distinct from array['18:30:00'] then v_falhas := v_falhas || format('horas em março: %s', v_horas); end if;
    select array_agg(data order by data), array_agg(distinct hora_inicio::text)
    into v_datas, v_horas from public.events where series_id = v_s2;
    if v_datas is distinct from array['2040-10-14', '2040-10-21', '2040-10-28', '2040-11-04']::date[] then
      v_falhas := v_falhas || format('outubro: %s', v_datas);
    end if;
    if v_horas is distinct from array['18:30:00'] then v_falhas := v_falhas || format('horas em outubro: %s', v_horas); end if;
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
  n := 5; teste := 'pausas: a série salta feriados e férias (ou não, com saltar_pausas = false); criar e apagar uma pausa refaz as séries; só o coordenador escreve pausas';
  begin
    perform pg_temp._cenario_series();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    -- Sextas de 12 a 26/04/2041; 19/04 é Sexta-feira Santa
    insert into public.training_series (id, team_id, dias_semana, hora_inicio, local, data_inicio, data_fim) values
      (v_s1, v_g1, '{5}', '18:30', 'Pavilhão RLS', '2041-04-12', '2041-04-26');
    insert into public.training_series (id, team_id, dias_semana, hora_inicio, local, data_inicio, data_fim, saltar_pausas) values
      (v_s2, v_g1, '{5}', '20:00', 'Pavilhão RLS', '2041-04-12', '2041-04-26', false);
    select array_agg(data order by data) into v_datas from public.events where series_id = v_s1;
    if v_datas is distinct from array['2041-04-12', '2041-04-26']::date[] then
      v_falhas := v_falhas || format('salta feriados: %s', v_datas);
    end if;
    select count(*) into v_num from public.events where series_id = v_s2;
    if v_num <> 3 then v_falhas := v_falhas || format('saltar_pausas = false: %s treinos', v_num); end if;

    -- O treinador lê as pausas, mas não as escreve
    select count(*) into v_num from public.epoca_pausas where epoca_id = v_ep;
    if v_num <> 13 then v_falhas := v_falhas || format('A vê %s pausas', v_num); end if;
    begin
      insert into public.epoca_pausas (epoca_id, nome, tipo, data_inicio, data_fim)
      values (v_ep, 'Férias A', 'ferias', '2041-04-22', '2041-04-30');
      v_falhas := v_falhas || 'o treinador criou uma pausa'::text;
    exception when insufficient_privilege then null;
    end;
    begin
      delete from public.epoca_pausas where epoca_id = v_ep and nome = 'Páscoa';
      get diagnostics v_num = row_count;
      if v_num > 0 then v_falhas := v_falhas || 'o treinador apagou um feriado'::text; end if;
    end;
    reset role;

    -- O coordenador acrescenta as férias da Páscoa: sai o treino de 26/04
    perform pg_temp._como(v_coord);
    insert into public.epoca_pausas (epoca_id, nome, tipo, data_inicio, data_fim)
    values (v_ep, '  Férias da Páscoa ', 'ferias', '2041-04-22', '2041-04-30')
    returning id into v_id;
    select array_agg(data order by data) into v_datas from public.events where series_id = v_s1;
    if v_datas is distinct from array['2041-04-12']::date[] then
      v_falhas := v_falhas || format('depois das férias: %s', v_datas);
    end if;
    select count(*) into v_num from public.events where series_id = v_s2;
    if v_num <> 3 then v_falhas := v_falhas || format('saltar_pausas = false mexeu: %s', v_num); end if;
    select nome into v_txt from public.epoca_pausas where id = v_id;
    if v_txt is distinct from 'Férias da Páscoa' then v_falhas := v_falhas || format('nome %L', v_txt); end if;

    -- Pausa fora da época é recusada
    begin
      insert into public.epoca_pausas (epoca_id, nome, tipo, data_inicio, data_fim)
      values (v_ep, 'Fora', 'ferias', '2041-08-20', '2041-09-10');
      v_falhas := v_falhas || 'aceitou uma pausa fora da época'::text;
    exception when check_violation then null;
    end;

    -- Apagar as férias e a Sexta-feira Santa devolve os treinos
    delete from public.epoca_pausas where id = v_id;
    delete from public.epoca_pausas where epoca_id = v_ep and nome = 'Sexta-feira Santa';
    select array_agg(data order by data) into v_datas from public.events where series_id = v_s1;
    if v_datas is distinct from array['2041-04-12', '2041-04-19', '2041-04-26']::date[] then
      v_falhas := v_falhas || format('depois de apagar as pausas: %s', v_datas);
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
  n := 6; teste := 'permissões: o treinador não cria séries em equipas de outro, aprovadas ou arquivadas, nem gera nem vê as de outro; o coordenador cria em qualquer uma';
  begin
    perform pg_temp._cenario_series();
    v_falhas := '{}';
    insert into public.training_series (id, team_id, dias_semana, hora_inicio, local, data_inicio, data_fim)
    values (v_s2, v_g2, '{1}', '18:30', 'Pavilhão RLS', '2041-05-01', '2041-05-31');
    perform pg_temp._como(v_a);
    foreach v_id in array array[v_g2, v_g3, v_g4] loop
      begin
        insert into public.training_series (team_id, dias_semana, hora_inicio, local)
        values (v_id, '{1}', '18:30', 'Pavilhão RLS');
        v_falhas := v_falhas || format('A criou uma série na equipa %s', v_id);
      exception when insufficient_privilege then null;
      end;
    end loop;
    begin
      perform public.gerar_eventos_serie(v_s2);
      v_falhas := v_falhas || 'A gerou os treinos de uma série de G2'::text;
    exception when insufficient_privilege then null;
    end;
    select count(*) into v_num from public.training_series where id = v_s2;
    select count(*) into v_num2 from public.events where series_id = v_s2;
    if v_num + v_num2 <> 0 then v_falhas := v_falhas || 'A vê a série ou os treinos de G2'::text; end if;
    update public.training_series set hora_inicio = '10:00' where id = v_s2;
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || 'A editou a série de G2'::text; end if;
    reset role;

    perform pg_temp._como(v_coord);
    insert into public.training_series (id, team_id, dias_semana, hora_inicio, local, data_inicio, data_fim)
    values (v_s3, v_g3, '{2}', '18:30', 'Pavilhão RLS', '2041-05-01', '2041-05-31');
    select count(*) into v_num from public.events where series_id = v_s3;
    if v_num < 4 then v_falhas := v_falhas || format('coordenador em equipa aprovada: %s treinos', v_num); end if;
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
  n := 7; teste := 'validações da série: dias, horas, local, datas fora da época e equipa que não muda';
  begin
    perform pg_temp._cenario_series();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    begin
      insert into public.training_series (team_id, dias_semana, hora_inicio, local) values (v_g1, '{}', '18:30', 'P');
      v_falhas := v_falhas || 'aceitou dias vazios'::text;
    exception when check_violation then null;
    end;
    begin
      insert into public.training_series (team_id, dias_semana, hora_inicio, local) values (v_g1, '{0,8}', '18:30', 'P');
      v_falhas := v_falhas || 'aceitou os dias 0 e 8'::text;
    exception when check_violation then null;
    end;
    begin
      insert into public.training_series (team_id, dias_semana, hora_inicio, hora_fim, local) values (v_g1, '{1}', '18:30', '18:00', 'P');
      v_falhas := v_falhas || 'aceitou fim antes do início'::text;
    exception when check_violation then null;
    end;
    begin
      insert into public.training_series (team_id, dias_semana, hora_inicio, local) values (v_g1, '{1}', '18:30', '   ');
      v_falhas := v_falhas || 'aceitou local vazio'::text;
    exception when check_violation then null;
    end;
    begin
      insert into public.training_series (team_id, dias_semana, hora_inicio, local, data_inicio) values (v_g1, '{1}', '18:30', 'P', '2040-08-31');
      v_falhas := v_falhas || 'aceitou início antes da época'::text;
    exception when check_violation then null;
    end;
    begin
      insert into public.training_series (team_id, dias_semana, hora_inicio, local, data_inicio, data_fim) values (v_g1, '{1}', '18:30', 'P', '2041-05-10', '2041-05-01');
      v_falhas := v_falhas || 'aceitou fim antes do início (datas)'::text;
    exception when check_violation then null;
    end;
    insert into public.training_series (id, team_id, dias_semana, hora_inicio, local, data_inicio, data_fim)
    values (v_s1, v_g1, '{1}', '18:30', 'P', '2041-05-01', '2041-05-31');
    begin
      update public.training_series set data_fim = '2041-09-01' where id = v_s1;
      v_falhas := v_falhas || 'aceitou fim depois da época'::text;
    exception when check_violation then null;
    end;
    begin
      update public.training_series set team_id = v_g3 where id = v_s1;
      v_falhas := v_falhas || 'mudou a equipa da série'::text;
    exception when insufficient_privilege or check_violation then null;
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
  n := 8; teste := 'editar a série: ficam os treinos passados, as exceções, os cancelados e os que têm presenças; os outros são refeitos (hora e dias novos)';
  begin
    perform pg_temp._cenario_series();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    -- Segundas e quartas de maio de 2041
    insert into public.training_series (id, team_id, dias_semana, hora_inicio, hora_fim, local, data_inicio, data_fim)
    values (v_s1, v_g1, '{1,3}', '18:30', '20:00', 'Pavilhão RLS', '2041-05-01', '2041-05-31');
    select count(*) into v_num from public.events where series_id = v_s1;
    -- e_p: 1.º treino, com presença; e_x: 2.º, muda de hora (exceção);
    -- e_c: 3.º, cancelado
    select id into v_id  from public.events where series_id = v_s1 order by data limit 1;
    select id into v_id2 from public.events where series_id = v_s1 order by data limit 1 offset 1;
    select id into v_id3 from public.events where series_id = v_s1 order by data limit 1 offset 2;
    update public.events set hora_inicio = '19:00' where id = v_id2;
    update public.events set estado = 'cancelado', motivo_cancelamento = 'Pavilhão ocupado' where id = v_id3;
    reset role;
    perform set_config('request.jwt.claims', '', true);
    insert into public.attendances (event_id, athlete_id, status) values (v_id, v_at, 'confirmado');
    -- Treino "passado" da série (como se tivesse sido gerado antes)
    insert into public.events (id, team_id, tipo, series_id, data, data_original, hora, local)
    values ('7e570000-0000-4000-8000-0000000005e9', v_g1, 'treino', v_s1,
            public.hoje_lisboa() - 3, public.hoje_lisboa() - 3, '18:30', 'Pavilhão RLS');

    select alterado::text || ' ' || hora::text into v_txt from public.events where id = v_id2;
    if v_txt is distinct from 'true 19:00:00' then v_falhas := v_falhas || format('exceção: %s', v_txt); end if;

    -- Muda a hora
    perform pg_temp._como(v_a);
    update public.training_series set hora_inicio = '17:00', hora_fim = null where id = v_s1;
    reset role;
    perform set_config('request.jwt.claims', '', true);
    select string_agg(x, ', ') into v_txt from (
      select format('%s=%s', id, hora) as x from public.events
      where id in (v_id, v_id2, v_id3, '7e570000-0000-4000-8000-0000000005e9')
        and hora <> case id when v_id2 then '19:00'::time else '18:30'::time end
      union all
      select 'falta ' || u.id from unnest(array[v_id, v_id2, v_id3, '7e570000-0000-4000-8000-0000000005e9'::uuid]) u(id)
      where not exists (select 1 from public.events e where e.id = u.id)) q;
    if v_txt is not null then v_falhas := v_falhas || format('protegidos mexidos: %s', v_txt); end if;
    select count(*) into v_num2 from public.events where series_id = v_s1;
    if v_num2 <> v_num + 1 then v_falhas := v_falhas || format('total %s, esperado %s', v_num2, v_num + 1); end if;
    select count(*) into v_num2 from public.events
    where series_id = v_s1 and id not in (v_id, v_id2, v_id3, '7e570000-0000-4000-8000-0000000005e9')
      and not (hora = '17:00' and hora_inicio = '17:00' and hora_fim is null);
    if v_num2 <> 0 then v_falhas := v_falhas || format('%s treinos refeitos com hora errada', v_num2); end if;

    -- Muda os dias para terça: saem as seg/qua refazíveis, ficam os protegidos
    perform pg_temp._como(v_a);
    update public.training_series set dias_semana = '{2}' where id = v_s1;
    reset role;
    perform set_config('request.jwt.claims', '', true);
    select count(*) into v_num2 from public.events
    where series_id = v_s1 and id not in (v_id, v_id2, v_id3, '7e570000-0000-4000-8000-0000000005e9')
      and extract(isodow from data) <> 2;
    if v_num2 <> 0 then v_falhas := v_falhas || format('%s seg/qua ficaram', v_num2); end if;
    select count(*) into v_num2 from public.events where id in (v_id, v_id2, v_id3, '7e570000-0000-4000-8000-0000000005e9');
    if v_num2 <> 4 then v_falhas := v_falhas || format('só %s protegidos ficaram', v_num2); end if;
    select count(*) into v_num2 from public.events where series_id = v_s1 and extract(isodow from data) = 2;
    if v_num2 <> 4 then v_falhas := v_falhas || format('%s terças em maio (esperadas 4)', v_num2); end if;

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
  n := 9; teste := 'treino mudado de dia não volta a ser gerado no dia original; gerar outra vez não duplica (devolve 0)';
  begin
    perform pg_temp._cenario_series();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    insert into public.training_series (id, team_id, dias_semana, hora_inicio, local, data_inicio, data_fim)
    values (v_s1, v_g1, '{1}', '18:30', 'Pavilhão RLS', '2041-05-01', '2041-05-31');
    select count(*) into v_num from public.events where series_id = v_s1;
    select id, data into v_id, v_dia from public.events where series_id = v_s1 order by data limit 1;
    update public.events set data = v_dia + 1 where id = v_id;
    v_num2 := public.gerar_eventos_serie(v_s1);
    if v_num2 <> 0 then v_falhas := v_falhas || format('1.ª regeneração criou %s', v_num2); end if;
    v_num2 := public.gerar_eventos_serie(v_s1);
    if v_num2 <> 0 then v_falhas := v_falhas || format('2.ª regeneração criou %s', v_num2); end if;
    select count(*) into v_num2 from public.events where series_id = v_s1;
    if v_num2 <> v_num then v_falhas := v_falhas || format('%s treinos, antes %s', v_num2, v_num); end if;
    if exists (select 1 from public.events where series_id = v_s1 and data = v_dia) then
      v_falhas := v_falhas || 'voltou a gerar o dia original'::text;
    end if;
    select alterado::text || ' ' || data_original into v_txt from public.events where id = v_id;
    if v_txt is distinct from 'true ' || v_dia then v_falhas := v_falhas || format('movido: %s', v_txt); end if;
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
  n := 10; teste := 'encurtar a data_fim apaga os treinos depois do novo fim, menos os que têm presenças';
  begin
    perform pg_temp._cenario_series();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    -- Dias úteis de 02 a 13/06/2041 (10/06 é feriado)
    insert into public.training_series (id, team_id, dias_semana, hora_inicio, local, data_inicio, data_fim)
    values (v_s1, v_g1, '{1,2,3,4,5}', '18:30', 'Pavilhão RLS', '2041-06-03', '2041-06-14');
    select id into v_id from public.events where series_id = v_s1 and data = '2041-06-12';
    reset role;
    perform set_config('request.jwt.claims', '', true);
    insert into public.attendances (event_id, athlete_id, status) values (v_id, v_at, 'confirmado');
    perform pg_temp._como(v_a);
    update public.training_series set data_fim = '2041-06-06' where id = v_s1;
    select array_agg(data order by data) into v_datas from public.events where series_id = v_s1;
    if v_datas is distinct from array['2041-06-03', '2041-06-04', '2041-06-05', '2041-06-06', '2041-06-12']::date[] then
      v_falhas := v_falhas || format('datas: %s', v_datas);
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
  n := 11; teste := 'apagar a série: saem os treinos futuros sem presenças (exceções incluídas); ficam soltos os passados e os que têm presenças; o cliente não apaga um treino da série';
  begin
    perform pg_temp._cenario_series();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    insert into public.training_series (id, team_id, dias_semana, hora_inicio, local, data_inicio, data_fim)
    values (v_s1, v_g1, '{1}', '18:30', 'Pavilhão RLS', '2041-05-01', '2041-05-31');
    select id into v_id  from public.events where series_id = v_s1 order by data limit 1;
    select id into v_id2 from public.events where series_id = v_s1 order by data limit 1 offset 1;
    update public.events set local = 'Outro pavilhão' where id = v_id2;  -- exceção
    -- Nem o treinador nem o coordenador apagam um treino da série
    begin
      delete from public.events where id = v_id2;
      v_falhas := v_falhas || 'A apagou um treino da série'::text;
    exception when sqlstate '23001' then null;
    end;
    reset role;
    perform pg_temp._como(v_coord);
    begin
      delete from public.events where id = v_id2;
      v_falhas := v_falhas || 'o coordenador apagou um treino da série'::text;
    exception when sqlstate '23001' then null;
    end;
    reset role;
    perform set_config('request.jwt.claims', '', true);
    insert into public.attendances (event_id, athlete_id, status) values (v_id, v_at, 'confirmado');
    insert into public.events (id, team_id, tipo, series_id, data, data_original, hora, local)
    values ('7e570000-0000-4000-8000-0000000005e9', v_g1, 'treino', v_s1,
            public.hoje_lisboa() - 3, public.hoje_lisboa() - 3, '18:30', 'Pavilhão RLS');

    perform pg_temp._como(v_a);
    delete from public.training_series where id = v_s1;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || 'A não apagou a série'::text; end if;
    reset role;
    perform set_config('request.jwt.claims', '', true);
    select string_agg(id::text || '=' || coalesce(series_id::text, 'null'), ', ' order by data) into v_txt
    from public.events where team_id = v_g1;
    if v_txt is distinct from format('%s=null, %s=null', '7e570000-0000-4000-8000-0000000005e9', v_id) then
      v_falhas := v_falhas || format('ficaram: %s', v_txt);
    end if;

    -- Um evento solto (sem série) apaga-se normalmente
    perform pg_temp._como(v_a);
    delete from public.events where id = '7e570000-0000-4000-8000-0000000005e9';
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || 'A não apagou um evento solto'::text; end if;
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
  n := 12; teste := 'events: series_id, data_original e alterado não vêm do cliente; o tipo de um treino da série não muda; CHECK de estado, casa_fora e motivo';
  begin
    perform pg_temp._cenario_series();
    v_falhas := '{}';
    insert into public.training_series (id, team_id, dias_semana, hora_inicio, local, data_inicio, data_fim)
    values (v_s1, v_g1, '{1}', '18:30', 'Pavilhão RLS', '2041-05-01', '2041-05-31');
    select id into v_id from public.events where series_id = v_s1 order by data limit 1;
    perform pg_temp._como(v_a);
    begin
      insert into public.events (team_id, tipo, data, hora_inicio, local, series_id)
      values (v_g1, 'treino', '2041-05-02', '18:30', 'P', v_s1);
      v_falhas := v_falhas || 'inseriu series_id'::text;
    exception when insufficient_privilege then null;
    end;
    begin
      update public.events set data_original = '2041-05-02' where id = v_id;
      v_falhas := v_falhas || 'alterou data_original'::text;
    exception when insufficient_privilege then null;
    end;
    begin
      update public.events set alterado = false where id = v_id;
      v_falhas := v_falhas || 'alterou alterado'::text;
    exception when insufficient_privilege then null;
    end;
    begin
      update public.events set tipo = 'jogo' where id = v_id;
      v_falhas := v_falhas || 'mudou o tipo de um treino da série'::text;
    exception when check_violation then null;
    end;
    begin
      update public.events set estado = 'adiado' where id = v_id;
      v_falhas := v_falhas || 'aceitou estado adiado'::text;
    exception when check_violation then null;
    end;
    begin
      update public.events set motivo_cancelamento = 'x' where id = v_id;
      v_falhas := v_falhas || 'aceitou motivo num treino agendado'::text;
    exception when check_violation then null;
    end;
    begin
      insert into public.events (team_id, tipo, data, hora_inicio, local, adversario, casa_fora)
      values (v_g1, 'jogo', '2041-05-03', '11:00', 'P', 'X', 'neutro');
      v_falhas := v_falhas || 'aceitou casa_fora neutro'::text;
    exception when check_violation then null;
    end;
    -- Treinador sem escrita em equipa aprovada (A6)
    begin
      insert into public.events (team_id, tipo, data, hora_inicio, local) values (v_g3, 'treino', '2041-05-02', '18:30', 'P');
      v_falhas := v_falhas || 'A criou um evento na equipa aprovada'::text;
    exception when insufficient_privilege then null;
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
  n := 13; teste := 'compatibilidade com o main: um evento escrito com hora/oponente/descricao fica com hora_inicio/adversario/notas, e vice-versa; o select do calendário do main funciona';
  begin
    perform pg_temp._cenario_series();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    -- Como o código antigo
    insert into public.events (id, team_id, tipo, data, hora, local, oponente, descricao)
    values ('7e570000-0000-4000-8000-0000000005e1', v_g1, 'jogo', '2041-05-04', '11:00', 'P', 'Adv', 'Desc');
    -- Como o código novo
    insert into public.events (id, team_id, tipo, data, hora_inicio, hora_fim, local, adversario, casa_fora, notas)
    values ('7e570000-0000-4000-8000-0000000005e2', v_g1, 'jogo', '2041-05-05', '15:00', '17:00', 'P', 'Adv2', 'casa', 'Notas');
    select string_agg(concat_ws('|', hora, hora_inicio, oponente, adversario, descricao, notas, estado, alterado, criado_por = v_a), ' ; ' order by data)
    into v_txt from public.events
    where id in ('7e570000-0000-4000-8000-0000000005e1', '7e570000-0000-4000-8000-0000000005e2');
    if v_txt is distinct from '11:00:00|11:00:00|Adv|Adv|Desc|Desc|agendado|f|t ; 15:00:00|15:00:00|Adv2|Adv2|Notas|Notas|agendado|f|t' then
      v_falhas := v_falhas || format('inserção: %s', v_txt);
    end if;
    update public.events set hora = '12:00', oponente = 'Adv B' where id = '7e570000-0000-4000-8000-0000000005e1';
    update public.events set hora_inicio = '16:00', notas = 'N2' where id = '7e570000-0000-4000-8000-0000000005e2';
    select string_agg(concat_ws('|', hora, hora_inicio, oponente, adversario, descricao, notas), ' ; ' order by data)
    into v_txt from public.events
    where id in ('7e570000-0000-4000-8000-0000000005e1', '7e570000-0000-4000-8000-0000000005e2');
    if v_txt is distinct from '12:00:00|12:00:00|Adv B|Adv B|Desc|Desc ; 16:00:00|16:00:00|Adv2|Adv2|N2|N2' then
      v_falhas := v_falhas || format('atualização: %s', v_txt);
    end if;
    -- Select do calendário do main (main.js, loadEvents)
    perform id, tipo, data, hora, local, oponente, descricao from public.events where team_id = v_g1;
    -- E o treinador apaga um evento solto
    delete from public.events where id = '7e570000-0000-4000-8000-0000000005e1';
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || 'não apagou o evento solto'::text; end if;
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

select * from pg_temp.testes_rls_series_treinos();
