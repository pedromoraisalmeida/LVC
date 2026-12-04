-- =============================================================================
-- Tarefa 2.2: equipas por época, team_coaches, estados e alertas
-- =============================================================================
-- * teams passa a ter uma linha por equipa por época: epoca_id, estado
--   (pendente | aprovada | ativa | arquivada), proposta e aprovação, escalão da
--   lista fixa (FK para escaloes), autoria. A coluna name passa a nome e ativo sai.
-- * team_coaches (treinador ou coordenador ativo, no máximo 2 por equipa)
--   substitui user_teams, que é apagada.
-- * Triggers: o treinador só propõe (fica pendente e é associado como
--   treinador); só o coordenador aprova; uma equipa aprovada com 2 treinadores
--   passa a ativa; uma equipa ativa continua ativa se um treinador sair (A1).
-- * Vista teams_alertas: equipas ativas com menos de 2 treinadores (só para
--   coordenador e super_admin).
-- * Helpers is_coach_of e partilha_equipa passam a usar team_coaches; as
--   políticas de teams, events e attendances são reescritas sobre os helpers.
-- * As políticas de messages e competition_* citavam user_teams e são apagadas:
--   as tabelas ficam com RLS e sem políticas (ninguém lhes acede pelo cliente)
--   até à migração de limpeza que as apaga.
--
-- Passagem de user_teams para team_coaches:
--   * linhas 'treinador' de contas ativas com papel treinador ou coordenador;
--   * linhas 'coordenador'/'super_admin' NÃO passam (o coordenador é global
--     desde a 2.1 e vê todas as equipas); ficam na cópia migracao_2_2.user_teams.
-- Todas as equipas existentes ficam na época atual (2026/27): ativo -> 'ativa',
-- não ativo -> 'arquivada'. Equipas ativas com menos de 2 treinadores aparecem
-- em teams_alertas.
--
-- Aplica-se no LVC-dev e, no fim da Fase 2, em produção (em lote).
-- Antes de aplicar em produção: supabase/diagnostico/previsao_equipas_2_2.sql
-- Reversão: supabase/reversoes/20261205100000_equipas_epoca.down.sql
--           (correr antes da reversão da 2.1)
-- Testes: supabase/tests/rls_equipas.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Pré-verificações (abortam com a lista do que corrigir à mão)
-- -----------------------------------------------------------------------------

-- Correspondência entre o escalão em texto livre e a lista fixa: pelo nome ou
-- pelo código, sem distinguir maiúsculas nem espaços nas pontas.
create temporary table _escalao_equipa on commit drop as
select t.id,
       t.escalao as texto,
       (select e.codigo from public.escaloes e
        where lower(btrim(t.escalao)) in (lower(e.nome), e.codigo,
                                          replace(lower(e.nome), ' ', '_'))) as codigo
from public.teams t;

do $$
declare v_txt text;
begin
  if not exists (select 1 from public.epocas where atual) then
    raise exception 'Não há época atual em epocas: as equipas existentes não têm onde ficar.';
  end if;

  select string_agg(distinct format('"%s"', texto), ', ') into v_txt
  from _escalao_equipa where codigo is null;
  if v_txt is not null then
    raise exception 'Escalões de teams sem correspondência em escaloes: %. Corrigir antes de migrar.', v_txt;
  end if;

  select string_agg(name, ', ') into v_txt
  from (select name from public.teams group by name having count(*) > 1) r;
  if v_txt is not null then
    raise exception 'Nomes de equipa repetidos: %. Ficariam na mesma época; corrigir antes de migrar.', v_txt;
  end if;

  select string_agg(t.name, ', ') into v_txt
  from public.teams t
  where (select count(*) from public.user_teams ut
         join public.users u on u.id = ut.user_id
         where ut.team_id = t.id and ut.role = 'treinador'
           and u.ativo and u.role in ('treinador', 'coordenador')) > 2;
  if v_txt is not null then
    raise exception 'Equipas com mais de 2 treinadores em user_teams: %. Deixar no máximo 2 antes de migrar.', v_txt;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 1. Cópia de segurança para a reversão, num esquema que a API não expõe.
--    Apagada numa migração de limpeza depois do lote de produção da Fase 2.
-- -----------------------------------------------------------------------------

create schema migracao_2_2;
revoke all on schema migracao_2_2 from public, anon, authenticated;

create table migracao_2_2.user_teams as select * from public.user_teams;

create table migracao_2_2.teams_antes as
  select id, name, escalao, ativo, criado_em, atualizado_em from public.teams;

-- -----------------------------------------------------------------------------
-- 2. teams: estrutura nova
-- -----------------------------------------------------------------------------

alter table public.teams rename column name to nome;

alter table public.teams
  add column epoca_id           uuid references public.epocas (id) on delete restrict,
  add column estado             text not null default 'pendente',
  add column proposta_por       uuid references public.users (id) on delete set null,
  add column aprovada_por       uuid references public.users (id) on delete set null,
  add column aprovada_em        timestamptz,
  add column ativada_em         timestamptz,
  add column equipa_anterior_id uuid references public.teams (id) on delete set null,
  add column criado_por         uuid references public.users (id) on delete set null,
  add column atualizado_por     uuid references public.users (id) on delete set null;

-- Os timestamps antigos foram escritos por now() num servidor em UTC.
alter table public.teams
  alter column criado_em     type timestamptz using criado_em at time zone 'UTC',
  alter column atualizado_em type timestamptz using atualizado_em at time zone 'UTC',
  alter column atualizado_em drop default,
  alter column escalao       type text;

-- -----------------------------------------------------------------------------
-- 3. teams: dados (todas na época atual)
-- -----------------------------------------------------------------------------

update public.teams t
set epoca_id    = (select id from public.epocas where atual),
    escalao     = m.codigo,
    estado      = case when coalesce(t.ativo, true) then 'ativa' else 'arquivada' end,
    aprovada_em = case when coalesce(t.ativo, true) then now() end,
    ativada_em  = case when coalesce(t.ativo, true) then now() end,
    criado_em   = coalesce(t.criado_em, now())
from _escalao_equipa m
where m.id = t.id;

alter table public.teams
  alter column epoca_id  set not null,
  alter column criado_em set not null,
  add constraint teams_estado_check
    check (estado in ('pendente', 'aprovada', 'ativa', 'arquivada')),
  add constraint teams_escalao_fkey foreign key (escalao)
    references public.escaloes (codigo) on update cascade,
  add constraint teams_epoca_nome_key unique (epoca_id, nome),
  drop column ativo;

-- -----------------------------------------------------------------------------
-- 4. team_coaches
-- -----------------------------------------------------------------------------

create table public.team_coaches (
  team_id    uuid not null references public.teams (id) on delete cascade,
  user_id    uuid not null references public.users (id) on delete cascade,
  criado_em  timestamptz not null default now(),
  criado_por uuid references public.users (id) on delete set null,
  primary key (team_id, user_id)
);

create index team_coaches_user_id_idx on public.team_coaches (user_id);

-- -----------------------------------------------------------------------------
-- 5. Triggers de teams e team_coaches
--    As regras de proposta, aprovação e estado aplicam-se a pedidos de clientes
--    (current_user = 'authenticated'). Migrações, seed, SQL Editor, service_role
--    e as funções SECURITY DEFINER abaixo passam sem elas. A regra "aprovada +
--    2 treinadores = ativa" aplica-se sempre.
-- -----------------------------------------------------------------------------

create function public.teams_validar()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_cliente boolean := current_user = 'authenticated';
begin
  if tg_op = 'INSERT' then
    if new.epoca_id is null then
      select e.id into new.epoca_id from public.epocas e where e.atual;
      if new.epoca_id is null then
        raise exception 'Não há época atual: indica a época da equipa.';
      end if;
    end if;

    if v_cliente then
      if public.is_coord() then
        if new.estado not in ('pendente', 'aprovada') then
          raise exception 'Uma equipa nova fica pendente ou aprovada; passa a ativa quando tiver 2 treinadores.';
        end if;
        new.proposta_por := null;
      else
        if not exists (select 1 from public.epocas e
                       where e.id = new.epoca_id and e.data_fim >= current_date) then
          raise exception 'Só se propõem equipas para a época atual ou para uma época futura.';
        end if;
        new.estado       := 'pendente';
        new.proposta_por := auth.uid();
      end if;
      new.aprovada_por := null;
      new.aprovada_em  := null;
      new.ativada_em   := null;
      if new.estado = 'aprovada' then
        new.aprovada_por := auth.uid();
        new.aprovada_em  := now();
      end if;
    else
      if new.estado in ('aprovada', 'ativa') then
        new.aprovada_em := coalesce(new.aprovada_em, now());
      end if;
      if new.estado = 'ativa' then
        new.ativada_em := coalesce(new.ativada_em, now());
      end if;
    end if;
    return new;
  end if;

  -- UPDATE
  if v_cliente then
    if new.epoca_id is distinct from old.epoca_id then
      raise exception 'A época de uma equipa não muda (a equipa de outra época é outra linha).';
    end if;
    new.proposta_por := old.proposta_por;
    new.aprovada_por := old.aprovada_por;
    new.aprovada_em  := old.aprovada_em;
    new.ativada_em   := old.ativada_em;

    if new.estado is distinct from old.estado then
      if not public.is_coord() then
        raise exception 'Só o coordenador aprova ou muda o estado de uma equipa.';
      end if;
      if (old.estado, new.estado) not in (('pendente', 'aprovada'), ('pendente', 'arquivada'),
                                          ('aprovada', 'arquivada'), ('ativa', 'arquivada'),
                                          ('arquivada', 'aprovada')) then
        raise exception 'Mudança de estado não permitida: % -> %. Uma equipa só passa a ativa quando tem 2 treinadores.',
          old.estado, new.estado;
      end if;
      if new.estado = 'aprovada' then
        new.aprovada_por := auth.uid();
        new.aprovada_em  := now();
      end if;
    end if;
  end if;

  -- Aprovada com 2 treinadores: ativa.
  if new.estado = 'aprovada'
     and (select count(*) from public.team_coaches tc where tc.team_id = new.id) >= 2 then
    new.estado     := 'ativa';
    new.ativada_em := now();
  end if;
  return new;
end;
$$;

create trigger teams_validar
  before insert or update on public.teams
  for each row execute function public.teams_validar();

create trigger teams_carimbar_autoria
  before insert or update on public.teams
  for each row execute function public.carimbar_autoria();

-- Quem propõe fica associado como treinador. SECURITY DEFINER: o treinador não
-- tem escrita em team_coaches.
create function public.teams_associar_proponente()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.proposta_por is not null then
    insert into public.team_coaches (team_id, user_id)
    values (new.id, new.proposta_por)
    on conflict do nothing;
  end if;
  return null;
end;
$$;

create trigger teams_associar_proponente
  after insert on public.teams
  for each row execute function public.teams_associar_proponente();

-- Máximo 2 treinadores; só contas ativas de treinador ou coordenador; nunca em
-- equipas arquivadas. Bloqueia a linha da equipa para que dois pedidos em
-- paralelo não deixem 3 treinadores.
create function public.team_coaches_validar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado text;
begin
  select t.estado into v_estado from public.teams t where t.id = new.team_id for update;
  if not found then
    return new;  -- a FK dá o erro
  end if;
  if v_estado = 'arquivada' then
    raise exception 'Não se associam treinadores a uma equipa arquivada.';
  end if;
  if not exists (select 1 from public.users u
                 where u.id = new.user_id and u.ativo
                   and u.role in ('treinador', 'coordenador')) then
    raise exception 'Só contas ativas de treinador ou coordenador podem treinar uma equipa.';
  end if;
  if (select count(*) from public.team_coaches tc
      where tc.team_id = new.team_id and tc.user_id <> new.user_id) >= 2 then
    raise exception 'A equipa já tem 2 treinadores.';
  end if;

  if tg_op = 'INSERT' then
    -- Função SECURITY DEFINER: current_user é o dono. O papel do pedido vê-se no
    -- GUC "role" (o SET ROLE do PostgREST), que não muda dentro da função.
    if coalesce(current_setting('role', true), '') = 'authenticated' then
      new.criado_em  := now();
      new.criado_por := auth.uid();
    else
      new.criado_por := coalesce(new.criado_por, auth.uid());
    end if;
  else
    new.criado_em  := old.criado_em;
    new.criado_por := old.criado_por;
  end if;
  return new;
end;
$$;

create trigger team_coaches_validar
  before insert or update on public.team_coaches
  for each row execute function public.team_coaches_validar();

-- Uma equipa aprovada que fica com 2 treinadores passa a ativa. A saída de um
-- treinador não muda o estado (A1): aparece em teams_alertas.
create function public.team_coaches_ativar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.teams t
  set estado = 'ativa', ativada_em = now()
  where t.id = new.team_id
    and t.estado = 'aprovada'
    and (select count(*) from public.team_coaches tc where tc.team_id = new.team_id) >= 2;
  return null;
end;
$$;

create trigger team_coaches_ativar
  after insert or update on public.team_coaches
  for each row execute function public.team_coaches_ativar();

-- -----------------------------------------------------------------------------
-- 6. Passagem de user_teams para team_coaches (com os triggers já ativos)
-- -----------------------------------------------------------------------------

insert into public.team_coaches (team_id, user_id, criado_em)
select ut.team_id, ut.user_id, coalesce(ut.criado_em at time zone 'UTC', now())
from public.user_teams ut
join public.users u on u.id = ut.user_id
join public.teams t on t.id = ut.team_id
where ut.role = 'treinador'
  and u.ativo
  and u.role in ('treinador', 'coordenador')
  and t.estado <> 'arquivada';

do $$
declare v_n int;
begin
  select count(*) into v_n
  from public.user_teams ut
  where not exists (select 1 from public.team_coaches tc
                    where tc.team_id = ut.team_id and tc.user_id = ut.user_id);
  if v_n > 0 then
    raise notice '% ligações de user_teams não passaram para team_coaches (coordenador, super_admin, contas inativas ou equipas arquivadas). Estão em migracao_2_2.user_teams.', v_n;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 7. Helpers de RLS sobre team_coaches (mesma assinatura: mantêm o EXECUTE)
-- -----------------------------------------------------------------------------

create or replace function public.is_coach_of(p_team_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.app_role() is not null
     and exists (select 1 from public.team_coaches tc
                 where tc.user_id = auth.uid()
                   and tc.team_id = p_team_id)
$$;

-- O utilizador autenticado e p_user_id treinam a mesma equipa.
create or replace function public.partilha_equipa(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.app_role() is not null
     and exists (select 1 from public.team_coaches a
                 join public.team_coaches b on b.team_id = a.team_id
                 where a.user_id = auth.uid()
                   and b.user_id = p_user_id)
$$;

-- -----------------------------------------------------------------------------
-- 8. Vista teams_alertas: equipas ativas com menos de 2 treinadores
-- -----------------------------------------------------------------------------

create view public.teams_alertas
with (security_invoker = true) as
select t.id as team_id,
       t.epoca_id,
       t.nome,
       t.escalao,
       count(tc.user_id)::int as n_treinadores
from public.teams t
left join public.team_coaches tc on tc.team_id = t.id
where t.estado = 'ativa'
  and public.is_coord()
group by t.id
having count(tc.user_id) < 2;

-- -----------------------------------------------------------------------------
-- 9. RLS e privilégios
-- -----------------------------------------------------------------------------

-- teams
drop policy "teams_accessible" on public.teams;
drop policy "teams_super_admin_select" on public.teams;

create policy teams_select on public.teams
  for select to authenticated
  using (public.is_coord()
         or public.is_coach_of(id)
         or (proposta_por = (select auth.uid()) and public.app_role() is not null));

-- O trigger força estado = 'pendente' e proposta_por = auth.uid() ao treinador.
create policy teams_insert on public.teams
  for insert to authenticated
  with check (public.is_coord()
              or (public.app_role() is not null
                  and proposta_por = (select auth.uid())
                  and estado = 'pendente'));

create policy teams_update on public.teams
  for update to authenticated
  using (public.is_coord()
         or (proposta_por = (select auth.uid()) and estado = 'pendente'
             and public.app_role() is not null))
  with check (public.is_coord()
              or (proposta_por = (select auth.uid()) and estado = 'pendente'));

create policy teams_delete on public.teams
  for delete to authenticated
  using (public.is_coord());

revoke all on public.teams from anon, authenticated;
grant select, insert, update, delete on public.teams to authenticated;

-- team_coaches
alter table public.team_coaches enable row level security;
revoke all on public.team_coaches from anon, authenticated;
grant select, insert, delete on public.team_coaches to authenticated;

create policy team_coaches_select on public.team_coaches
  for select to authenticated
  using (public.is_coord() or public.is_coach_of(team_id));

create policy team_coaches_insert on public.team_coaches
  for insert to authenticated
  with check (public.is_coord());

create policy team_coaches_delete on public.team_coaches
  for delete to authenticated
  using (public.is_coord());

-- teams_alertas
revoke all on public.teams_alertas from anon, authenticated;
grant select on public.teams_alertas to authenticated;

-- events: só leitura, como antes (a escrita vem na 4.1)
drop policy "events_team_member_select" on public.events;

create policy events_select on public.events
  for select to authenticated
  using (public.can_manage_team(team_id));

-- attendances: CRUD nos eventos das equipas que o utilizador gere
drop policy "attendances_team_member_crud"   on public.attendances;
drop policy "attendances_team_member_insert" on public.attendances;
drop policy "attendances_team_member_update" on public.attendances;
drop policy "attendances_team_member_delete" on public.attendances;

create policy attendances_select on public.attendances
  for select to authenticated
  using (exists (select 1 from public.events e
                 where e.id = attendances.event_id and public.can_manage_team(e.team_id)));

create policy attendances_insert on public.attendances
  for insert to authenticated
  with check (exists (select 1 from public.events e
                      where e.id = attendances.event_id and public.can_manage_team(e.team_id)));

create policy attendances_update on public.attendances
  for update to authenticated
  using (exists (select 1 from public.events e
                 where e.id = attendances.event_id and public.can_manage_team(e.team_id)))
  with check (exists (select 1 from public.events e
                      where e.id = attendances.event_id and public.can_manage_team(e.team_id)));

create policy attendances_delete on public.attendances
  for delete to authenticated
  using (exists (select 1 from public.events e
                 where e.id = attendances.event_id and public.can_manage_team(e.team_id)));

-- messages e competition_*: sem uso desde a 1.2; as políticas citavam user_teams.
drop policy "messages_team_member_select"  on public.messages;
drop policy "messages_team_member_insert"  on public.messages;
drop policy "messages_author_only"         on public.messages;
drop policy "messages_author_only_Delete"  on public.messages;
drop policy "Series - View own teams"      on public.competition_series;
drop policy "Series - Insert own teams"    on public.competition_series;
drop policy "Series - Update own teams"    on public.competition_series;
drop policy "Standings - View own series"  on public.competition_standings;

-- -----------------------------------------------------------------------------
-- 10. user_teams sai (as políticas dela vão com a tabela)
-- -----------------------------------------------------------------------------

drop table public.user_teams;

commit;
