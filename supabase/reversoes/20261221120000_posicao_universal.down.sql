-- Reversão da migração 20261221120000_posicao_universal.
-- Volta à lista de 5 posições da 2.3 (CHECK e ordem do trigger).
--
-- Não apaga dados: se alguma inscrição já tiver a posição 'universal', a
-- reversão pára com a lista dessas inscrições. Decidir o que fazer com elas
-- (por exemplo, tirar a posição com
--   update public.athlete_teams set posicoes = array_remove(posicoes, 'universal')
--   where 'universal' = any (posicoes);
-- ) e voltar a correr.
-- Correr antes da reversão da 20261221100000_gestao_atletas.

begin;

do $$
declare v_txt text;
begin
  select string_agg(format('%s/%s', athlete_id, team_id), ', ') into v_txt
  from public.athlete_teams
  where 'universal' = any (posicoes);
  if v_txt is not null then
    raise exception 'Há inscrições com a posição universal (athlete_id/team_id): %. Tratar antes de reverter.', v_txt;
  end if;
end $$;

alter table public.athlete_teams drop constraint athlete_teams_posicoes_check;
alter table public.athlete_teams
  add constraint athlete_teams_posicoes_check
  check (posicoes <@ array['distribuidora', 'oposta', 'central', 'zona_4', 'libero']);

create or replace function public.athlete_teams_validar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.posicoes := array(
    select p from unnest(coalesce(new.posicoes, '{}')) p
    group by p
    order by array_position(array['distribuidora', 'oposta', 'central', 'zona_4', 'libero'], p), p);

  if tg_op = 'INSERT' and current_user = 'authenticated'
     and exists (select 1 from public.teams t where t.id = new.team_id and t.estado = 'arquivada') then
    raise exception 'Não se inscrevem atletas numa equipa arquivada.';
  end if;
  return new;
end;
$$;

commit;
