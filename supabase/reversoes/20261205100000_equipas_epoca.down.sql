-- =============================================================================
-- Reversão de 20261205100000_equipas_epoca.sql
-- =============================================================================
-- Fica fora de supabase/migrations/ para a CLI não a correr. Usa as cópias em
-- migracao_2_2 (por isso só funciona antes da migração de limpeza que as apaga).
-- Correr ANTES da reversão da 2.1, que precisa de user_teams.
--
-- * user_teams volta com as ligações da cópia; as ligações criadas depois da
--   migração (team_coaches) entram como 'treinador'.
-- * teams: name, escalão em texto (o da cópia; nas equipas novas, o nome do
--   escalão) e ativo (= estado aprovada ou ativa). As equipas de outras épocas
--   ficam, sem época.
-- * Políticas de teams, user_teams, events, attendances, messages e
--   competition_* voltam às da baseline; os helpers voltam aos da 2.1.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. user_teams
-- -----------------------------------------------------------------------------

create table public.user_teams (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null references public.users(id) on delete cascade,
  team_id   uuid not null references public.teams(id) on delete cascade,
  role      varchar(50) not null,
  criado_em timestamp default now(),
  unique (user_id, team_id)
);
create index idx_user_teams_team_id on public.user_teams (team_id);
create index idx_user_teams_user_id on public.user_teams (user_id);

insert into public.user_teams (id, user_id, team_id, role, criado_em)
select b.id, b.user_id, b.team_id, b.role, b.criado_em
from migracao_2_2.user_teams b
where exists (select 1 from public.users u where u.id = b.user_id)
  and exists (select 1 from public.teams t where t.id = b.team_id);

insert into public.user_teams (user_id, team_id, role, criado_em)
select tc.user_id, tc.team_id, 'treinador', tc.criado_em at time zone 'UTC'
from public.team_coaches tc
on conflict (user_id, team_id) do nothing;

alter table public.user_teams enable row level security;
revoke all on public.user_teams from anon, authenticated;
grant select, insert, update, delete, references, trigger on public.user_teams to authenticated;

create policy "super_admin_see_all_user_teams" on public.user_teams
  for select to public
  using (
    exists (select 1 from public.users
            where users.id = auth.uid() and users.role = 'super_admin')
    or user_id = auth.uid()
  );

create policy "uper_admin_manage_all_user_teams" on public.user_teams
  for insert to public
  with check (exists (select 1 from public.users
                      where users.id = auth.uid() and users.role = 'super_admin'));

create policy "super_admin_manage_all_user_teams" on public.user_teams
  for update to public
  using (exists (select 1 from public.users
                 where users.id = auth.uid() and users.role = 'super_admin'))
  with check (exists (select 1 from public.users
                      where users.id = auth.uid() and users.role = 'super_admin'));

create policy "super_admin_manage_all_user_teams_delete" on public.user_teams
  for delete to public
  using (exists (select 1 from public.users
                 where users.id = auth.uid() and users.role = 'super_admin'));

-- -----------------------------------------------------------------------------
-- 2. Helpers da 2.1 (sobre user_teams)
-- -----------------------------------------------------------------------------

create or replace function public.is_coach_of(p_team_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.app_role() is not null
     and exists (select 1 from public.user_teams ut
                 where ut.user_id = auth.uid()
                   and ut.team_id = p_team_id
                   and ut.role in ('treinador', 'coordenador'))
$$;

create or replace function public.partilha_equipa(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.app_role() is not null
     and exists (select 1 from public.user_teams a
                 join public.user_teams b on b.team_id = a.team_id
                 where a.user_id = auth.uid()
                   and b.user_id = p_user_id
                   and a.role in ('treinador', 'coordenador')
                   and b.role in ('treinador', 'coordenador'))
$$;

-- -----------------------------------------------------------------------------
-- 3. Políticas da baseline
-- -----------------------------------------------------------------------------

drop policy teams_select on public.teams;
drop policy teams_insert on public.teams;
drop policy teams_update on public.teams;
drop policy teams_delete on public.teams;

create policy "teams_accessible" on public.teams
  for select to public
  using (
    id in (select user_teams.team_id from public.user_teams
           where user_teams.user_id = auth.uid())
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role in ('coordenador', 'super_admin'))
  );

create policy "teams_super_admin_select" on public.teams
  for select to authenticated
  using (exists (select 1 from public.users u
                 where u.id = auth.uid() and u.role = 'super_admin'));

revoke all on public.teams from authenticated;
grant select, insert, update, delete, references, trigger on public.teams to authenticated;

drop policy events_select on public.events;

create policy "events_team_member_select" on public.events
  for select to public
  using (
    team_id in (select user_teams.team_id from public.user_teams
                where user_teams.user_id = auth.uid())
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  );

drop policy attendances_select on public.attendances;
drop policy attendances_insert on public.attendances;
drop policy attendances_update on public.attendances;
drop policy attendances_delete on public.attendances;

create policy "attendances_team_member_crud" on public.attendances
  for select to public
  using (
    event_id in (select events.id from public.events
                 where events.team_id in (select user_teams.team_id from public.user_teams
                                          where user_teams.user_id = auth.uid()))
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  );

create policy "attendances_team_member_insert" on public.attendances
  for insert to public
  with check (
    exists (select 1 from public.events e
            join public.user_teams ut on e.team_id = ut.team_id
            where e.id = attendances.event_id and ut.user_id = auth.uid())
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  );

create policy "attendances_team_member_update" on public.attendances
  for update to public
  using (
    exists (select 1 from public.events e
            join public.user_teams ut on e.team_id = ut.team_id
            where e.id = attendances.event_id and ut.user_id = auth.uid())
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  )
  with check (
    exists (select 1 from public.events e
            join public.user_teams ut on e.team_id = ut.team_id
            where e.id = attendances.event_id and ut.user_id = auth.uid())
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  );

create policy "attendances_team_member_delete" on public.attendances
  for delete to public
  using (
    exists (select 1 from public.events e
            join public.user_teams ut on e.team_id = ut.team_id
            where e.id = attendances.event_id and ut.user_id = auth.uid())
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  );

create policy "messages_team_member_select" on public.messages
  for select to public
  using (
    team_id in (select user_teams.team_id from public.user_teams
                where user_teams.user_id = auth.uid())
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  );

create policy "messages_team_member_insert" on public.messages
  for insert to public
  with check (
    team_id in (select user_teams.team_id from public.user_teams
                where user_teams.user_id = auth.uid())
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  );

create policy "messages_author_only" on public.messages
  for update to public
  using (
    autor_id = auth.uid()
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  )
  with check (
    autor_id = auth.uid()
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  );

create policy "messages_author_only_Delete" on public.messages
  for delete to public
  using (
    autor_id = auth.uid()
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  );

create policy "Series - View own teams" on public.competition_series
  for select to public
  using (
    team_id in (select user_teams.team_id from public.user_teams
                where user_teams.user_id = auth.uid())
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  );

create policy "Series - Insert own teams" on public.competition_series
  for insert to public
  with check (
    team_id in (select user_teams.team_id from public.user_teams
                where user_teams.user_id = auth.uid()
                  and user_teams.role in ('treinador', 'coordenador'))
  );

create policy "Series - Update own teams" on public.competition_series
  for update to public
  using (
    team_id in (select user_teams.team_id from public.user_teams
                where user_teams.user_id = auth.uid()
                  and user_teams.role in ('treinador', 'coordenador'))
  );

create policy "Standings - View own series" on public.competition_standings
  for select to public
  using (
    (select competition_series.team_id from public.competition_series
     where competition_series.id = competition_standings.serie_id)
      in (select user_teams.team_id from public.user_teams
          where user_teams.user_id = auth.uid())
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  );

-- -----------------------------------------------------------------------------
-- 4. Objetos novos
-- -----------------------------------------------------------------------------

drop view public.teams_alertas;
drop table public.team_coaches;  -- leva os triggers dela
drop trigger teams_validar on public.teams;
drop trigger teams_carimbar_autoria on public.teams;
drop trigger teams_associar_proponente on public.teams;
drop function public.team_coaches_ativar();
drop function public.team_coaches_validar();
drop function public.teams_associar_proponente();
drop function public.teams_validar();

-- -----------------------------------------------------------------------------
-- 5. teams: estrutura antiga
-- -----------------------------------------------------------------------------

alter table public.teams
  add column ativo boolean default true;

update public.teams set ativo = estado in ('aprovada', 'ativa');

alter table public.teams
  drop constraint teams_escalao_fkey,
  drop constraint teams_estado_check,
  drop constraint teams_epoca_nome_key;

update public.teams t
set escalao = e.nome
from public.escaloes e
where e.codigo = t.escalao;

update public.teams t
set escalao = b.escalao,
    ativo   = b.ativo
from migracao_2_2.teams_antes b
where b.id = t.id;

alter table public.teams
  alter column escalao       type varchar(100),
  alter column criado_em     type timestamp using criado_em at time zone 'UTC',
  alter column criado_em     drop not null,
  alter column atualizado_em type timestamp using atualizado_em at time zone 'UTC',
  alter column atualizado_em set default now(),
  drop column epoca_id,
  drop column estado,
  drop column proposta_por,
  drop column aprovada_por,
  drop column aprovada_em,
  drop column ativada_em,
  drop column equipa_anterior_id,
  drop column criado_por,
  drop column atualizado_por;

alter table public.teams rename column nome to name;

drop schema migracao_2_2 cascade;

commit;
