-- =============================================================================
-- Testes da tarefa 4.3 (exceções e cancelamentos de treinos).
-- =============================================================================
-- Como correr: colar o ficheiro TODO no SQL Editor do LVC-dev e carregar em Run
-- (ou: psql "$DEV_DB_URL" -f supabase/tests/rls_excecoes_cancelamentos.sql),
-- depois de aplicar a migração 20261224100000_excecoes_cancelamentos.
-- Resultado: uma tabela com uma linha por teste (✅ passou / ❌ falhou, com o
-- detalhe do erro) e uma última linha com o resumo.
--
-- Não deixa nada na base de dados: cada teste corre num bloco que termina com
-- um erro propositado (SQLSTATE LVC00), o que desfaz tudo o que o teste criou.
-- As funções auxiliares ficam em pg_temp e desaparecem com a sessão.
--
-- Os papéis são simulados como no PostgREST (set local role e
-- request.jwt.claims). pg_temp._tenta corre um comando como um utilizador
-- (null = anon) e devolve 'N linhas' ou o SQLSTATE do erro.
--
-- O cenário usa uma época de teste no futuro (2040/41), para os treinos
-- gerados não dependerem do dia em que o teste corre.
-- =============================================================================

create or replace function pg_temp._conta(
  p_id uuid, p_username text, p_app jsonb default '{}', p_user jsonb default '{}'
) returns void language sql as $$
  insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, aud, role)
  values (p_id, p_username || '@lvc.local', p_app, p_user, 'authenticated', 'authenticated');
$$;

create or replace function pg_temp._tenta(p_id uuid, p_sql text)
returns text language plpgsql as $$
declare
  v_papel text := case when p_id is null then 'anon' else 'authenticated' end;
  v_n     integer;
  v_res   text;
begin
  begin
    perform set_config('request.jwt.claims',
      json_strip_nulls(json_build_object('sub', p_id, 'role', v_papel))::text, true);
    execute format('set local role %I', v_papel);
    execute p_sql;
    get diagnostics v_n = row_count;
    v_res := v_n || ' linhas';
  exception when others then
    v_res := sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_res;
end;
$$;

-- Cenário (criado como postgres):
--   treinadores A e C; coordenador. Época de teste 2040/41, não atual.
--   G1 (ativa): A, série S1; G2 (ativa): C, série S2. As duas séries são às
--   segundas, 18:30–20:00, de 1 a 19/05/2041: treinos a 6 e a 13.
--   E1 e E2: os treinos de S1; F1: o 1.º de S2.
--   Atleta "RLS Exceção Um" inscrita em G1.
create or replace function pg_temp._cenario_exc() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000006a1', 'rls_teste_ex_treinador_a', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000006a3', 'rls_teste_ex_treinador_c', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000006a4', 'rls_teste_ex_coordenador', '{"role":"coordenador"}');

  insert into public.epocas (id, nome, data_inicio, data_fim) values
    ('7e570000-0000-4000-8000-0000000006f1', '2040/41', '2040-09-01', '2041-08-31');
  insert into public.teams (id, epoca_id, nome, escalao, estado) values
    ('7e570000-0000-4000-8000-0000000006c1', '7e570000-0000-4000-8000-0000000006f1', 'RLS Exceção Eq 1', 'juvenis',   'ativa'),
    ('7e570000-0000-4000-8000-0000000006c2', '7e570000-0000-4000-8000-0000000006f1', 'RLS Exceção Eq 2', 'iniciados', 'ativa');
  insert into public.team_coaches (team_id, user_id) values
    ('7e570000-0000-4000-8000-0000000006c1', '7e570000-0000-4000-8000-0000000006a1'),
    ('7e570000-0000-4000-8000-0000000006c2', '7e570000-0000-4000-8000-0000000006a3');

  insert into public.athletes (id, nome) values ('7e570000-0000-4000-8000-0000000006b1', 'RLS Exceção Um');
  insert into public.athlete_teams (athlete_id, team_id, numero, entrada_em) values
    ('7e570000-0000-4000-8000-0000000006b1', '7e570000-0000-4000-8000-0000000006c1', 1, '2040-09-01');

  insert into public.training_series (id, team_id, dias_semana, hora_inicio, hora_fim, local, data_inicio, data_fim) values
    ('7e570000-0000-4000-8000-0000000006d1', '7e570000-0000-4000-8000-0000000006c1', '{1}', '18:30', '20:00', 'Pavilhão RLS', '2041-05-01', '2041-05-19'),
    ('7e570000-0000-4000-8000-0000000006d2', '7e570000-0000-4000-8000-0000000006c2', '{1}', '18:30', '20:00', 'Pavilhão RLS', '2041-05-01', '2041-05-19');
  -- UUID fixos nos treinos gerados, para os testes
  update public.events set id = '7e570000-0000-4000-8000-0000000006e1' where series_id = '7e570000-0000-4000-8000-0000000006d1' and data = '2041-05-06';
  update public.events set id = '7e570000-0000-4000-8000-0000000006e2' where series_id = '7e570000-0000-4000-8000-0000000006d1' and data = '2041-05-13';
  update public.events set id = '7e570000-0000-4000-8000-0000000006e3' where series_id = '7e570000-0000-4000-8000-0000000006d2' and data = '2041-05-06';
end;
$$;

create or replace function pg_temp.testes_rls_excecoes()
returns table (n int, teste text, resultado text, detalhe text)
language plpgsql
as $$
declare
  c_ok     constant text := '✅ passou';
  c_falha  constant text := '❌ falhou';
  v_a      constant uuid := '7e570000-0000-4000-8000-0000000006a1';
  v_c      constant uuid := '7e570000-0000-4000-8000-0000000006a3';
  v_coord  constant uuid := '7e570000-0000-4000-8000-0000000006a4';
  v_ep     constant uuid := '7e570000-0000-4000-8000-0000000006f1';
  v_g1     constant uuid := '7e570000-0000-4000-8000-0000000006c1';
  v_g2     constant uuid := '7e570000-0000-4000-8000-0000000006c2';
  v_at     constant uuid := '7e570000-0000-4000-8000-0000000006b1';
  v_s1     constant uuid := '7e570000-0000-4000-8000-0000000006d1';
  v_s2     constant uuid := '7e570000-0000-4000-8000-0000000006d2';
  v_e1     constant uuid := '7e570000-0000-4000-8000-0000000006e1';
  v_e2     constant uuid := '7e570000-0000-4000-8000-0000000006e2';
  v_f1     constant uuid := '7e570000-0000-4000-8000-0000000006e3';
  v_solto  constant uuid := '7e570000-0000-4000-8000-0000000006e9';
  v_total  int := 0;
  v_passou int := 0;
  v_txt    text;
  v_num    int;
  v_falhas text[];
begin
  -- ---------------------------------------------------------------------------
  n := 1; teste := 'privilégios: as funções de trigger não têm EXECUTE para anon e authenticated; anon não mexe em eventos nem em presenças';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_exc();
    if exists (select 1 from unnest(array['public.events_validar()', 'public.attendances_impedir_evento_cancelado()']) f(nome),
                    unnest(array['anon', 'authenticated']) r(papel)
               where has_function_privilege(r.papel, f.nome, 'EXECUTE')) then
      v_falhas := v_falhas || 'anon ou authenticated executa uma função de trigger'::text;
    end if;
    v_txt := pg_temp._tenta(null, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''Pavilhão ocupado'' where id = %L', v_e1));
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('anon cancela: %s', v_txt); end if;
    v_txt := pg_temp._tenta(null, 'delete from public.attendances');
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('anon apaga presenças: %s', v_txt); end if;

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
  n := 2; teste := 'o treinador cancela com motivo um treino da sua equipa ativa e anula: não desaparece, o motivo sai, e não fica como exceção se a série não mudou';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_exc();
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''Pavilhão ocupado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('cancelar: %s', v_txt); end if;
    select concat_ws('|', estado, motivo_cancelamento, alterado) into v_txt from public.events where id = v_e1;
    if v_txt is distinct from 'cancelado|Pavilhão ocupado|f' then v_falhas := v_falhas || format('cancelado: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''agendado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('anular: %s', v_txt); end if;
    select concat_ws('|', estado, motivo_cancelamento, alterado) into v_txt from public.events where id = v_e1;
    if v_txt is distinct from 'agendado|f' then v_falhas := v_falhas || format('anulado: %s', v_txt); end if;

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
  n := 3; teste := 'o motivo é obrigatório (sem motivo, vazio ou só espaços) e só existe nos cancelados';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_exc();
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''cancelado'' where id = %L', v_e1));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('sem motivo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''cancelado'', motivo_cancelamento = '''' where id = %L', v_e1));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('vazio: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''   '' where id = %L', v_e1));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('espaços: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set motivo_cancelamento = ''x'' where id = %L', v_e1));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('agendado com motivo: %s', v_txt); end if;
    select concat_ws('|', estado, motivo_cancelamento, alterado) into v_txt from public.events where id = v_e1;
    if v_txt is distinct from 'agendado|f' then v_falhas := v_falhas || format('ficou: %s', v_txt); end if;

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
  n := 4; teste := 'permissões: o treinador de outra equipa e o de uma equipa não ativa não cancelam nem alteram; o coordenador sim';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_exc();
    v_txt := pg_temp._tenta(v_c, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''Pavilhão ocupado'' where id = %L', v_e1));
    if v_txt is distinct from '0 linhas' then v_falhas := v_falhas || format('outro treinador cancela: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_c, format('update public.events set hora_inicio = ''17:00'' where id = %L', v_e1));
    if v_txt is distinct from '0 linhas' then v_falhas := v_falhas || format('outro treinador altera: %s', v_txt); end if;
    update public.teams set estado = 'arquivada' where id = v_g2;
    v_txt := pg_temp._tenta(v_c, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''Pavilhão ocupado'' where id = %L', v_f1));
    if v_txt is distinct from '0 linhas' then v_falhas := v_falhas || format('equipa arquivada: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''Pavilhão ocupado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('coordenador cancela: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_c, format('update public.events set estado = ''agendado'' where id = %L', v_e1));
    if v_txt is distinct from '0 linhas' then v_falhas := v_falhas || format('outro treinador anula: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, format('update public.events set estado = ''agendado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('coordenador anula: %s', v_txt); end if;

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
  n := 5; teste := 'mudar a data, a hora e o local só de um treino: fica como exceção, os outros não mudam e a coluna hora acompanha';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_exc();
    v_txt := pg_temp._tenta(v_a, format('update public.events set data = data + 1, hora_inicio = ''17:00'', hora_fim = ''18:30'', local = '' Outro '' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('alterar: %s', v_txt); end if;
    select concat_ws('|', data - data_original, hora, hora_inicio, hora_fim, local, alterado) into v_txt from public.events where id = v_e1;
    if v_txt is distinct from '1|17:00:00|17:00:00|18:30:00|Outro|t' then v_falhas := v_falhas || format('alterado: %s', v_txt); end if;
    select count(*) into v_num from public.events where series_id = v_s1 and id <> v_e1 and (alterado or hora_inicio <> '18:30' or data <> data_original);
    if v_num <> 0 then v_falhas := v_falhas || format('%s outros treinos mudaram', v_num); end if;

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
  n := 6; teste := 'editar a série e criar uma pausa não mexe nos cancelados nem nos alterados, e não gera outro treino nesses dias';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_exc();
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''Pavilhão ocupado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('cancelar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set hora_inicio = ''17:00'' where id = %L', v_e2));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('alterar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.training_series set hora_inicio = ''19:00'' where id = %L', v_s1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('editar a série: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, format('insert into public.epoca_pausas (epoca_id, nome, tipo, data_inicio, data_fim) values (%L, ''RLS pausa'', ''ferias'', ''2041-05-01'', ''2041-05-31'')', v_ep));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('pausa: %s', v_txt); end if;
    select string_agg(concat_ws(' ', estado, hora_inicio, alterado), ', ' order by data) into v_txt from public.events where series_id = v_s1;
    if v_txt is distinct from 'cancelado 18:30:00 f, agendado 17:00:00 t' then v_falhas := v_falhas || format('treinos da série: %s', v_txt); end if;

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
  n := 7; teste := 'anular depois de a série mudar de hora: o treino volta como exceção e a edição seguinte da série não o muda';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_exc();
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''Pavilhão ocupado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('cancelar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.training_series set hora_inicio = ''19:00'' where id = %L', v_s1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('mudar a série: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''agendado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('anular: %s', v_txt); end if;
    select concat_ws('|', estado, motivo_cancelamento, alterado) into v_txt from public.events where id = v_e1;
    if v_txt is distinct from 'agendado|t' then v_falhas := v_falhas || format('anulado: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.training_series set hora_inicio = ''19:30'' where id = %L', v_s1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('mudar outra vez: %s', v_txt); end if;
    select hora_inicio::text into v_txt from public.events where id = v_e1;
    if v_txt is distinct from '18:30:00' then v_falhas := v_falhas || format('hora: %s', v_txt); end if;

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
  n := 8; teste := 'anular depois de a série perder o dia, ou de haver uma pausa nova: volta como exceção e não é apagado';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_exc();
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''Pavilhão ocupado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('cancelar 1: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_c, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''Pavilhão ocupado'' where id = %L', v_f1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('cancelar 2: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.training_series set dias_semana = ''{2}'' where id = %L', v_s1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('mudar os dias: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, format('insert into public.epoca_pausas (epoca_id, nome, tipo, data_inicio, data_fim) values (%L, ''RLS pausa'', ''ferias'', ''2041-05-01'', ''2041-05-31'')', v_ep));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('pausa: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''agendado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('anular 1: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_c, format('update public.events set estado = ''agendado'' where id = %L', v_f1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('anular 2: %s', v_txt); end if;
    perform public.gerar_eventos_serie(v_s1);
    perform public.gerar_eventos_serie(v_s2);
    select string_agg(concat_ws('|', estado, alterado), ', ') into v_txt from public.events where id in (v_e1, v_f1);
    if v_txt is distinct from 'agendado|t, agendado|t' then v_falhas := v_falhas || format('depois de gerar: %s', v_txt); end if;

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
  n := 9; teste := 'a nova data tem de ficar dentro da época (limites incluídos); um treino solto não tem esse limite';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_exc();
    v_txt := pg_temp._tenta(v_a, format('update public.events set data = ''2041-09-01'' where id = %L', v_e1));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('depois da época: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, format('update public.events set data = ''2040-08-31'' where id = %L', v_e1));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('antes da época: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set data = ''2041-08-31'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('último dia: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('insert into public.events (id, team_id, tipo, data, hora_inicio, local) values (%L, %L, ''treino'', ''2041-05-10'', ''10:00'', ''P'')', v_solto, v_g1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('criar solto: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set data = ''2041-09-01'' where id = %L', v_solto));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('mudar solto: %s', v_txt); end if;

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
  n := 10; teste := 'presenças de um treino cancelado: ficam guardadas, ninguém as cria, altera ou apaga (nem as passa para lá); depois de anular voltam a mudar';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_exc();
    v_txt := pg_temp._tenta(v_a, format('insert into public.attendances (event_id, athlete_id, status) values (%L, %L, ''confirmado'')', v_e1, v_at));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('marcar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('insert into public.attendances (event_id, athlete_id, status) values (%L, %L, ''confirmado'')', v_e2, v_at));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('marcar noutro: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''Pavilhão ocupado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('cancelar com presenças: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('insert into public.attendances (event_id, athlete_id, status) values (%L, %L, ''confirmado'')', v_e1, v_at));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('criar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set status = ''ausente'' where event_id = %L', v_e1));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('alterar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('delete from public.attendances where event_id = %L', v_e1));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('apagar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, format('delete from public.attendances where event_id = %L', v_e1));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('coordenador apaga: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set event_id = %L where event_id = %L', v_e1, v_e2));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('passar para o cancelado: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set status = ''ausente'' where event_id = %L', v_e2));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('treino não cancelado: %s', v_txt); end if;
    select string_agg(status, ',') into v_txt from public.attendances where event_id = v_e1;
    if v_txt is distinct from 'confirmado' then v_falhas := v_falhas || format('guardadas: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''agendado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('anular: %s', v_txt); end if;
    select string_agg(status, ',') into v_txt from public.attendances where event_id = v_e1;
    if v_txt is distinct from 'confirmado' then v_falhas := v_falhas || format('intactas: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set status = ''ausente'' where event_id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('alterar depois: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('delete from public.attendances where event_id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('apagar depois: %s', v_txt); end if;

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
  n := 11; teste := 'apagar a série: saem os cancelados sem presenças; o cancelado com presenças fica solto, com o motivo';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_exc();
    v_txt := pg_temp._tenta(v_a, format('insert into public.attendances (event_id, athlete_id, status) values (%L, %L, ''confirmado'')', v_e1, v_at));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('marcar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''Pavilhão ocupado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('cancelar 1: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''Pavilhão ocupado'' where id = %L', v_e2));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('cancelar 2: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('delete from public.training_series where id = %L', v_s1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('apagar a série: %s', v_txt); end if;
    select string_agg(concat_ws('|', series_id is null, estado, motivo_cancelamento), ', ') into v_txt from public.events where id in (v_e1, v_e2);
    if v_txt is distinct from 't|cancelado|Pavilhão ocupado' then v_falhas := v_falhas || format('eventos: %s', v_txt); end if;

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

select * from pg_temp.testes_rls_excecoes();
