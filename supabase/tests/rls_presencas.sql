-- =============================================================================
-- Testes da tarefa 5.1 (presenças com 5 estados e registo de alterações).
-- =============================================================================
-- Como correr: colar o ficheiro TODO no SQL Editor do LVC-dev e carregar em Run
-- (ou: psql "$DEV_DB_URL" -f supabase/tests/rls_presencas.sql), depois de
-- aplicar a migração 20261229100000_presencas_registo.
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

-- Upsert como o do PostgREST (a app grava assim): o UPDATE inclui a chave.
create or replace function pg_temp._upsert(p_event uuid, p_athlete uuid, p_estado text, p_motivo text)
returns text language sql as $$
  select format('insert into public.attendances (event_id, athlete_id, estado, motivo) values (%L, %L, %L, %L)
    on conflict (event_id, athlete_id) do update set event_id = excluded.event_id,
      athlete_id = excluded.athlete_id, estado = excluded.estado, motivo = excluded.motivo',
    p_event, p_athlete, p_estado, p_motivo);
$$;

-- Registo de um evento, por ordem: 'operação:antes>depois:motivo antes>depois:autor'
-- (o autor são os 2 últimos caracteres do uuid).
create or replace function pg_temp._registo(p_event uuid)
returns text language sql as $$
  select string_agg(format('%s:%s>%s:%s>%s:%s', operacao, estado_antes, estado_depois,
                           motivo_antes, motivo_depois, right(alterado_por::text, 2)), ' ' order by id)
  from public.attendance_log where event_id = p_event;
$$;

-- Cenário (criado como postgres):
--   treinadores A e C; coordenador. Época de teste 2040/41, não atual.
--   G1 (ativa): A, série S1 às segundas, 18:30–20:00, de 1 a 19/05/2041:
--   treinos E1 (06/05) e E2 (13/05). G2 (ativa): C, treino F1 (06/05).
--   Atletas de G1: Um (toda a época), Dois (só de 01/05 a 06/05), Três (desde
--   07/05). De G2: Quatro.
create or replace function pg_temp._cenario_pre() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000007a1', 'rls_teste_pr_treinador_a', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000007a3', 'rls_teste_pr_treinador_c', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000007a4', 'rls_teste_pr_coordenador', '{"role":"coordenador"}');

  insert into public.epocas (id, nome, data_inicio, data_fim) values
    ('7e570000-0000-4000-8000-0000000007f1', '2040/41', '2040-09-01', '2041-08-31');
  insert into public.teams (id, epoca_id, nome, escalao, estado) values
    ('7e570000-0000-4000-8000-0000000007c1', '7e570000-0000-4000-8000-0000000007f1', 'RLS Presença Eq 1', 'juvenis',   'ativa'),
    ('7e570000-0000-4000-8000-0000000007c2', '7e570000-0000-4000-8000-0000000007f1', 'RLS Presença Eq 2', 'iniciados', 'ativa');
  insert into public.team_coaches (team_id, user_id) values
    ('7e570000-0000-4000-8000-0000000007c1', '7e570000-0000-4000-8000-0000000007a1'),
    ('7e570000-0000-4000-8000-0000000007c2', '7e570000-0000-4000-8000-0000000007a3');

  insert into public.athletes (id, nome) values
    ('7e570000-0000-4000-8000-0000000007b1', 'RLS Presença Um'), ('7e570000-0000-4000-8000-0000000007b2', 'RLS Presença Dois'),
    ('7e570000-0000-4000-8000-0000000007b3', 'RLS Presença Três'), ('7e570000-0000-4000-8000-0000000007b4', 'RLS Presença Quatro');
  insert into public.athlete_teams (athlete_id, team_id, entrada_em, saida_em) values
    ('7e570000-0000-4000-8000-0000000007b1', '7e570000-0000-4000-8000-0000000007c1', '2040-09-01', null),
    ('7e570000-0000-4000-8000-0000000007b2', '7e570000-0000-4000-8000-0000000007c1', '2041-05-01', '2041-05-06'),
    ('7e570000-0000-4000-8000-0000000007b3', '7e570000-0000-4000-8000-0000000007c1', '2041-05-07', null),
    ('7e570000-0000-4000-8000-0000000007b4', '7e570000-0000-4000-8000-0000000007c2', '2040-09-01', null);

  insert into public.training_series (id, team_id, dias_semana, hora_inicio, hora_fim, local, data_inicio, data_fim) values
    ('7e570000-0000-4000-8000-0000000007d1', '7e570000-0000-4000-8000-0000000007c1', '{1}', '18:30', '20:00', 'Pavilhão RLS', '2041-05-01', '2041-05-19');
  update public.events set id = '7e570000-0000-4000-8000-0000000007e1' where series_id = '7e570000-0000-4000-8000-0000000007d1' and data = '2041-05-06';
  update public.events set id = '7e570000-0000-4000-8000-0000000007e2' where series_id = '7e570000-0000-4000-8000-0000000007d1' and data = '2041-05-13';
  insert into public.events (id, team_id, tipo, data, hora_inicio, local) values
    ('7e570000-0000-4000-8000-0000000007e3', '7e570000-0000-4000-8000-0000000007c2', 'treino', '2041-05-06', '18:30', 'Pavilhão RLS');
end;
$$;

create or replace function pg_temp.testes_rls_presencas()
returns table (n int, teste text, resultado text, detalhe text)
language plpgsql
as $$
declare
  c_ok     constant text := '✅ passou';
  c_falha  constant text := '❌ falhou';
  v_a      constant uuid := '7e570000-0000-4000-8000-0000000007a1';
  v_c      constant uuid := '7e570000-0000-4000-8000-0000000007a3';
  v_coord  constant uuid := '7e570000-0000-4000-8000-0000000007a4';
  v_g1     constant uuid := '7e570000-0000-4000-8000-0000000007c1';
  v_um     constant uuid := '7e570000-0000-4000-8000-0000000007b1';
  v_dois   constant uuid := '7e570000-0000-4000-8000-0000000007b2';
  v_tres   constant uuid := '7e570000-0000-4000-8000-0000000007b3';
  v_quatro constant uuid := '7e570000-0000-4000-8000-0000000007b4';
  v_s1     constant uuid := '7e570000-0000-4000-8000-0000000007d1';
  v_e1     constant uuid := '7e570000-0000-4000-8000-0000000007e1';
  v_e2     constant uuid := '7e570000-0000-4000-8000-0000000007e2';
  v_f1     constant uuid := '7e570000-0000-4000-8000-0000000007e3';
  v_total  int := 0;
  v_passou int := 0;
  v_txt    text;
  v_fuso   text;
  v_falhas text[];
begin
  -- ---------------------------------------------------------------------------
  n := 1; teste := 'privilégios: anon não lê nem escreve; ninguém escreve no registo; as funções de trigger não têm EXECUTE; autoria fora do alcance do cliente';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    if exists (select 1 from unnest(array['public.attendances_sincronizar()', 'public.attendances_validar_inscricao()', 'public.attendances_registar()']) f(nome),
                    unnest(array['anon', 'authenticated']) r(papel)
               where has_function_privilege(r.papel, f.nome, 'EXECUTE')) then
      v_falhas := v_falhas || 'anon ou authenticated executa uma função de trigger'::text;
    end if;
    if exists (select 1 from unnest(array['attendances', 'attendance_log']) tab(nome), unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p(priv)
               where has_table_privilege('anon', 'public.' || tab.nome, p.priv)) then
      v_falhas := v_falhas || 'anon tem privilégios'::text;
    end if;
    v_txt := pg_temp._tenta(null, 'select 1 from public.attendance_log');
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('anon lê o registo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('marcar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('insert into public.attendance_log (event_id, athlete_id, team_id, operacao, alterado_por) values (%L, %L, %L, ''marcar'', %L)', v_e1, v_um, v_g1, v_c));
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('treinador escreve no registo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendance_log set alterado_por = %L', v_c));
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('treinador altera o registo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, 'delete from public.attendance_log');
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('treinador apaga o registo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, format('insert into public.attendance_log (event_id, athlete_id, team_id, operacao, alterado_por) values (%L, %L, %L, ''marcar'', %L)', v_e1, v_um, v_g1, v_c));
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('coordenador escreve no registo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, format('update public.attendance_log set alterado_por = %L', v_c));
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('coordenador altera o registo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, 'delete from public.attendance_log');
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('coordenador apaga o registo: %s', v_txt); end if;
    v_txt := pg_temp._registo(v_e1);
    if v_txt is distinct from 'marcar:>presente:>:a1' then v_falhas := v_falhas || format('registo: %s', v_txt); end if;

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
  n := 2; teste := 'cada alteração gera uma linha no registo, com o estado e o motivo antes e depois e quem a fez; gravar o mesmo não gera';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('marcar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('gravar o mesmo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, pg_temp._upsert(v_e1, v_um, 'falta_justificada', 'lesao'));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('coordenador justifica: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta_justificada', 'escola'));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('mudar o motivo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'atraso', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('atraso: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'saida_antecipada', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('saída antecipada: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('delete from public.attendances where event_id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('apagar: %s', v_txt); end if;
    v_txt := pg_temp._registo(v_e1);
    if v_txt is distinct from 'marcar:>presente:>:a1 alterar:presente>falta_justificada:>lesao:a4 alterar:falta_justificada>falta_justificada:lesao>escola:a1 alterar:falta_justificada>atraso:escola>:a1 alterar:atraso>saida_antecipada:>:a1 apagar:saida_antecipada>:>:a1' then v_falhas := v_falhas || format('registo: %s', v_txt); end if;
    select string_agg(distinct team_id::text, ',') into v_txt from public.attendance_log where event_id = v_e1;
    if v_txt is distinct from '7e570000-0000-4000-8000-0000000007c1' then v_falhas := v_falhas || format('equipa do registo: %s', v_txt); end if;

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
  n := 3; teste := 'o autor vem sempre de auth.uid(): o cliente não o pode enviar, e um valor enviado por quem tem privilégios é ignorado';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    v_txt := pg_temp._tenta(v_a, format('insert into public.attendances (event_id, athlete_id, estado, criado_por) values (%L, %L, ''presente'', %L)', v_e1, v_um, v_c));
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('enviar criado_por: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('insert into public.attendances (event_id, athlete_id, estado, criado_em) values (%L, %L, ''presente'', ''2000-01-01'')', v_e1, v_um));
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('enviar criado_em: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('marcar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set estado = ''falta'', atualizado_por = %L where event_id = %L', v_c, v_e1));
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('enviar atualizado_por: %s', v_txt); end if;
    -- Com privilégios (postgres) e a sessão de A, dizendo que foi C
    perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
    insert into public.attendances (event_id, athlete_id, estado, criado_por, atualizado_por, criado_em) values (v_e2, v_um, 'presente', v_c, v_c, '2000-01-01');
    update public.attendances set estado = 'falta', criado_por = v_c, atualizado_por = v_c where event_id = v_e2;
    perform set_config('request.jwt.claims', '', true);
    v_txt := pg_temp._registo(v_e2);
    if v_txt is distinct from 'marcar:>presente:>:a1 alterar:presente>falta:>:a1' then v_falhas := v_falhas || format('registo com autor falso: %s', v_txt); end if;
    select concat_ws('|', right(criado_por::text, 2), right(atualizado_por::text, 2), criado_em > '2001-01-01') into v_txt from public.attendances where event_id = v_e2;
    if v_txt is distinct from 'a1|a1|t' then v_falhas := v_falhas || format('autoria com autor falso: %s', v_txt); end if;
    -- Sem sessão (manutenção), o autor fica vazio
    update public.attendances set estado = 'presente' where event_id = v_e2;
    select string_agg(coalesce(right(alterado_por::text, 2), '-'), ',' order by id) into v_txt from public.attendance_log where event_id = v_e2;
    if v_txt is distinct from 'a1,a1,-' then v_falhas := v_falhas || format('manutenção: %s', v_txt); end if;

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
  n := 4; teste := 'apagar uma conta não é bloqueado: a autoria e o registo ficam, sem autor, e não aparecem linhas novas no registo';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('marcar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('alterar: %s', v_txt); end if;
    delete from public.users where id = v_a;
    select concat_ws('|', estado, coalesce(criado_por::text, '-'), coalesce(atualizado_por::text, '-')) into v_txt from public.attendances where event_id = v_e1;
    if v_txt is distinct from 'falta|-|-' then v_falhas := v_falhas || format('presença: %s', v_txt); end if;
    v_txt := pg_temp._registo(v_e1);
    if v_txt is distinct from 'marcar:>presente:>: alterar:presente>falta:>:' then v_falhas := v_falhas || format('registo: %s', v_txt); end if;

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
  n := 5; teste := 'leitura do registo: o treinador vê o das suas equipas, o coordenador vê todos';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('A marca: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_c, pg_temp._upsert(v_f1, v_quatro, 'falta', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('C marca: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('select 1 from public.attendance_log where event_id in (%L, %L)', v_e1, v_f1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('A lê: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('select 1 from public.attendance_log where event_id = %L', v_f1));
    if v_txt is distinct from '0 linhas' then v_falhas := v_falhas || format('A lê o de C: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_c, format('select 1 from public.attendance_log where event_id in (%L, %L)', v_e1, v_f1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('C lê: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, format('select 1 from public.attendance_log where event_id in (%L, %L)', v_e1, v_f1));
    if v_txt is distinct from '2 linhas' then v_falhas := v_falhas || format('coordenador lê: %s', v_txt); end if;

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
  n := 6; teste := 'o treinador só marca nas suas equipas; o coordenador em todas';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    v_txt := pg_temp._tenta(v_c, pg_temp._upsert(v_e1, v_um, 'presente', null));
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('C marca em G1: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_f1, v_quatro, 'presente', null));
    if v_txt is distinct from '42501' then v_falhas := v_falhas || format('A marca em G2: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, pg_temp._upsert(v_e1, v_um, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('coordenador em G1: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, pg_temp._upsert(v_f1, v_quatro, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('coordenador em G2: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_c, format('update public.attendances set estado = ''falta'' where event_id = %L', v_e1));
    if v_txt is distinct from '0 linhas' then v_falhas := v_falhas || format('C altera em G1: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_c, format('delete from public.attendances where event_id = %L', v_e1));
    if v_txt is distinct from '0 linhas' then v_falhas := v_falhas || format('C apaga em G1: %s', v_txt); end if;
    v_txt := pg_temp._registo(v_e1);
    if v_txt is distinct from 'marcar:>presente:>:a4' then v_falhas := v_falhas || format('registo: %s', v_txt); end if;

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
  n := 7; teste := 'só atletas inscritas na data do evento: a entrada e a saída contam; antes, depois e noutra equipa são recusadas, para todos os papéis';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_dois, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('no dia da saída: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e2, v_dois, 'presente', null));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('depois da saída: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_tres, 'presente', null));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('antes da entrada: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e2, v_tres, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('depois da entrada: %s', v_txt); end if;
    update public.athlete_teams set entrada_em = '2041-05-06' where athlete_id = v_tres;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_tres, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('no dia da entrada: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_quatro, 'presente', null));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('atleta de outra equipa: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, pg_temp._upsert(v_e1, v_quatro, 'presente', null));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('coordenador, atleta de outra equipa: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('insert into public.attendances (event_id, athlete_id, status) values (%L, %L, ''confirmado'')', v_e2, v_dois));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('pelo status antigo: %s', v_txt); end if;
    begin
      insert into public.attendances (event_id, athlete_id, estado) values (v_e2, v_dois, 'presente');
      v_falhas := v_falhas || 'postgres marcou fora da inscrição'::text;
    exception when check_violation then null;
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
  n := 8; teste := 'a data do evento é a de Lisboa (date): o fuso da sessão não muda o resultado';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    foreach v_fuso in array array['UTC', 'Europe/Lisbon', 'Pacific/Auckland', 'America/Los_Angeles'] loop
      perform set_config('TimeZone', v_fuso, true);
      v_txt := concat_ws(' ', pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_dois, 'presente', null)), pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_tres, 'presente', null)),
                              pg_temp._tenta(v_a, pg_temp._upsert(v_e2, v_dois, 'presente', null)), pg_temp._tenta(v_a, pg_temp._upsert(v_e2, v_tres, 'presente', null)));
      if v_txt is distinct from '1 linhas 23514 23514 1 linhas' then v_falhas := v_falhas || format('%s: %s', v_fuso, v_txt); end if;
      delete from public.attendances where event_id in (v_e1, v_e2);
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
  n := 9; teste := 'uma presença já marcada fica e pode ser corrigida ou apagada se a inscrição mudar depois; não muda de evento nem de atleta';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e2, v_um, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('marcar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.athlete_teams set saida_em = ''2041-05-10'' where athlete_id = %L', v_um));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('registar a saída: %s', v_txt); end if;
    select concat_ws('|', estado, motivo, status) into v_txt from public.attendances where event_id = v_e2 and athlete_id = v_um;
    if v_txt is distinct from 'presente|confirmado' then v_falhas := v_falhas || format('fica: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e2, v_um, 'falta', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('corrigir: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set event_id = %L where event_id = %L', v_e1, v_e2));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('mudar de evento: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set athlete_id = %L where event_id = %L', v_tres, v_e2));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('mudar de atleta: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('delete from public.attendances where event_id = %L', v_e2));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('apagar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e2, v_um, 'presente', null));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('marcar outra vez: %s', v_txt); end if;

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
  n := 10; teste := 'estados e motivos: só os da lista; motivo obrigatório na falta justificada e proibido nos outros; uma presença por atleta e evento';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'confirmado', null));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('estado fora da lista: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta_justificada', null));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('justificada sem motivo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta_justificada', 'transporte'));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('motivo fora da lista: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'presente', 'doenca'));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('presente com motivo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta', 'doenca'));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('falta com motivo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'atraso', 'doenca'));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('atraso com motivo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'saida_antecipada', 'doenca'));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('saida_antecipada com motivo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('insert into public.attendances (event_id, athlete_id) values (%L, %L)', v_e1, v_um));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('sem estado: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta_justificada', 'doenca'));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('doenca: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta_justificada', 'escola'));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('escola: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta_justificada', 'lesao'));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('lesao: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta_justificada', 'outro'));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('outro: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('insert into public.attendances (event_id, athlete_id, estado) values (%L, %L, ''presente'')', v_e1, v_um));
    if v_txt is distinct from '23505' then v_falhas := v_falhas || format('repetida: %s', v_txt); end if;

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
  n := 11; teste := 'compatível com o código do main: escreve status e justification_id e os estados novos seguem, com registo';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    v_txt := pg_temp._tenta(v_a, format('insert into public.attendances (event_id, athlete_id, status, marcado_em, confirmado_em) values (%L, %L, %L, now(), now())', v_e1, v_um, 'confirmado'));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('confirmado: %s', v_txt); end if;
    select concat_ws('|', estado, motivo, status) into v_txt from public.attendances where event_id = v_e1 and athlete_id = v_um;
    if v_txt is distinct from 'presente|confirmado' then v_falhas := v_falhas || format('presente: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set status = %L, confirmado_em = now() where event_id = %L', 'ausente', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('ausente: %s', v_txt); end if;
    select concat_ws('|', estado, motivo, status) into v_txt from public.attendances where event_id = v_e1 and athlete_id = v_um;
    if v_txt is distinct from 'falta|ausente' then v_falhas := v_falhas || format('falta: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set status = %L, confirmado_em = now() where event_id = %L', 'justificado', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('justificado: %s', v_txt); end if;
    select concat_ws('|', estado, motivo, status) into v_txt from public.attendances where event_id = v_e1 and athlete_id = v_um;
    if v_txt is distinct from 'falta_justificada|outro|justificado' then v_falhas := v_falhas || format('justificada sem motivo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set status = ''justificado'', justification_id = (select id from public.justifications where tipo = %L limit 1) where event_id = %L', 'Doença', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('Doença: %s', v_txt); end if;
    select concat_ws('|', estado, motivo, status) into v_txt from public.attendances where event_id = v_e1 and athlete_id = v_um;
    if v_txt is distinct from 'falta_justificada|doenca|justificado' then v_falhas := v_falhas || format('doenca: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set status = ''justificado'', justification_id = (select id from public.justifications where tipo = %L limit 1) where event_id = %L', 'Lesão', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('Lesão: %s', v_txt); end if;
    select concat_ws('|', estado, motivo, status) into v_txt from public.attendances where event_id = v_e1 and athlete_id = v_um;
    if v_txt is distinct from 'falta_justificada|lesao|justificado' then v_falhas := v_falhas || format('lesao: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set status = ''justificado'', justification_id = (select id from public.justifications where tipo = %L limit 1) where event_id = %L', 'Escola/Exames', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('Escola/Exames: %s', v_txt); end if;
    select concat_ws('|', estado, motivo, status) into v_txt from public.attendances where event_id = v_e1 and athlete_id = v_um;
    if v_txt is distinct from 'falta_justificada|escola|justificado' then v_falhas := v_falhas || format('escola: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set status = ''justificado'', justification_id = (select id from public.justifications where tipo = %L limit 1) where event_id = %L', 'Transporte', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('Transporte: %s', v_txt); end if;
    select concat_ws('|', estado, motivo, status) into v_txt from public.attendances where event_id = v_e1 and athlete_id = v_um;
    if v_txt is distinct from 'falta_justificada|outro|justificado' then v_falhas := v_falhas || format('outro: %s', v_txt); end if;
    select j.tipo into v_txt from public.attendances a join public.justifications j on j.id = a.justification_id where a.event_id = v_e1;
    if v_txt is distinct from 'Transporte' then v_falhas := v_falhas || format('motivo antigo guardado: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set status = %L, confirmado_em = now() where event_id = %L', 'confirmado', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('voltar a confirmado: %s', v_txt); end if;
    select concat_ws('|', estado, motivo, status) into v_txt from public.attendances where event_id = v_e1 and athlete_id = v_um;
    if v_txt is distinct from 'presente|confirmado' then v_falhas := v_falhas || format('voltou: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.attendances set status = %L, confirmado_em = now() where event_id = %L', 'talvez', v_e1));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('status desconhecido: %s', v_txt); end if;
    select count(*)::text into v_txt from public.attendance_log where event_id = v_e1 and alterado_por = v_a;
    if v_txt is distinct from '8' then v_falhas := v_falhas || format('linhas no registo: %s', v_txt); end if;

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
  n := 12; teste := 'compatível com o código do main: lê status e justification_id do que o código novo grava, e o id continua único';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('presente: %s', v_txt); end if;
    select a.status || '|' || coalesce(j.tipo, '') into v_txt from public.attendances a left join public.justifications j on j.id = a.justification_id where a.event_id = v_e1;
    if v_txt is distinct from 'confirmado|' then v_falhas := v_falhas || format('presente: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'atraso', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('atraso: %s', v_txt); end if;
    select a.status || '|' || coalesce(j.tipo, '') into v_txt from public.attendances a left join public.justifications j on j.id = a.justification_id where a.event_id = v_e1;
    if v_txt is distinct from 'confirmado|' then v_falhas := v_falhas || format('atraso: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'saida_antecipada', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('saida_antecipada: %s', v_txt); end if;
    select a.status || '|' || coalesce(j.tipo, '') into v_txt from public.attendances a left join public.justifications j on j.id = a.justification_id where a.event_id = v_e1;
    if v_txt is distinct from 'confirmado|' then v_falhas := v_falhas || format('saida_antecipada: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('falta: %s', v_txt); end if;
    select a.status || '|' || coalesce(j.tipo, '') into v_txt from public.attendances a left join public.justifications j on j.id = a.justification_id where a.event_id = v_e1;
    if v_txt is distinct from 'ausente|' then v_falhas := v_falhas || format('falta: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta_justificada', 'doenca'));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('falta_justificada: %s', v_txt); end if;
    select a.status || '|' || coalesce(j.tipo, '') into v_txt from public.attendances a left join public.justifications j on j.id = a.justification_id where a.event_id = v_e1;
    if v_txt is distinct from 'justificado|Doença' then v_falhas := v_falhas || format('falta_justificada doenca: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta_justificada', 'lesao'));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('falta_justificada: %s', v_txt); end if;
    select a.status || '|' || coalesce(j.tipo, '') into v_txt from public.attendances a left join public.justifications j on j.id = a.justification_id where a.event_id = v_e1;
    if v_txt is distinct from 'justificado|Lesão' then v_falhas := v_falhas || format('falta_justificada lesao: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta_justificada', 'escola'));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('falta_justificada: %s', v_txt); end if;
    select a.status || '|' || coalesce(j.tipo, '') into v_txt from public.attendances a left join public.justifications j on j.id = a.justification_id where a.event_id = v_e1;
    if v_txt is distinct from 'justificado|Escola/Exames' then v_falhas := v_falhas || format('falta_justificada escola: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta_justificada', 'outro'));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('falta_justificada: %s', v_txt); end if;
    select a.status || '|' || coalesce(j.tipo, '') into v_txt from public.attendances a left join public.justifications j on j.id = a.justification_id where a.event_id = v_e1;
    if v_txt is distinct from 'justificado|Outro' then v_falhas := v_falhas || format('falta_justificada outro: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('presente: %s', v_txt); end if;
    select a.status || '|' || coalesce(j.tipo, '') into v_txt from public.attendances a left join public.justifications j on j.id = a.justification_id where a.event_id = v_e1;
    if v_txt is distinct from 'confirmado|' then v_falhas := v_falhas || format('presente: %s', v_txt); end if;
    if not exists (select 1 from pg_constraint where conrelid = 'public.attendances'::regclass and contype = 'u' and pg_get_constraintdef(oid) = 'UNIQUE (id)') then
      v_falhas := v_falhas || 'id sem UNIQUE'::text;
    end if;
    if not exists (select 1 from pg_constraint where conrelid = 'public.attendances'::regclass and contype = 'p' and pg_get_constraintdef(oid) = 'PRIMARY KEY (event_id, athlete_id)') then
      v_falhas := v_falhas || 'PK diferente de (event_id, athlete_id)'::text;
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
  n := 13; teste := 'cancelar e anular um treino não mexe nas presenças nem no registo; enquanto cancelado, o cliente não as muda (4.3)';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'atraso', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('marcar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''cancelado'', motivo_cancelamento = ''Pavilhão ocupado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('cancelar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta', null));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('alterar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_dois, 'presente', null));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('marcar outra: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_coord, format('delete from public.attendances where event_id = %L', v_e1));
    if v_txt is distinct from '23514' then v_falhas := v_falhas || format('apagar: %s', v_txt); end if;
    select concat_ws('|', estado, motivo, status) into v_txt from public.attendances where event_id = v_e1 and athlete_id = v_um;
    if v_txt is distinct from 'atraso|confirmado' then v_falhas := v_falhas || format('guardada: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.events set estado = ''agendado'' where id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('anular: %s', v_txt); end if;
    select concat_ws('|', estado, motivo, status) into v_txt from public.attendances where event_id = v_e1 and athlete_id = v_um;
    if v_txt is distinct from 'atraso|confirmado' then v_falhas := v_falhas || format('intacta: %s', v_txt); end if;
    v_txt := pg_temp._registo(v_e1);
    if v_txt is distinct from 'marcar:>atraso:>:a1' then v_falhas := v_falhas || format('registo: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'falta', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('alterar depois: %s', v_txt); end if;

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
  n := 14; teste := 'um treino marcado e desmarcado continua a poder ser refeito pela série, e o registo fica';
  begin
    v_falhas := '{}';
    perform pg_temp._cenario_pre();
    v_txt := pg_temp._tenta(v_a, pg_temp._upsert(v_e1, v_um, 'presente', null));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('marcar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('delete from public.attendances where event_id = %L', v_e1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('desmarcar: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('update public.training_series set hora_inicio = ''19:00'' where id = %L', v_s1));
    if v_txt is distinct from '1 linhas' then v_falhas := v_falhas || format('editar a série: %s', v_txt); end if;
    select string_agg(hora_inicio::text, ',') into v_txt from public.events where series_id = v_s1 and data = '2041-05-06' and id <> v_e1;
    if v_txt is distinct from '19:00:00' then v_falhas := v_falhas || format('treino refeito: %s', v_txt); end if;
    v_txt := pg_temp._tenta(v_a, format('select 1 from public.attendance_log where event_id = %L', v_e1));
    if v_txt is distinct from '2 linhas' then v_falhas := v_falhas || format('A lê o registo do treino que saiu: %s', v_txt); end if;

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

select * from pg_temp.testes_rls_presencas();
