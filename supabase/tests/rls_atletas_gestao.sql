-- =============================================================================
-- Testes da tarefa 3.4 (gestão de atletas e inscrições): função
-- criar_atleta_inscrita, edição/remoção/anulação da saída pelo treinador,
-- trigger que impede apagar atletas com presenças registadas e posição
-- universal.
-- =============================================================================
-- Como correr: colar o ficheiro TODO no SQL Editor do LVC-dev e carregar em Run
-- (ou: psql "$DEV_DB_URL" -f supabase/tests/rls_atletas_gestao.sql), depois de
-- aplicar as migrações 20261221100000_gestao_atletas e (teste 9)
-- 20261221120000_posicao_universal.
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

-- Conta de teste no Auth (mesma assinatura que nos outros ficheiros, para
-- poderem correr na mesma sessão).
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
--   treinadores A e C; coordenador; conta inativa.
--   G1 (época atual, ativa):      A
--   G2 (época atual, ativa):      C
--   G3 (época atual, arquivada):  A (associado antes de arquivar)
--   G4 (época atual, pendente):   proposta por A (fica associado pelo trigger)
--   Atletas (entrada há 30 dias):
--     gt1 "RLS Gest Um":     G1 em vigor (nº 1), com uma presença registada num treino de G1
--     gt2 "RLS Gest Saiu":   G1 terminada há 5 dias (nº 3)
--     gt3 "RLS Gest Engano": G1 em vigor (nº 4), sem presenças
create or replace function pg_temp._cenario_gestao() returns void language plpgsql as $$
begin
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000004a1', 'rls_teste_ga_treinador_a', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000004a3', 'rls_teste_ga_treinador_c', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000004a4', 'rls_teste_ga_coordenador', '{"role":"coordenador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000004a6', 'rls_teste_ga_inativo');

  insert into public.teams (id, nome, escalao, estado, proposta_por) values
    ('7e570000-0000-4000-8000-0000000004c1', 'RLS Gest Eq 1', 'juvenis',    'ativa',    null),
    ('7e570000-0000-4000-8000-0000000004c2', 'RLS Gest Eq 2', 'iniciados',  'ativa',    null),
    ('7e570000-0000-4000-8000-0000000004c3', 'RLS Gest Eq 3', 'minis',      'ativa',    null),
    ('7e570000-0000-4000-8000-0000000004c4', 'RLS Gest Eq 4', 'seniores_f', 'pendente', '7e570000-0000-4000-8000-0000000004a1');

  insert into public.team_coaches (team_id, user_id) values
    ('7e570000-0000-4000-8000-0000000004c1', '7e570000-0000-4000-8000-0000000004a1'),
    ('7e570000-0000-4000-8000-0000000004c2', '7e570000-0000-4000-8000-0000000004a3'),
    ('7e570000-0000-4000-8000-0000000004c3', '7e570000-0000-4000-8000-0000000004a1');
  update public.teams set estado = 'arquivada' where id = '7e570000-0000-4000-8000-0000000004c3';

  insert into public.athletes (id, nome) values
    ('7e570000-0000-4000-8000-0000000004b1', 'RLS Gest Um'),
    ('7e570000-0000-4000-8000-0000000004b2', 'RLS Gest Saiu'),
    ('7e570000-0000-4000-8000-0000000004b3', 'RLS Gest Engano');

  insert into public.athlete_teams (athlete_id, team_id, numero, entrada_em, saida_em) values
    ('7e570000-0000-4000-8000-0000000004b1', '7e570000-0000-4000-8000-0000000004c1', 1, current_date - 30, null),
    ('7e570000-0000-4000-8000-0000000004b2', '7e570000-0000-4000-8000-0000000004c1', 3, current_date - 30, current_date - 5),
    ('7e570000-0000-4000-8000-0000000004b3', '7e570000-0000-4000-8000-0000000004c1', 4, current_date - 30, null);

  insert into public.events (id, team_id, tipo, data, hora, local) values
    ('7e570000-0000-4000-8000-0000000004e1', '7e570000-0000-4000-8000-0000000004c1',
     'treino', current_date - 7, '18:30', 'Pavilhão RLS');
  insert into public.attendances (event_id, athlete_id, status) values
    ('7e570000-0000-4000-8000-0000000004e1', '7e570000-0000-4000-8000-0000000004b1', 'confirmado');
end;
$$;

create or replace function pg_temp.testes_rls_atletas_gestao()
returns table (n int, teste text, resultado text, detalhe text)
language plpgsql
as $$
declare
  c_ok     constant text := '✅ passou';
  c_falha  constant text := '❌ falhou';
  v_a      constant uuid := '7e570000-0000-4000-8000-0000000004a1';
  v_c      constant uuid := '7e570000-0000-4000-8000-0000000004a3';
  v_coord  constant uuid := '7e570000-0000-4000-8000-0000000004a4';
  v_inativo constant uuid := '7e570000-0000-4000-8000-0000000004a6';
  v_g1     constant uuid := '7e570000-0000-4000-8000-0000000004c1';
  v_g2     constant uuid := '7e570000-0000-4000-8000-0000000004c2';
  v_g3     constant uuid := '7e570000-0000-4000-8000-0000000004c3';
  v_g4     constant uuid := '7e570000-0000-4000-8000-0000000004c4';
  v_gt1    constant uuid := '7e570000-0000-4000-8000-0000000004b1';
  v_gt2    constant uuid := '7e570000-0000-4000-8000-0000000004b2';
  v_gt3    constant uuid := '7e570000-0000-4000-8000-0000000004b3';
  v_total  int := 0;
  v_passou int := 0;
  v_txt    text;
  v_num    int;
  v_id     uuid;
  v_pos    text[];
  v_estado text;
  v_falhas text[];
begin
  -- ---------------------------------------------------------------------------
  n := 1; teste := 'privilégios: anon não executa criar_atleta_inscrita; authenticated executa; função SECURITY INVOKER; trigger de DELETE existe';
  begin
    v_falhas := '{}';
    if has_function_privilege('anon',
         'public.criar_atleta_inscrita(text, uuid, smallint, integer, text[], date, text, text, text)', 'EXECUTE') then
      v_falhas := v_falhas || 'anon executa criar_atleta_inscrita'::text;
    end if;
    if not has_function_privilege('authenticated',
         'public.criar_atleta_inscrita(text, uuid, smallint, integer, text[], date, text, text, text)', 'EXECUTE') then
      v_falhas := v_falhas || 'authenticated não executa criar_atleta_inscrita'::text;
    end if;
    if exists (select 1 from pg_proc where proname = 'criar_atleta_inscrita' and prosecdef) then
      v_falhas := v_falhas || 'criar_atleta_inscrita é SECURITY DEFINER (devia ser INVOKER)'::text;
    end if;
    if not exists (select 1 from pg_trigger
                   where tgrelid = 'public.athletes'::regclass
                     and tgname = 'athletes_impedir_apagar_com_presencas' and not tgisinternal) then
      v_falhas := v_falhas || 'falta o trigger athletes_impedir_apagar_com_presencas'::text;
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
  n := 2; teste := 'o treinador cria uma atleta inscrita numa equipa sua ativa, com contacto do EE, e vê tudo logo a seguir';
  begin
    perform pg_temp._cenario_gestao();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    v_id := public.criar_atleta_inscrita(
      p_nome => '  RLS Gest Nova  ', p_team_id => v_g1, p_ano_nascimento => 2011::smallint,
      p_numero => 7, p_posicoes => array['zona_4', 'distribuidora', 'zona_4'],
      p_entrada_em => current_date - 2,
      p_ee_nome => 'EE Nova', p_ee_telefone => ' 900000123 ', p_ee_email => '');
    select nome into v_txt from public.athletes where id = v_id;
    if v_txt is distinct from 'RLS Gest Nova' then v_falhas := v_falhas || format('A vê o nome %L', v_txt); end if;
    select posicoes into v_pos from public.athlete_teams where athlete_id = v_id and team_id = v_g1;
    if v_pos is distinct from array['distribuidora', 'zona_4'] then
      v_falhas := v_falhas || format('posições %s', v_pos);
    end if;
    select ee_telefone || '|' || coalesce(ee_email, 'null') into v_txt from public.athlete_contacts where athlete_id = v_id;
    if v_txt is distinct from '900000123|null' then v_falhas := v_falhas || format('contacto %L', v_txt); end if;
    reset role;

    select count(*) into v_num from public.athletes where id = v_id and criado_por = v_a and ano_nascimento = 2011;
    if v_num <> 1 then v_falhas := v_falhas || 'autoria ou ano de nascimento errados'::text; end if;
    select count(*) into v_num from public.athlete_teams
    where athlete_id = v_id and numero = 7 and entrada_em = current_date - 2 and saida_em is null;
    if v_num <> 1 then v_falhas := v_falhas || 'inscrição com dados errados'::text; end if;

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
  n := 3; teste := 'equipa pendente (A6): o treinador inscreve; sem campos do EE não cria contacto; entrada por omissão = hoje';
  begin
    perform pg_temp._cenario_gestao();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    v_id := public.criar_atleta_inscrita(p_nome => 'RLS Gest Pendente', p_team_id => v_g4,
                                         p_ee_nome => '  ', p_ee_telefone => null);
    reset role;
    select count(*) into v_num from public.athlete_teams
    where athlete_id = v_id and team_id = v_g4 and entrada_em = current_date and numero is null and posicoes = '{}';
    if v_num <> 1 then v_falhas := v_falhas || 'inscrição na equipa pendente em falta ou errada'::text; end if;
    select count(*) into v_num from public.athlete_contacts where athlete_id = v_id;
    if v_num <> 0 then v_falhas := v_falhas || 'criou contacto vazio'::text; end if;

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
  n := 4; teste := 'tudo ou nada: equipa de outro treinador, equipa arquivada, número repetido, posição inválida e nome vazio falham sem deixar atleta';
  begin
    perform pg_temp._cenario_gestao();
    v_falhas := '{}';
    perform pg_temp._como(v_a);

    begin
      perform public.criar_atleta_inscrita(p_nome => 'RLS Gest Falha G2', p_team_id => v_g2);
      v_falhas := v_falhas || 'A inscreveu na equipa de C'::text;
    exception when insufficient_privilege then null;
    end;

    begin
      perform public.criar_atleta_inscrita(p_nome => 'RLS Gest Falha G3', p_team_id => v_g3);
      v_falhas := v_falhas || 'A inscreveu numa equipa arquivada'::text;
    exception when others then
      if sqlerrm not like '%arquivada%' and sqlstate <> '42501' then
        v_falhas := v_falhas || format('equipa arquivada: erro inesperado %s %s', sqlstate, sqlerrm);
      end if;
    end;

    begin
      perform public.criar_atleta_inscrita(p_nome => 'RLS Gest Falha Num', p_team_id => v_g1, p_numero => 1,
                                           p_ee_nome => 'EE Falha');
      v_falhas := v_falhas || 'aceitou o nº 1 repetido'::text;
    exception when unique_violation then null;
    end;

    begin
      perform public.criar_atleta_inscrita(p_nome => 'RLS Gest Falha Pos', p_team_id => v_g1,
                                           p_posicoes => array['ponta']);
      v_falhas := v_falhas || 'aceitou a posição "ponta"'::text;
    exception when check_violation then null;
    end;

    begin
      perform public.criar_atleta_inscrita(p_nome => '   ', p_team_id => v_g1);
      v_falhas := v_falhas || 'aceitou nome vazio'::text;
    exception when not_null_violation then null;
    end;
    reset role;

    select string_agg(nome, ', ') into v_txt from public.athletes where nome like 'RLS Gest Falha%';
    if v_txt is not null then v_falhas := v_falhas || ('ficaram atletas soltas: ' || v_txt); end if;
    select count(*) into v_num from public.athlete_contacts where ee_nome = 'EE Falha';
    if v_num <> 0 then v_falhas := v_falhas || 'ficou um contacto solto'::text; end if;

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
  n := 5; teste := 'o número de uma atleta que saiu fica livre; o coordenador cria em qualquer equipa; conta inativa recusada';
  begin
    perform pg_temp._cenario_gestao();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    begin
      perform public.criar_atleta_inscrita(p_nome => 'RLS Gest Nº3', p_team_id => v_g1, p_numero => 3);
    exception when others then
      v_falhas := v_falhas || format('nº 3 (de quem saiu) recusado: %s', sqlerrm);
    end;
    reset role;

    perform pg_temp._como(v_coord);
    begin
      perform public.criar_atleta_inscrita(p_nome => 'RLS Gest Coord', p_team_id => v_g2, p_ee_telefone => '900000777');
    exception when others then
      v_falhas := v_falhas || format('o coordenador não criou em G2: %s', sqlerrm);
    end;
    reset role;
    select count(*) into v_num from public.athlete_contacts c
    join public.athletes a on a.id = c.athlete_id
    where a.nome = 'RLS Gest Coord' and c.ee_telefone = '900000777';
    if v_num <> 1 then v_falhas := v_falhas || 'contacto do coordenador em falta'::text; end if;

    perform pg_temp._como(v_inativo);
    begin
      perform public.criar_atleta_inscrita(p_nome => 'RLS Gest Inativo', p_team_id => v_g1);
      v_falhas := v_falhas || 'a conta inativa criou uma atleta'::text;
    exception when insufficient_privilege then null;
    end;
    reset role;
    select count(*) into v_num from public.athletes where nome = 'RLS Gest Inativo';
    if v_num <> 0 then v_falhas := v_falhas || 'ficou a atleta da conta inativa'::text; end if;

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
  n := 6; teste := 'o treinador edita, remove (saida_em) e anula a saída nas suas equipas; o outro treinador não';
  begin
    perform pg_temp._cenario_gestao();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    update public.athletes set nome = 'RLS Gest Um Editada', ano_nascimento = 2010 where id = v_gt1;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || 'A não editou a atleta'::text; end if;
    update public.athlete_teams set numero = 11, posicoes = array['libero']
    where athlete_id = v_gt1 and team_id = v_g1;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || 'A não editou a inscrição'::text; end if;
    insert into public.athlete_contacts (athlete_id, ee_nome) values (v_gt1, 'EE Novo')
    on conflict (athlete_id) do update set ee_nome = excluded.ee_nome;

    -- Remover = saída hoje; depois anular.
    update public.athlete_teams set saida_em = current_date where athlete_id = v_gt1 and team_id = v_g1;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || 'A não registou a saída'::text; end if;
    update public.athlete_teams set saida_em = null where athlete_id = v_gt1 and team_id = v_g1;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || 'A não anulou a saída'::text; end if;
    reset role;

    perform pg_temp._como(v_c);
    update public.athletes set nome = 'Mexido por C' where id = v_gt1;
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || 'C editou a atleta de A'::text; end if;
    update public.athlete_teams set saida_em = current_date where athlete_id = v_gt1;
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || 'C removeu a atleta de A'::text; end if;
    reset role;

    select count(*) into v_num from public.athlete_teams
    where athlete_id = v_gt1 and team_id = v_g1 and numero = 11 and posicoes = array['libero'] and saida_em is null;
    if v_num <> 1 then v_falhas := v_falhas || 'a inscrição não ficou como esperado'::text; end if;
    select count(*) into v_num from public.athlete_contacts where athlete_id = v_gt1 and ee_nome = 'EE Novo';
    if v_num <> 1 then v_falhas := v_falhas || 'o contacto (upsert) não ficou gravado'::text; end if;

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
  n := 7; teste := 'apagar: o coordenador apaga a atleta sem presenças; com presenças é recusado (23001, mensagem traduzida) e nada se perde, mesmo como postgres';
  begin
    perform pg_temp._cenario_gestao();
    v_falhas := '{}';

    -- O treinador continua sem apagar (RLS: 0 linhas).
    perform pg_temp._como(v_a);
    delete from public.athletes where id = v_gt3;
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || 'o treinador apagou uma atleta'::text; end if;
    reset role;

    perform pg_temp._como(v_coord);
    delete from public.athletes where id = v_gt3;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || 'o coordenador não apagou a atleta sem presenças'::text; end if;

    begin
      delete from public.athletes where id = v_gt1;
      v_falhas := v_falhas || 'o coordenador apagou uma atleta com presenças'::text;
    exception when others then
      if sqlstate <> '23001' then
        v_falhas := v_falhas || format('SQLSTATE %s em vez de 23001', sqlstate);
      end if;
      if sqlerrm not like '%tem presenças registadas%' then
        v_falhas := v_falhas || format('mensagem inesperada: %s', sqlerrm);
      end if;
    end;
    reset role;

    begin
      delete from public.athletes where id = v_gt1;
      v_falhas := v_falhas || 'o postgres apagou uma atleta com presenças'::text;
    exception when restrict_violation then null;
    end;

    select count(*) into v_num from public.attendances where athlete_id = v_gt1;
    if v_num <> 1 then v_falhas := v_falhas || 'perdeu-se a presença'::text; end if;
    select count(*) into v_num from public.athlete_teams where athlete_id = v_gt1;
    if v_num <> 1 then v_falhas := v_falhas || 'perdeu-se a inscrição'::text; end if;
    select count(*) into v_num from public.athlete_teams where athlete_id = v_gt3;
    if v_num <> 0 then v_falhas := v_falhas || 'a inscrição da atleta apagada ficou'::text; end if;

    -- Apagadas as presenças de propósito (como o seed faz), já se apaga.
    delete from public.attendances where athlete_id = v_gt1;
    delete from public.athletes where id = v_gt1;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || 'sem presenças, a atleta continuou a não se apagar'::text; end if;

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
  n := 8; teste := 'contactos do EE: o treinador deixa de os ver quando a atleta sai; o nome continua visível';
  begin
    perform pg_temp._cenario_gestao();
    v_falhas := '{}';
    insert into public.athlete_contacts (athlete_id, ee_nome) values (v_gt2, 'EE Saiu'), (v_gt3, 'EE Engano');
    perform pg_temp._como(v_a);
    select count(*) into v_num from public.athlete_contacts where athlete_id in (v_gt2, v_gt3);
    if v_num <> 1 then v_falhas := v_falhas || format('A vê %s contactos (esperado 1: só a em vigor)', v_num); end if;
    select count(*) into v_num from public.athletes where id = v_gt2;
    if v_num <> 1 then v_falhas := v_falhas || 'A deixou de ver o nome da atleta que saiu'::text; end if;
    if public.can_edit_athlete(v_gt2) then v_falhas := v_falhas || 'can_edit_athlete verdadeiro para quem saiu'::text; end if;
    if not public.can_edit_athlete(v_gt3) then v_falhas := v_falhas || 'can_edit_athlete falso para a em vigor'::text; end if;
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
  n := 9; teste := 'posição universal (migração 20261221120000): aceite pelo CHECK, ordenada depois do líbero, um só CHECK nas posições; códigos desconhecidos continuam recusados';
  begin
    perform pg_temp._cenario_gestao();
    v_falhas := '{}';

    select count(*) into v_num from pg_constraint
    where conrelid = 'public.athlete_teams'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%posicoes%';
    if v_num <> 1 then v_falhas := v_falhas || format('%s CHECKs sobre posicoes (esperado 1)', v_num); end if;

    perform pg_temp._como(v_a);
    -- Criar pela função (como a interface), com repetidos e fora de ordem
    v_id := public.criar_atleta_inscrita(p_nome => 'RLS Gest Universal', p_team_id => v_g1,
                                         p_posicoes => array['universal', 'libero', 'central', 'universal']);
    select posicoes into v_pos from public.athlete_teams where athlete_id = v_id and team_id = v_g1;
    if v_pos is distinct from array['central', 'libero', 'universal'] then
      v_falhas := v_falhas || format('criar: posições %s (esperado {central,libero,universal})', v_pos);
    end if;

    -- Editar uma inscrição existente para só universal
    update public.athlete_teams set posicoes = array['universal'] where athlete_id = v_gt1 and team_id = v_g1;
    select posicoes into v_pos from public.athlete_teams where athlete_id = v_gt1 and team_id = v_g1;
    if v_pos is distinct from array['universal'] then v_falhas := v_falhas || format('editar: posições %s', v_pos); end if;

    -- Todas as posições, pela ordem da lista
    update public.athlete_teams
    set posicoes = array['universal', 'zona_4', 'distribuidora', 'libero', 'oposta', 'central']
    where athlete_id = v_gt3 and team_id = v_g1;
    select posicoes into v_pos from public.athlete_teams where athlete_id = v_gt3 and team_id = v_g1;
    if v_pos is distinct from array['distribuidora', 'oposta', 'central', 'zona_4', 'libero', 'universal'] then
      v_falhas := v_falhas || format('ordem: %s', v_pos);
    end if;

    begin
      update public.athlete_teams set posicoes = array['universal', 'ponta'] where athlete_id = v_gt1 and team_id = v_g1;
      v_falhas := v_falhas || 'aceitou a posição "ponta"'::text;
    exception when check_violation then null;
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
  n := 99;
  teste := 'RESUMO';
  resultado := format('%s/%s passaram', v_passou, v_total);
  detalhe := case when v_passou = v_total then 'tudo certo' else 'ver as linhas ❌ acima' end;
  return next;
end;
$$;

select * from pg_temp.testes_rls_atletas_gestao();
