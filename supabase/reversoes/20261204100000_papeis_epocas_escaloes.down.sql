-- =============================================================================
-- Reversão de 20261204100000_papeis_epocas_escaloes.sql
-- =============================================================================
-- Fica fora de supabase/migrations/ para a CLI não a correr. Usa as cópias em
-- migracao_2_1 (por isso só funciona antes da migração de limpeza que as apaga).
--
-- Não desfaz as correções manuais de 2026-12-03 (já eram o estado de produção).
-- Contas criadas depois da migração não têm cópia e mantêm o papel novo.
-- =============================================================================

begin;

-- anon e PUBLIC voltam aos privilégios por omissão do Supabase (sem TRUNCATE)
grant select, insert, update, delete, references, trigger
  on all tables in schema public to anon;
alter default privileges for role postgres in schema public grant all on tables    to anon;
alter default privileges for role postgres in schema public grant all on sequences to anon;
alter default privileges for role postgres in schema public grant all on functions to anon;
alter default privileges for role postgres grant execute on functions to public;
-- (Antes da migração, a única função de public era handle_new_user, que já não
-- tinha EXECUTE para PUBLIC nem anon; as funções novas são apagadas abaixo.)

drop table public.epocas;
drop table public.escaloes;
drop function public.carimbar_autoria();

drop policy users_select on public.users;
drop policy users_update_proprio on public.users;
create policy "Users - Allow select" on public.users
  for select to public
  using (auth.uid() is not null);

revoke update (nome) on public.users from authenticated;
grant select, insert, update, delete, references, trigger on public.users to authenticated;

drop function public.partilha_equipa(uuid);
drop function public.can_manage_team(uuid);
drop function public.is_coach_of(uuid);
drop function public.is_coord();
drop function public.app_role();

drop trigger users_tocar_atualizado_em on public.users;
drop function public.tocar_atualizado_em();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into public.users (id, email, role, nome)
  values (new.id, new.email, 'jogador', split_part(new.email, '@', 1));
  return new;
end;
$$;

alter table public.users
  drop constraint users_id_fkey,
  drop constraint users_role_check,
  add column numero integer,
  add column posicao varchar(100);

update public.users u
set role    = b.role,
    numero  = b.numero,
    posicao = b.posicao
from migracao_2_1.users_antes b
where b.id = u.id;

alter table public.users
  drop column username,
  drop column ativo;

insert into public.user_teams
select r.*
from migracao_2_1.user_teams_removidos r
where exists (select 1 from public.users u where u.id = r.user_id)
  and exists (select 1 from public.teams t where t.id = r.team_id)
on conflict do nothing;

drop schema migracao_2_1 cascade;

commit;
