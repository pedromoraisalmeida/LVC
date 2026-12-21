-- =============================================================================
-- Tarefa 3.4 (complemento): posição "Universal" (código universal)
-- =============================================================================
-- * O CHECK de athlete_teams.posicoes passa a aceitar 'universal', no fim da
--   lista fixa: distribuidora, oposta, central, zona_4, libero, universal.
-- * O trigger athlete_teams_validar ordena as posições por esta lista (a
--   universal fica depois do líbero).
--
-- Compatível com o código do main e com o da 3.4: só alarga a lista (todas as
-- linhas existentes continuam válidas) e a função do trigger mantém o resto do
-- comportamento igual ao da 20261206100000.
--
-- Aplicar depois da 20261221100000_gestao_atletas.
-- Reversão: supabase/reversoes/20261221120000_posicao_universal.down.sql
-- Testes: supabase/tests/rls_atletas_gestao.sql (teste 9)
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. CHECK das posições. O da 2.3 foi criado inline no CREATE TABLE (nome
--    gerado, normalmente athlete_teams_posicoes_check): procura-se pela
--    definição, para não deixar um CHECK antigo a recusar 'universal'.
-- -----------------------------------------------------------------------------

do $$
declare
  v_nomes text[];
  v_nome  text;
begin
  select array_agg(conname) into v_nomes
  from pg_constraint
  where conrelid = 'public.athlete_teams'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) like '%posicoes%';

  if coalesce(cardinality(v_nomes), 0) <> 1 then
    raise exception 'Esperava 1 CHECK sobre athlete_teams.posicoes e encontrei %: %. Rever antes de migrar.',
      coalesce(cardinality(v_nomes), 0), v_nomes;
  end if;

  foreach v_nome in array v_nomes loop
    execute format('alter table public.athlete_teams drop constraint %I', v_nome);
  end loop;
end $$;

alter table public.athlete_teams
  add constraint athlete_teams_posicoes_check
  check (posicoes <@ array['distribuidora', 'oposta', 'central', 'zona_4', 'libero', 'universal']);

-- -----------------------------------------------------------------------------
-- 2. Trigger: mesma função da 2.3, com a universal no fim da ordem
-- -----------------------------------------------------------------------------

create or replace function public.athlete_teams_validar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.posicoes := array(
    select p from unnest(coalesce(new.posicoes, '{}')) p
    group by p
    order by array_position(array['distribuidora', 'oposta', 'central', 'zona_4', 'libero', 'universal'], p), p);

  if tg_op = 'INSERT' and current_user = 'authenticated'
     and exists (select 1 from public.teams t where t.id = new.team_id and t.estado = 'arquivada') then
    raise exception 'Não se inscrevem atletas numa equipa arquivada.';
  end if;
  return new;
end;
$$;

commit;
