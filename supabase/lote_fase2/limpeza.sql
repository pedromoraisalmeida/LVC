-- =============================================================================
-- Lote da Fase 2 em produção: limpeza dos dados de teste
-- =============================================================================
-- Passo 4 de docs/lote-fase2-producao.md. Correr DEPOIS das 5 migrações do
-- lote (o script verifica-o e aborta se não).
--
-- Apaga (todas as linhas):
--   attendances, events, messages, competition_standings, competition_series,
--   athlete_contacts, athlete_teams, athletes, team_coaches, teams;
--   todas as contas do Auth exceto c_manter (a linha de public.users vai em
--   cascata) e os perfis de public.users sem conta no Auth.
-- Mantém: justifications (motivos), escaloes, epocas e a conta c_manter.
-- No fim valida a FK users_id_fkey, se tiver ficado NOT VALID na 2.1.
--
-- ENSAIO por omissão (c_ensaio = true): apaga, conta e desfaz tudo, e termina
-- com o erro "ENSAIO (nada foi apagado). Seria apagado: ...". Para apagar a
-- sério, mudar c_ensaio para false e voltar a correr. O bloco DO é um único
-- comando e corre numa só transação: se algo falhar, nada fica apagado. (Sem
-- BEGIN/COMMIT explícitos de propósito: um erro dentro de um BEGIN deixaria a
-- sessão do SQL Editor com a transação abortada.)
--
-- Ensaio no LVC-dev: c_manter = 'e2e_admin' e c_ensaio = true (não apaga nada).
-- =============================================================================

do $$
declare
  c_manter constant text    := 'pedroalmeida';  -- username da conta a manter
  c_ensaio constant boolean := true;            -- false = apagar a sério

  -- Pela ordem das FK sem ON DELETE CASCADE: presenças antes dos eventos,
  -- eventos, mensagens e séries antes das equipas.
  c_tabelas constant text[] := array[
    'attendances', 'events', 'messages', 'competition_standings', 'competition_series',
    'athlete_contacts', 'athlete_teams', 'athletes', 'team_coaches', 'teams'];

  v_id     uuid;
  v_n      bigint;
  v_tabela text;
  v_resumo text[] := '{}';
begin
  -- 1. Pré-condições -----------------------------------------------------------
  if to_regclass('public.athlete_teams') is null
     or to_regclass('public.team_coaches') is null
     or to_regclass('public.user_teams') is not null then
    raise exception 'As migrações da Fase 2 não estão todas aplicadas (ver verificacao.sql). Nada foi apagado.';
  end if;

  select count(*) into v_n from auth.users a where lower(a.email) = c_manter || '@lvc.local';
  if v_n <> 1 then
    raise exception 'Encontrei % contas % no Auth (esperava 1). Nada foi apagado.', v_n, c_manter;
  end if;
  select a.id into v_id from auth.users a where lower(a.email) = c_manter || '@lvc.local';

  if not exists (select 1 from public.users u
                 where u.id = v_id and u.role = 'super_admin' and u.ativo) then
    raise exception 'A conta % não é super_admin ativa em public.users. Nada foi apagado (ficarias sem ninguém para gerir contas).', c_manter
      using hint = 'Corrigir o perfil (documento, secção "Repor o acesso") e voltar a correr.';
  end if;

  -- 2. Dados ---------------------------------------------------------------
  foreach v_tabela in array c_tabelas loop
    execute format('delete from public.%I', v_tabela);
    get diagnostics v_n = row_count;
    v_resumo := v_resumo || format('%s %s', v_tabela, v_n);
  end loop;

  -- 3. Contas ------------------------------------------------------------------
  -- auth.identities, sessions, etc. vão em cascata; public.users também
  -- (users_id_fkey ON DELETE CASCADE).
  delete from auth.users a where a.id <> v_id;
  get diagnostics v_n = row_count;
  v_resumo := v_resumo || format('contas Auth %s', v_n);

  -- Perfis sem conta no Auth (a FK não os apanha se ficou NOT VALID).
  delete from public.users u where u.id <> v_id;
  get diagnostics v_n = row_count;
  v_resumo := v_resumo || format('perfis sem conta %s', v_n);

  if exists (select 1 from pg_constraint
             where conrelid = 'public.users'::regclass and conname = 'users_id_fkey'
               and not convalidated) then
    alter table public.users validate constraint users_id_fkey;
    v_resumo := v_resumo || 'users_id_fkey validada'::text;
  end if;

  -- 4. Fim -------------------------------------------------------------------
  if c_ensaio then
    raise exception using
      errcode = 'LVC00',
      message = 'ENSAIO (nada foi apagado). Seria apagado: ' || array_to_string(v_resumo, ', '),
      hint    = 'Para apagar a sério, pôr c_ensaio := false e voltar a correr.';
  end if;

  perform set_config('lvc.limpeza', array_to_string(v_resumo, ', '), false);
end $$;

select 'Apagado: ' || current_setting('lvc.limpeza') as resultado;
