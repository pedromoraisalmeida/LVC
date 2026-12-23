-- =============================================================================
-- Tarefa 3.4: gestão de atletas e inscrições
-- =============================================================================
-- * criar_atleta_inscrita(...): cria a atleta, a inscrição numa equipa e (se
--   vier algum campo) o contacto do EE numa só transação. SECURITY INVOKER: o
--   RLS, os triggers e os privilégios por coluna aplicam-se como nos INSERTs
--   feitos pelo cliente; a função só garante que um erro (número repetido,
--   equipa de outro treinador, equipa arquivada) não deixa uma atleta solta.
--   É a função que a importação por CSV vai usar.
-- * athletes_impedir_apagar_com_presencas: apagar uma atleta só é possível se
--   não tiver presenças registadas (atleta criada por engano). Sem isto, o
--   "on delete cascade" de attendances.athlete_id apagava as presenças em
--   silêncio. Vale para todos (cliente, service_role, postgres): quem precisar
--   mesmo de apagar tem de apagar as presenças primeiro, de propósito (é o que
--   o seed faz). Erro com SQLSTATE 23001 (restrict_violation).
--
-- Compatível com o código do main: só acrescenta uma função e um trigger. O
-- main não apaga atletas pela interface.
--
-- Reversão: supabase/reversoes/20261221100000_gestao_atletas.down.sql
-- Testes: supabase/tests/rls_atletas_gestao.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Criar atleta + inscrição (+ contacto do EE)
-- -----------------------------------------------------------------------------

create function public.criar_atleta_inscrita(
  p_nome           text,
  p_team_id        uuid,
  p_ano_nascimento smallint default null,
  p_numero         integer  default null,
  p_posicoes       text[]   default '{}',
  p_entrada_em     date     default null,
  p_ee_nome        text     default null,
  p_ee_telefone    text     default null,
  p_ee_email       text     default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
  v_nome text := nullif(btrim(coalesce(p_nome, '')), '');
  v_ee_nome text := nullif(btrim(coalesce(p_ee_nome, '')), '');
  v_ee_telefone text := nullif(btrim(coalesce(p_ee_telefone, '')), '');
  v_ee_email text := nullif(btrim(coalesce(p_ee_email, '')), '');
begin
  if v_nome is null then
    raise exception using errcode = '23502', message = 'O nome da atleta é obrigatório.';
  end if;
  if p_team_id is null then
    raise exception using errcode = '23502', message = 'Falta a equipa da inscrição.';
  end if;

  -- Sem RETURNING: o id é gerado aqui (o caso "criei e ainda não inscrevi" do
  -- SELECT de athletes não é preciso).
  insert into public.athletes (id, nome, ano_nascimento)
  values (v_id, v_nome, p_ano_nascimento);

  insert into public.athlete_teams (athlete_id, team_id, numero, posicoes, entrada_em)
  values (v_id, p_team_id, p_numero, coalesce(p_posicoes, '{}'), coalesce(p_entrada_em, current_date));

  if v_ee_nome is not null or v_ee_telefone is not null or v_ee_email is not null then
    insert into public.athlete_contacts (athlete_id, ee_nome, ee_telefone, ee_email)
    values (v_id, v_ee_nome, v_ee_telefone, v_ee_email);
  end if;

  return v_id;
end;
$$;

revoke all on function public.criar_atleta_inscrita(text, uuid, smallint, integer, text[], date, text, text, text)
  from public, anon;
grant execute on function public.criar_atleta_inscrita(text, uuid, smallint, integer, text[], date, text, text, text)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Não apagar atletas com presenças registadas
-- -----------------------------------------------------------------------------

create function public.athletes_impedir_apagar_com_presencas()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.attendances a where a.athlete_id = old.id) then
    raise exception using
      errcode = '23001',
      message = format('A atleta %s tem presenças registadas e não pode ser apagada.', old.nome),
      hint = 'Usa «Remover» para registar a saída da equipa; as presenças ficam no histórico.';
  end if;
  return old;
end;
$$;

create trigger athletes_impedir_apagar_com_presencas
  before delete on public.athletes
  for each row execute function public.athletes_impedir_apagar_com_presencas();

commit;
