-- =============================================================================
-- Testes RLS e de triggers da tarefa 2.3 (athletes, athlete_teams,
-- athlete_contacts, v_historico_atleta)
-- =============================================================================
-- Como correr: colar o ficheiro TODO no SQL Editor do LVC-dev e carregar em Run
-- (ou: psql "$DEV_DB_URL" -f supabase/tests/rls_atletas.sql), depois de aplicar
-- a migração 20261206100000_atletas_inscricoes.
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
--   E1 (época atual, ativa):      A
--   E2 (época atual, ativa):      C
--   E3 (época atual, arquivada):  A (associado antes de arquivar)
--   E4 (época atual, pendente):   proposta por A (fica associado pelo trigger)
--   Atletas (entrada há 30 dias), todas com contactos do EE:
--     at1 "RLS At Um":       E1 em vigor (nº 1)
--     at2 "RLS At Dupla":    E1 terminada ontem (nº 2); E2 em vigor (nº 2) (A7)
--     at3 "RLS At Saiu":     E1 terminada há 5 dias (nº 3)
--     at4 "RLS At Outra":    E2 em vigor (nº 4)
--     at5 "RLS At Arquivo":  E3 em vigor (nº 5), mas a equipa está arquivada
create or replace function pg_temp._cenario_atletas() returns void language plpgsql as $$
begin
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000003a1', 'rls_teste_at_treinador_a', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000003a3', 'rls_teste_at_treinador_c', '{"role":"treinador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000003a4', 'rls_teste_at_coordenador', '{"role":"coordenador"}');
  perform pg_temp._conta('7e570000-0000-4000-8000-0000000003a6', 'rls_teste_at_inativo');

  insert into public.teams (id, nome, escalao, estado, proposta_por) values
    ('7e570000-0000-4000-8000-0000000003c1', 'RLS At Eq 1', 'juvenis',   'ativa',    null),
    ('7e570000-0000-4000-8000-0000000003c2', 'RLS At Eq 2', 'iniciados', 'ativa',    null),
    ('7e570000-0000-4000-8000-0000000003c3', 'RLS At Eq 3', 'minis',     'ativa',    null),
    ('7e570000-0000-4000-8000-0000000003c4', 'RLS At Eq 4', 'infantis',   'pendente', '7e570000-0000-4000-8000-0000000003a1');

  insert into public.team_coaches (team_id, user_id) values
    ('7e570000-0000-4000-8000-0000000003c1', '7e570000-0000-4000-8000-0000000003a1'),
    ('7e570000-0000-4000-8000-0000000003c2', '7e570000-0000-4000-8000-0000000003a3'),
    ('7e570000-0000-4000-8000-0000000003c3', '7e570000-0000-4000-8000-0000000003a1');
  update public.teams set estado = 'arquivada' where id = '7e570000-0000-4000-8000-0000000003c3';

  insert into public.athletes (id, nome) values
    ('7e570000-0000-4000-8000-0000000003b1', 'RLS At Um'),
    ('7e570000-0000-4000-8000-0000000003b2', 'RLS At Dupla'),
    ('7e570000-0000-4000-8000-0000000003b3', 'RLS At Saiu'),
    ('7e570000-0000-4000-8000-0000000003b4', 'RLS At Outra'),
    ('7e570000-0000-4000-8000-0000000003b5', 'RLS At Arquivo');

  insert into public.athlete_teams (athlete_id, team_id, numero, entrada_em, saida_em) values
    ('7e570000-0000-4000-8000-0000000003b1', '7e570000-0000-4000-8000-0000000003c1', 1, current_date - 30, null),
    ('7e570000-0000-4000-8000-0000000003b2', '7e570000-0000-4000-8000-0000000003c1', 2, current_date - 30, current_date - 1),
    ('7e570000-0000-4000-8000-0000000003b2', '7e570000-0000-4000-8000-0000000003c2', 2, current_date - 30, null),
    ('7e570000-0000-4000-8000-0000000003b3', '7e570000-0000-4000-8000-0000000003c1', 3, current_date - 30, current_date - 5),
    ('7e570000-0000-4000-8000-0000000003b4', '7e570000-0000-4000-8000-0000000003c2', 4, current_date - 30, null),
    ('7e570000-0000-4000-8000-0000000003b5', '7e570000-0000-4000-8000-0000000003c3', 5, current_date - 30, null);

  insert into public.athlete_contacts (athlete_id, ee_nome, ee_telefone)
  select id, 'EE de ' || nome, '900000000'
  from public.athletes where id::text like '7e570000-0000-4000-8000-0000000003b%';
end;
$$;

create or replace function pg_temp.testes_rls_atletas()
returns table (n int, teste text, resultado text, detalhe text)
language plpgsql
as $$
declare
  c_ok     constant text := '✅ passou';
  c_falha  constant text := '❌ falhou';
  v_a      constant uuid := '7e570000-0000-4000-8000-0000000003a1';
  v_c      constant uuid := '7e570000-0000-4000-8000-0000000003a3';
  v_coord  constant uuid := '7e570000-0000-4000-8000-0000000003a4';
  v_inativo constant uuid := '7e570000-0000-4000-8000-0000000003a6';
  v_e1     constant uuid := '7e570000-0000-4000-8000-0000000003c1';
  v_e2     constant uuid := '7e570000-0000-4000-8000-0000000003c2';
  v_e3     constant uuid := '7e570000-0000-4000-8000-0000000003c3';
  v_e4     constant uuid := '7e570000-0000-4000-8000-0000000003c4';
  v_at1    constant uuid := '7e570000-0000-4000-8000-0000000003b1';
  v_at2    constant uuid := '7e570000-0000-4000-8000-0000000003b2';
  v_at3    constant uuid := '7e570000-0000-4000-8000-0000000003b3';
  v_at4    constant uuid := '7e570000-0000-4000-8000-0000000003b4';
  v_at5    constant uuid := '7e570000-0000-4000-8000-0000000003b5';
  v_todas  constant uuid[] := array['7e570000-0000-4000-8000-0000000003b1',
    '7e570000-0000-4000-8000-0000000003b2', '7e570000-0000-4000-8000-0000000003b3',
    '7e570000-0000-4000-8000-0000000003b4', '7e570000-0000-4000-8000-0000000003b5']::uuid[];
  v_total  int := 0;
  v_passou int := 0;
  v_txt    text;
  v_num    int;
  v_id     uuid;
  v_ids    uuid[];
  v_falhas text[];
begin
  -- ---------------------------------------------------------------------------
  n := 1; teste := 'esquema: athletes sem team_id/numero/posicao/ativo; políticas antigas fora; anon sem acesso; colunas protegidas';
  begin
    v_falhas := '{}';
    select string_agg(column_name, ', ') into v_txt
    from information_schema.columns
    where table_schema = 'public' and table_name = 'athletes'
      and column_name in ('team_id', 'numero', 'posicao', 'ativo');
    if v_txt is not null then v_falhas := v_falhas || ('athletes ainda tem: ' || v_txt); end if;

    select string_agg(policyname, ', ') into v_txt
    from pg_policies where schemaname = 'public' and tablename = 'athletes'
      and policyname in ('Ler athletes', 'Gerenciar athletes');
    if v_txt is not null then v_falhas := v_falhas || ('políticas antigas: ' || v_txt); end if;

    if has_table_privilege('anon', 'public.athletes', 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('anon', 'public.athlete_teams', 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('anon', 'public.athlete_contacts', 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('anon', 'public.v_historico_atleta', 'SELECT') then
      v_falhas := v_falhas || 'anon tem privilégios numa tabela de atletas'::text;
    end if;
    if has_any_column_privilege('anon', 'public.athletes', 'SELECT,INSERT,UPDATE') then
      v_falhas := v_falhas || 'anon tem privilégios de coluna em athletes'::text;
    end if;
    if has_function_privilege('anon', 'public.can_see_athlete(uuid)', 'EXECUTE')
       or has_function_privilege('anon', 'public.can_edit_athlete(uuid)', 'EXECUTE') then
      v_falhas := v_falhas || 'anon executa os helpers de atletas'::text;
    end if;

    if has_column_privilege('authenticated', 'public.athletes', 'anonimizada_em', 'UPDATE')
       or has_column_privilege('authenticated', 'public.athletes', 'criado_por', 'INSERT')
       or has_column_privilege('authenticated', 'public.athlete_teams', 'team_id', 'UPDATE')
       or has_column_privilege('authenticated', 'public.athlete_teams', 'athlete_id', 'UPDATE')
       or has_column_privilege('authenticated', 'public.athlete_contacts', 'athlete_id', 'UPDATE') then
      v_falhas := v_falhas || 'authenticated pode escrever colunas protegidas'::text;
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
  n := 2; teste := 'dados migrados: cada atleta da cópia tem a inscrição na mesma equipa, com o mesmo número e a saída certa';
  begin
    v_falhas := '{}';
    -- Só enquanto existir a cópia de segurança da migração.
    if to_regclass('migracao_2_3.athletes') is not null then
      execute $q$
        select string_agg(b.nome, ', ')
        from migracao_2_3.athletes b
        where exists (select 1 from public.athletes a where a.id = b.id)
          and not exists (select 1 from public.athlete_teams at
                          where at.athlete_id = b.id and at.team_id = b.team_id
                            and at.numero is not distinct from b.numero)
      $q$ into v_txt;
      if v_txt is not null then v_falhas := v_falhas || ('sem a inscrição esperada: ' || v_txt); end if;
    end if;

    select string_agg(format('%s/%s', athlete_id, team_id), ', ') into v_txt
    from public.athlete_teams
    where not (posicoes <@ array['distribuidora', 'oposta', 'central', 'zona_4', 'libero', 'universal']); -- universal desde a 20261221120000
    if v_txt is not null then v_falhas := v_falhas || ('posições fora da lista: ' || v_txt); end if;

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
  n := 3; teste := 'treinador vê as atletas que treina ou treinou (nome), não as de outras equipas; inscrições só das suas equipas';
  begin
    perform pg_temp._cenario_atletas();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    select coalesce(array_agg(id order by id), '{}') into v_ids from public.athletes where id = any (v_todas);
    if v_ids is distinct from array[v_at1, v_at2, v_at3, v_at5] then
      v_falhas := v_falhas || format('A vê as atletas %s', v_ids);
    end if;
    select coalesce(array_agg(team_id), '{}') into v_ids from public.athlete_teams where athlete_id = v_at2;
    if v_ids is distinct from array[v_e1] then
      v_falhas := v_falhas || format('A vê as inscrições da dupla em %s (esperado só E1)', v_ids);
    end if;
    reset role;

    perform pg_temp._como(v_c);
    select coalesce(array_agg(id order by id), '{}') into v_ids from public.athletes where id = any (v_todas);
    reset role;
    if v_ids is distinct from array[v_at2, v_at4] then
      v_falhas := v_falhas || format('C vê as atletas %s', v_ids);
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
  n := 4; teste := 'coordenador vê todas as atletas, inscrições e contactos; conta inativa não vê nada';
  begin
    perform pg_temp._cenario_atletas();
    v_falhas := '{}';
    perform pg_temp._como(v_coord);
    select count(*) into v_num from public.athletes where id = any (v_todas);
    if v_num <> 5 then v_falhas := v_falhas || format('coordenador vê %s atletas', v_num); end if;
    select count(*) into v_num from public.athlete_teams where athlete_id = any (v_todas);
    if v_num <> 6 then v_falhas := v_falhas || format('coordenador vê %s inscrições', v_num); end if;
    select count(*) into v_num from public.athlete_contacts where athlete_id = any (v_todas);
    if v_num <> 5 then v_falhas := v_falhas || format('coordenador vê %s contactos', v_num); end if;
    reset role;

    perform pg_temp._como(v_inativo);
    select (select count(*) from public.athletes where id = any (v_todas))
         + (select count(*) from public.athlete_teams where athlete_id = any (v_todas))
         + (select count(*) from public.athlete_contacts where athlete_id = any (v_todas))
      into v_num;
    if v_num <> 0 then v_falhas := v_falhas || format('conta inativa vê %s linhas', v_num); end if;
    begin
      insert into public.athletes (nome) values ('RLS At Inativo');
      v_falhas := v_falhas || 'conta inativa criou uma atleta'::text;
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
  n := 5; teste := 'contactos do EE: só com inscrição em vigor numa equipa não arquivada do treinador';
  begin
    perform pg_temp._cenario_atletas();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    select coalesce(array_agg(athlete_id order by athlete_id), '{}') into v_ids
    from public.athlete_contacts where athlete_id = any (v_todas);
    if v_ids is distinct from array[v_at1] then
      v_falhas := v_falhas || format('A vê os contactos de %s (esperado só at1)', v_ids);
    end if;
    reset role;

    perform pg_temp._como(v_c);
    select coalesce(array_agg(athlete_id order by athlete_id), '{}') into v_ids
    from public.athlete_contacts where athlete_id = any (v_todas);
    reset role;
    if v_ids is distinct from array[v_at2, v_at4] then
      v_falhas := v_falhas || format('C vê os contactos de %s (esperado at2 e at4)', v_ids);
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
  n := 6; teste := 'treinador cria uma atleta (com RETURNING), junta contactos e inscreve-a na sua equipa; não noutra';
  begin
    perform pg_temp._cenario_atletas();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    insert into public.athletes (nome, ano_nascimento) values ('RLS At Nova', 2011) returning id into v_id;
    insert into public.athlete_contacts (athlete_id, ee_nome, ee_telefone) values (v_id, 'EE Nova', '900000001');
    select count(*) into v_num from public.athlete_contacts where athlete_id = v_id;
    if v_num <> 1 then v_falhas := v_falhas || 'A não vê os contactos da atleta que criou'::text; end if;
    begin
      insert into public.athlete_teams (athlete_id, team_id, numero) values (v_id, v_e2, 30);
      v_falhas := v_falhas || 'A inscreveu a atleta em E2'::text;
    exception when insufficient_privilege then null;
    end;
    insert into public.athlete_teams (athlete_id, team_id, numero) values (v_id, v_e1, 30);
    select count(*) into v_num from public.athletes where id = v_id;
    if v_num <> 1 then v_falhas := v_falhas || 'A deixou de ver a atleta depois de a inscrever'::text; end if;
    select count(*) into v_num from public.athlete_contacts where athlete_id = v_id;
    if v_num <> 1 then v_falhas := v_falhas || 'A deixou de ver os contactos depois de a inscrever'::text; end if;
    reset role;

    select format('%s/%s', a.criado_por = v_a, at.entrada_em = current_date) into v_txt
    from public.athletes a join public.athlete_teams at on at.athlete_id = a.id
    where a.id = v_id;
    if v_txt is distinct from 't/t' then
      v_falhas := v_falhas || ('autoria/entrada por omissão: ' || coalesce(v_txt, '(nada)'));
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
  n := 7; teste := 'treinador não inscreve na sua equipa uma atleta que não vê (de outra equipa)';
  begin
    perform pg_temp._cenario_atletas();
    perform pg_temp._como(v_a);
    begin
      insert into public.athlete_teams (athlete_id, team_id, numero) values (v_at4, v_e1, 40);
      raise exception using errcode = 'LVC01', message = 'A inscreveu em E1 uma atleta de E2';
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
  n := 8; teste := 'inscrições: equipa pendente aceite (A6); equipa arquivada recusada, também ao coordenador';
  begin
    perform pg_temp._cenario_atletas();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    insert into public.athletes (nome) values ('RLS At Pendente') returning id into v_id;
    insert into public.athlete_teams (athlete_id, team_id) values (v_id, v_e4);
    begin
      insert into public.athlete_teams (athlete_id, team_id) values (v_at1, v_e3);
      v_falhas := v_falhas || 'A inscreveu uma atleta na equipa arquivada'::text;
    exception when raise_exception then null;
    end;
    reset role;

    perform pg_temp._como(v_coord);
    begin
      insert into public.athlete_teams (athlete_id, team_id) values (v_at4, v_e3);
      v_falhas := v_falhas || 'o coordenador inscreveu uma atleta na equipa arquivada'::text;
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
  n := 9; teste := 'remover = saida_em: o nome continua visível, os contactos não; o número fica livre';
  begin
    perform pg_temp._cenario_atletas();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    update public.athlete_teams set saida_em = current_date - 1 where athlete_id = v_at1 and team_id = v_e1;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || format('saída alterou %s linhas', v_num); end if;
    select count(*) into v_num from public.athletes where id = v_at1;
    if v_num <> 1 then v_falhas := v_falhas || 'A deixou de ver o nome'::text; end if;
    select count(*) into v_num from public.athlete_contacts where athlete_id = v_at1;
    if v_num <> 0 then v_falhas := v_falhas || 'A continua a ver os contactos'::text; end if;
    update public.athletes set nome = 'RLS At Um (editado)' where id = v_at1;
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || 'A editou uma atleta que já saiu'::text; end if;

    insert into public.athletes (nome) values ('RLS At Número') returning id into v_id;
    insert into public.athlete_teams (athlete_id, team_id, numero) values (v_id, v_e1, 1);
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
  n := 10; teste := 'número repetido entre inscrições em vigor da mesma equipa: recusado';
  begin
    perform pg_temp._cenario_atletas();
    perform pg_temp._como(v_a);
    insert into public.athletes (nome) values ('RLS At Repetida') returning id into v_id;
    begin
      insert into public.athlete_teams (athlete_id, team_id, numero) values (v_id, v_e1, 1);
      raise exception using errcode = 'LVC01', message = 'aceitou o nº 1 repetido em E1';
    exception when unique_violation then null;
    end;
    reset role;
    raise exception using errcode = 'LVC00';
  exception
    when sqlstate 'LVC00' then resultado := c_ok; detalhe := null; v_passou := v_passou + 1;
    when others then resultado := c_falha; detalhe := sqlerrm;
  end;
  v_total := v_total + 1; return next;

  -- ---------------------------------------------------------------------------
  n := 11; teste := 'só o coordenador apaga atletas, inscrições e contactos';
  begin
    perform pg_temp._cenario_atletas();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    delete from public.athlete_contacts where athlete_id = v_at1;
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || 'A apagou contactos'::text; end if;
    delete from public.athlete_teams where athlete_id = v_at1;
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || 'A apagou uma inscrição'::text; end if;
    delete from public.athletes where id = v_at1;
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || 'A apagou uma atleta'::text; end if;
    reset role;

    perform pg_temp._como(v_coord);
    delete from public.athletes where id = v_at1;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || 'o coordenador não apagou a atleta'::text; end if;
    reset role;
    select count(*) into v_num from public.athlete_teams where athlete_id = v_at1;
    if v_num <> 0 then v_falhas := v_falhas || 'a inscrição ficou depois de apagar a atleta'::text; end if;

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
  n := 12; teste := 'colunas protegidas: equipa/atleta da inscrição, anonimizada_em e autoria não vêm do cliente';
  begin
    perform pg_temp._cenario_atletas();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    begin
      update public.athlete_teams set team_id = v_e4 where athlete_id = v_at1 and team_id = v_e1;
      v_falhas := v_falhas || 'A mudou a equipa de uma inscrição'::text;
    exception when insufficient_privilege then null;
    end;
    begin
      update public.athletes set anonimizada_em = now() where id = v_at1;
      v_falhas := v_falhas || 'A preencheu anonimizada_em'::text;
    exception when insufficient_privilege then null;
    end;
    begin
      insert into public.athletes (nome, criado_por) values ('RLS At Autoria', v_c);
      v_falhas := v_falhas || 'A escolheu o criado_por'::text;
    exception when insufficient_privilege then null;
    end;
    update public.athletes set nome = 'RLS At Um (editado)' where id = v_at1;
    reset role;
    select format('%s/%s', atualizado_por = v_a, atualizado_em is not null) into v_txt
    from public.athletes where id = v_at1;
    if v_txt is distinct from 't/t' then v_falhas := v_falhas || ('atualizado_por/em: ' || v_txt); end if;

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
  n := 13; teste := 'CHECK e trigger: saída antes da entrada e posições fora da lista recusadas; posições sem repetidos e por ordem';
  begin
    perform pg_temp._cenario_atletas();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    begin
      update public.athlete_teams set saida_em = entrada_em - 1 where athlete_id = v_at1 and team_id = v_e1;
      v_falhas := v_falhas || 'aceitou saída antes da entrada'::text;
    exception when check_violation then null;
    end;
    begin
      update public.athlete_teams set posicoes = '{ponta}' where athlete_id = v_at1 and team_id = v_e1;
      v_falhas := v_falhas || 'aceitou a posição "ponta"'::text;
    exception when check_violation then null;
    end;
    update public.athlete_teams set posicoes = '{zona_4,central,zona_4}' where athlete_id = v_at1 and team_id = v_e1;
    reset role;
    select posicoes::text into v_txt from public.athlete_teams where athlete_id = v_at1 and team_id = v_e1;
    if v_txt is distinct from '{central,zona_4}' then
      v_falhas := v_falhas || ('posições guardadas: ' || coalesce(v_txt, '(nada)'));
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
  n := 14; teste := 'edição: o treinador edita a atleta e os contactos com inscrição em vigor; não os de outras equipas';
  begin
    perform pg_temp._cenario_atletas();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    update public.athletes set ano_nascimento = 2010 where id = v_at1;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || 'A não editou at1'::text; end if;
    update public.athlete_contacts set ee_telefone = '911111111' where athlete_id = v_at1;
    get diagnostics v_num = row_count;
    if v_num <> 1 then v_falhas := v_falhas || 'A não editou os contactos de at1'::text; end if;
    update public.athletes set nome = 'x' where id in (v_at4, v_at5);
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || format('A editou %s atletas de outra equipa ou de equipa arquivada', v_num); end if;
    update public.athlete_contacts set ee_telefone = 'x' where athlete_id in (v_at2, v_at4, v_at5);
    get diagnostics v_num = row_count;
    if v_num <> 0 then v_falhas := v_falhas || format('A editou %s contactos sem inscrição em vigor', v_num); end if;
    begin
      insert into public.athlete_contacts (athlete_id, ee_nome) values (v_at3, 'x')
      on conflict (athlete_id) do nothing;
      v_falhas := v_falhas || 'A escreveu contactos de uma atleta que já saiu'::text;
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
  n := 15; teste := 'v_historico_atleta: treinador só vê as inscrições das suas equipas; coordenador vê todas';
  begin
    perform pg_temp._cenario_atletas();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    select coalesce(array_agg(team_id), '{}') into v_ids from public.v_historico_atleta where athlete_id = v_at2;
    if v_ids is distinct from array[v_e1] then v_falhas := v_falhas || format('A vê %s', v_ids); end if;
    reset role;
    perform pg_temp._como(v_c);
    select coalesce(array_agg(team_id), '{}') into v_ids from public.v_historico_atleta where athlete_id = v_at2;
    reset role;
    if v_ids is distinct from array[v_e2] then v_falhas := v_falhas || format('C vê %s', v_ids); end if;
    perform pg_temp._como(v_coord);
    select count(*) into v_num from public.v_historico_atleta where athlete_id = v_at2 and epoca is not null;
    reset role;
    if v_num <> 2 then v_falhas := v_falhas || format('o coordenador vê %s linhas', v_num); end if;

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
  n := 16; teste := 'atleta criada e sem inscrição: só quem a criou a vê; inscrita noutra equipa, deixa de a ver';
  begin
    perform pg_temp._cenario_atletas();
    v_falhas := '{}';
    perform pg_temp._como(v_a);
    insert into public.athletes (nome) values ('RLS At Solta') returning id into v_id;
    reset role;
    perform pg_temp._como(v_c);
    select count(*) into v_num from public.athletes where id = v_id;
    reset role;
    if v_num <> 0 then v_falhas := v_falhas || 'C vê a atleta criada por A'::text; end if;

    perform pg_temp._como(v_coord);
    insert into public.athlete_teams (athlete_id, team_id) values (v_id, v_e2);
    reset role;
    perform pg_temp._como(v_a);
    select count(*) into v_num from public.athletes where id = v_id;
    reset role;
    if v_num <> 0 then v_falhas := v_falhas || 'A continua a ver a atleta inscrita só em E2'::text; end if;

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

select * from pg_temp.testes_rls_atletas();
