-- =============================================================================
-- Migração base (baseline): esquema de produção a 2026-12-03
-- =============================================================================
-- Reproduz o esquema `public` documentado em docs/esquema-atual.md, já com as
-- correções manuais feitas em produção a 2026-12-03 (secção 7 do documento):
--   * "Ler athletes" e "Justifications - Public read" só para `authenticated`;
--   * TRUNCATE revogado a `anon` e `authenticated`.
--
-- Serve para criar um projeto vazio (LVC-dev) igual a produção. NÃO se aplica
-- em produção, onde este esquema já existe. Quando se usar a CLI do Supabase,
-- marca-se como aplicada em produção com:
--   supabase migration repair --status applied 20261203141440
--
-- O esquema é reproduzido tal como está, defeitos incluídos (por exemplo,
-- `users.id` sem FK para `auth.users`, `attendances` sem UNIQUE por evento e
-- atleta, o nome com gralha "uper_admin_manage_all_user_teams"). As correções
-- são feitas nas migrações da Fase 2.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- Tabelas
-- -----------------------------------------------------------------------------

create table public.users (
  id            uuid primary key default gen_random_uuid(),
  email         varchar(255) not null unique,
  role          varchar(50)  not null,
  nome          varchar(255) not null,
  numero        integer,
  posicao       varchar(100),
  criado_em     timestamp default now(),
  atualizado_em timestamp default now()
);

create table public.teams (
  id            uuid primary key default gen_random_uuid(),
  name          varchar(255) not null,
  escalao       varchar(100) not null,
  descricao     text,
  ativo         boolean default true,
  criado_em     timestamp default now(),
  atualizado_em timestamp default now()
);

create table public.user_teams (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null references public.users(id) on delete cascade,
  team_id   uuid not null references public.teams(id) on delete cascade,
  role      varchar(50) not null,
  criado_em timestamp default now(),
  unique (user_id, team_id)
);

create table public.athletes (
  id            uuid primary key default gen_random_uuid(),
  team_id       uuid not null references public.teams(id) on delete cascade,
  nome          varchar(255) not null,
  numero        integer not null,
  posicao       varchar(50) not null,
  ativo         boolean default true,
  criado_em     timestamp default now(),
  atualizado_em timestamp default now(),
  unique (team_id, numero)
);

create table public.competition_series (
  id            uuid primary key default gen_random_uuid(),
  team_id       uuid not null references public.teams(id),
  nome          varchar(255) not null,
  temporada     varchar(50),
  tipo          varchar(100),
  descricao     text,
  ativo         boolean default true,
  criado_em     timestamp default now(),
  atualizado_em timestamp default now()
);

create table public.competition_standings (
  id            uuid primary key default gen_random_uuid(),
  serie_id      uuid not null references public.competition_series(id),
  posicao       integer not null,
  equipa_nome   varchar(255) not null,
  jogos         integer default 0,
  vitorias      integer default 0,
  derrotas      integer default 0,
  sets_favor    integer default 0,
  sets_contra   integer default 0,
  pontos        integer default 0,
  atualizado_em timestamp default now()
);

create table public.events (
  id                   uuid primary key default gen_random_uuid(),
  team_id              uuid not null references public.teams(id),
  serie_id             uuid,  -- sem FK em produção
  tipo                 varchar(50)  not null,
  data                 date         not null,
  hora                 time         not null,
  local                varchar(255) not null,
  oponente             varchar(255),
  descricao            text,
  "sets_nós"           integer,
  sets_oponente        integer,
  resultado_confirmado boolean default false,
  criado_em            timestamp default now(),
  atualizado_em        timestamp default now()
);

create table public.justifications (
  id        uuid primary key default gen_random_uuid(),
  tipo      varchar(100) not null,
  descricao text,
  criado_em timestamp default now()
);

create table public.attendances (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid references public.users(id),
  event_id         uuid not null references public.events(id),
  status           varchar(50) not null,
  justification_id uuid references public.justifications(id),
  notas            text,
  marcado_em       timestamp default now(),
  confirmado_em    timestamp,
  atualizado_em    timestamp default now(),
  athlete_id       uuid references public.athletes(id) on delete cascade
);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  team_id         uuid not null references public.teams(id),
  autor_id        uuid not null references public.users(id),
  tipo            varchar(50) not null,
  titulo          varchar(255),
  conteudo        text not null,
  anexo_url       varchar(500),
  criado_em       timestamp default now(),
  atualizado_em   timestamp default now(),
  visibility      varchar(50) default 'all',
  tipo_mensagem   varchar(50) default 'grupo',
  destinatario_id uuid  -- sem FK em produção
);

-- -----------------------------------------------------------------------------
-- Índices (além dos criados pelas PK e UNIQUE)
-- -----------------------------------------------------------------------------

create index idx_athletes_numero                 on public.athletes (numero);
create index idx_athletes_team_id                on public.athletes (team_id);
create index idx_attendances_athlete_id          on public.attendances (athlete_id);
create index idx_attendances_event_id            on public.attendances (event_id);
create index idx_attendances_user_id             on public.attendances (user_id);
create index idx_competition_series_team_id      on public.competition_series (team_id);
create index idx_competition_standings_serie_id  on public.competition_standings (serie_id);
create index idx_events_serie_id                 on public.events (serie_id);
create index idx_events_team_id                  on public.events (team_id);
create index idx_messages_team_id                on public.messages (team_id);
create index idx_user_teams_team_id              on public.user_teams (team_id);
create index idx_user_teams_user_id              on public.user_teams (user_id);

-- -----------------------------------------------------------------------------
-- Privilégios
-- Em produção, anon e authenticated têm todos os privilégios exceto TRUNCATE
-- (revogado a 2026-12-03). Os privilégios de anon são revogados na tarefa 2.1.
-- -----------------------------------------------------------------------------

grant select, insert, update, delete, references, trigger
  on all tables in schema public to anon, authenticated;
revoke truncate on all tables in schema public from anon, authenticated;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------

alter table public.users                 enable row level security;
alter table public.teams                 enable row level security;
alter table public.user_teams            enable row level security;
alter table public.athletes              enable row level security;
alter table public.competition_series    enable row level security;
alter table public.competition_standings enable row level security;
alter table public.events                enable row level security;
alter table public.justifications        enable row level security;
alter table public.attendances           enable row level security;
alter table public.messages              enable row level security;

-- users -----------------------------------------------------------------------
create policy "Users - Allow select" on public.users
  for select to public
  using (auth.uid() is not null);

-- teams -----------------------------------------------------------------------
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

-- user_teams ------------------------------------------------------------------
create policy "super_admin_see_all_user_teams" on public.user_teams
  for select to public
  using (
    exists (select 1 from public.users
            where users.id = auth.uid() and users.role = 'super_admin')
    or user_id = auth.uid()
  );

-- O nome com gralha é o de produção.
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

-- athletes --------------------------------------------------------------------
-- Corrigido a 2026-12-03: era "to public" (incluía anon).
create policy "Ler athletes" on public.athletes
  for select to authenticated
  using (true);

create policy "Gerenciar athletes" on public.athletes
  for all to public
  using (exists (select 1 from public.users
                 where users.id = auth.uid() and users.role = 'super_admin'));

-- events ----------------------------------------------------------------------
create policy "events_team_member_select" on public.events
  for select to public
  using (
    team_id in (select user_teams.team_id from public.user_teams
                where user_teams.user_id = auth.uid())
    or exists (select 1 from public.user_teams
               where user_teams.user_id = auth.uid()
                 and user_teams.role = 'coordenador')
  );

-- attendances -----------------------------------------------------------------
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

-- justifications --------------------------------------------------------------
-- Corrigido a 2026-12-03: era "to public" (incluía anon).
create policy "Justifications - Public read" on public.justifications
  for select to authenticated
  using (true);

-- messages --------------------------------------------------------------------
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

-- competition_series ----------------------------------------------------------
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

-- competition_standings -------------------------------------------------------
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
-- Perfil criado automaticamente para cada conta nova do Auth
-- (será substituído na tarefa 2.1)
-- -----------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (id, email, role, nome)
  values (
    new.id,
    new.email,
    'jogador', -- papel por omissão
    split_part(new.email, '@', 1)
  );
  return new;
end;
$$;

-- Como em produção: só postgres (dono) e service_role podem executar a função.
revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to service_role;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

commit;
