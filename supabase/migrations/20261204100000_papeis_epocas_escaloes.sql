-- =============================================================================
-- Tarefa 2.1: papéis novos, épocas, escalões, privilégios e helpers de RLS
-- =============================================================================
-- * Versiona as correções manuais de 2026-12-03 (docs/esquema-atual.md, secção 7).
-- * users: username, ativo, papéis novos (super_admin | coordenador | treinador),
--   FK para auth.users, privilégios por coluna (o cliente só altera o `nome`).
-- * handle_new_user novo: o papel vem de raw_app_meta_data (só o service_role o
--   escreve); sem papel válido a conta fica 'treinador' e inativa.
-- * Funções auxiliares de RLS: app_role, is_coord, is_coach_of, can_manage_team,
--   partilha_equipa. (can_see_athlete fica para a 2.3, depende de athlete_teams.)
-- * Tabelas escaloes (lista fixa) e epocas (com a época 2026/27 como atual).
-- * anon perde todos os privilégios em public. PUBLIC (de quem o anon herda)
--   perde o EXECUTE nas funções de public e nas funções futuras.
--
-- Aplica-se no LVC-dev e, no fim da Fase 2, em produção (em lote).
-- Antes de aplicar em produção: supabase/diagnostico/previsao_papeis_2_1.sql
-- Reversão: supabase/reversoes/20261204100000_papeis_epocas_escaloes.down.sql
-- Testes: supabase/tests/rls_utilizadores.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Pré-verificação: o username é a parte do email antes do @ e tem de ser único
-- -----------------------------------------------------------------------------

do $$
declare v_repetidos text;
begin
  select string_agg(u, ', ') into v_repetidos
  from (select split_part(lower(email), '@', 1) as u
        from public.users group by 1 having count(*) > 1) r;
  if v_repetidos is not null then
    raise exception 'Usernames repetidos em users: %. Resolver antes de migrar.', v_repetidos;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 1. Correções manuais de 2026-12-03. Idempotentes: já estão em produção e na
--    baseline; ficam aqui versionadas. (O registo público desligado é uma
--    definição do Auth, não do Postgres.)
-- -----------------------------------------------------------------------------

alter policy "Ler athletes" on public.athletes to authenticated;
alter policy "Justifications - Public read" on public.justifications to authenticated;
revoke truncate on all tables in schema public from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Cópia de segurança para a reversão, num esquema que a API não expõe.
--    Apagada numa migração de limpeza depois do lote de produção da Fase 2.
-- -----------------------------------------------------------------------------

create schema migracao_2_1;
revoke all on schema migracao_2_1 from public, anon, authenticated;

create table migracao_2_1.users_antes as
  select id, role, numero, posicao from public.users;

create table migracao_2_1.user_teams_removidos as
  select * from public.user_teams
  where role not in ('treinador', 'coordenador', 'super_admin');

-- -----------------------------------------------------------------------------
-- 3. users: colunas novas e conversão dos papéis
--    super_admin                                   -> super_admin
--    coordenador (users.role ou em qualquer equipa) -> coordenador
--    treinador em alguma equipa                    -> treinador
--    só jogador / sem equipa / papel desconhecido  -> treinador, inativo
-- -----------------------------------------------------------------------------

alter table public.users
  add column username varchar(255),
  add column ativo    boolean not null default true;

update public.users set username = split_part(lower(email), '@', 1);

alter table public.users
  alter column username set not null,
  add constraint users_username_key unique (username);

update public.users u
set role  = m.novo_role,
    ativo = m.ativo
from (
  select u2.id,
         case
           when u2.role = 'super_admin' then 'super_admin'
           when u2.role = 'coordenador'
             or exists (select 1 from public.user_teams ut
                        where ut.user_id = u2.id
                          and ut.role in ('coordenador', 'super_admin'))
             then 'coordenador'
           else 'treinador'
         end as novo_role,
         (u2.role in ('super_admin', 'coordenador', 'treinador')
          or exists (select 1 from public.user_teams ut
                     where ut.user_id = u2.id
                       and ut.role in ('coordenador', 'treinador', 'super_admin')))
           as ativo
  from public.users u2
) m
where m.id = u.id;

-- As ligações de "jogador" (e valores desconhecidos) saem; a cópia está em
-- migracao_2_1.user_teams_removidos.
delete from public.user_teams
where role not in ('treinador', 'coordenador', 'super_admin');

alter table public.users
  add constraint users_role_check
    check (role in ('super_admin', 'coordenador', 'treinador')),
  drop column numero,
  drop column posicao;

-- FK para o Auth. NOT VALID para a migração não falhar se houver linhas órfãs;
-- nesse caso fica por validar até se limparem (as linhas novas são verificadas).
alter table public.users
  add constraint users_id_fkey foreign key (id)
  references auth.users (id) on delete cascade not valid;

do $$
begin
  if not exists (select 1 from public.users u
                 where not exists (select 1 from auth.users a where a.id = u.id)) then
    alter table public.users validate constraint users_id_fkey;
  else
    raise notice 'users tem linhas sem conta no Auth: users_id_fkey fica NOT VALID.';
  end if;
end $$;

create function public.tocar_atualizado_em()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

create trigger users_tocar_atualizado_em
  before update on public.users
  for each row execute function public.tocar_atualizado_em();

-- -----------------------------------------------------------------------------
-- 4. Funções auxiliares de RLS (SECURITY DEFINER, STABLE, search_path fixo).
--    Na 2.2, is_coach_of e partilha_equipa passam a usar team_coaches.
-- -----------------------------------------------------------------------------

-- Papel do utilizador autenticado; null se não tiver perfil ou estiver inativo.
create function public.app_role()
returns text
language sql stable security definer
set search_path = ''
as $$
  select u.role from public.users u where u.id = auth.uid() and u.ativo
$$;

create function public.is_coord()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(public.app_role() in ('coordenador', 'super_admin'), false)
$$;

create function public.is_coach_of(p_team_id uuid)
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

create function public.can_manage_team(p_team_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.is_coord() or public.is_coach_of(p_team_id)
$$;

-- O utilizador autenticado e p_user_id treinam (ou coordenam) a mesma equipa.
create function public.partilha_equipa(p_user_id uuid)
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
-- 5. users: RLS e privilégios por coluna
-- -----------------------------------------------------------------------------

drop policy "Users - Allow select" on public.users;

create policy users_select on public.users
  for select to authenticated
  using (id = (select auth.uid()) or public.is_coord() or public.partilha_equipa(id));

create policy users_update_proprio on public.users
  for update to authenticated
  using (id = (select auth.uid()) and ativo)
  with check (id = (select auth.uid()));

-- role e ativo só mudam pela Edge Function (service_role). Ninguém insere nem
-- apaga pelo cliente: as contas são criadas pelo handle_new_user.
revoke all on public.users from authenticated;
grant select on public.users to authenticated;
grant update (nome) on public.users to authenticated;

-- -----------------------------------------------------------------------------
-- 6. handle_new_user novo. raw_app_meta_data só é escrito pelo service_role
--    (Edge Function admin-users); raw_user_meta_data, que o próprio utilizador
--    controla no registo, é ignorado. Sem papel válido: 'treinador' inativo.
-- -----------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role   text    := new.raw_app_meta_data ->> 'role';
  v_valido boolean := coalesce(v_role in ('super_admin', 'coordenador', 'treinador'), false);
begin
  insert into public.users (id, email, username, nome, role, ativo)
  values (
    new.id,
    lower(new.email),
    split_part(lower(new.email), '@', 1),
    coalesce(nullif(btrim(new.raw_app_meta_data ->> 'nome'), ''),
             split_part(new.email, '@', 1)),
    case when v_valido then v_role else 'treinador' end,
    v_valido
  );
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Autoria: criado_*/atualizado_* preenchidos a partir de auth.uid(), nunca
--    do cliente (convenção do PLAN.md).
-- -----------------------------------------------------------------------------

create function public.carimbar_autoria()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.criado_em      := now();
    new.criado_por     := auth.uid();
    new.atualizado_em  := null;
    new.atualizado_por := null;
  else
    new.criado_em      := old.criado_em;
    new.criado_por     := old.criado_por;
    new.atualizado_em  := now();
    new.atualizado_por := auth.uid();
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. escaloes: lista fixa, só leitura
-- -----------------------------------------------------------------------------

create table public.escaloes (
  codigo text primary key,
  nome   text not null unique,
  ordem  smallint not null unique
);

insert into public.escaloes (codigo, nome, ordem) values
  ('giravolei',  'GiraVolei',  1),
  ('minis_a',    'Minis A',    2),
  ('minis',      'Minis',      3),
  ('infantis',   'Infantis',   4),
  ('iniciados',  'Iniciados',  5),
  ('juvenis',    'Juvenis',    6),
  ('juniores',   'Juniores',   7),
  ('seniores_m', 'Seniores M', 8),
  ('seniores_f', 'Seniores F', 9);

alter table public.escaloes enable row level security;
revoke all on public.escaloes from anon, authenticated;
grant select on public.escaloes to authenticated;

create policy escaloes_select on public.escaloes
  for select to authenticated using (true);

-- -----------------------------------------------------------------------------
-- 9. epocas: todos leem; só coordenador e super_admin gerem
-- -----------------------------------------------------------------------------

create table public.epocas (
  id             uuid primary key default gen_random_uuid(),
  nome           text not null unique check (nome ~ '^\d{4}/\d{2}$'),
  data_inicio    date not null,
  data_fim       date not null,
  atual          boolean not null default false,
  criado_em      timestamptz not null default now(),
  criado_por     uuid references public.users (id) on delete set null,
  atualizado_em  timestamptz,
  atualizado_por uuid references public.users (id) on delete set null,
  constraint epocas_datas_check check (data_fim > data_inicio)
);

-- Só pode haver uma época atual.
create unique index epocas_uma_atual on public.epocas (atual) where atual;

create trigger epocas_carimbar_autoria
  before insert or update on public.epocas
  for each row execute function public.carimbar_autoria();

alter table public.epocas enable row level security;
revoke all on public.epocas from anon, authenticated;
grant select, insert, update, delete on public.epocas to authenticated;

create policy epocas_select on public.epocas
  for select to authenticated using (true);
create policy epocas_insert on public.epocas
  for insert to authenticated with check (public.is_coord());
create policy epocas_update on public.epocas
  for update to authenticated using (public.is_coord()) with check (public.is_coord());
create policy epocas_delete on public.epocas
  for delete to authenticated using (public.is_coord());

-- Época atual (a 2.2 associa-lhe as equipas que já existem).
insert into public.epocas (nome, data_inicio, data_fim, atual)
values ('2026/27', '2026-09-01', '2027-08-31', true);

-- -----------------------------------------------------------------------------
-- 10. anon sem privilégios em public; PUBLIC sem EXECUTE nas funções
-- -----------------------------------------------------------------------------

-- Tabelas e sequências existentes e futuras.
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges for role postgres in schema public revoke all on tables    from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;

-- Funções existentes de public: sem EXECUTE para PUBLIC (de quem o anon herda) e
-- para anon. Excluem-se as que pertencem a extensões (geridas pelo Supabase).
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_proc'::regclass
                        and d.objid = p.oid
                        and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon', f.assinatura);
  end loop;
end $$;

-- Funções futuras criadas pelo postgres. O EXECUTE para PUBLIC é um default
-- global do Postgres e só se revoga sem "in schema" (os defaults por esquema
-- somam-se ao global). O grant do Supabase ao anon é por esquema.
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke all on functions from anon;

-- Os helpers de RLS são chamados pelas políticas com o papel de quem consulta.
-- (As funções de trigger não precisam de EXECUTE para disparar.)
grant execute on function
  public.app_role(),
  public.is_coord(),
  public.is_coach_of(uuid),
  public.can_manage_team(uuid),
  public.partilha_equipa(uuid)
to authenticated;

commit;
