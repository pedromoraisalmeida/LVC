-- =============================================================================
-- Tarefa 2.3: atletas (pessoa), inscrições por equipa e contactos do EE
-- =============================================================================
-- * athletes passa a ser a pessoa, independente da época: nome, ano_nascimento,
--   anonimizada_em e autoria. Saem team_id, numero, posicao e ativo.
-- * athlete_teams: inscrição de uma atleta numa equipa (de uma época), com
--   número, posições (lista fixa), entrada_em e saida_em. "Remover" uma atleta
--   = preencher saida_em; apagar fica só para o coordenador.
--   A atleta está inscrita no dia d se entrada_em <= d e (saida_em é nulo ou
--   d <= saida_em): a saida_em é o último dia em que ainda conta.
-- * athlete_contacts (1:1): contactos do encarregado de educação. O treinador
--   só os vê enquanto a atleta tiver uma inscrição em vigor numa equipa sua não
--   arquivada; depois disso continua a ver o nome (histórico).
-- * Helpers can_see_athlete e can_edit_athlete (mais atleta_tem_inscricao e
--   atleta_criada_sem_inscricao); vista v_historico_atleta.
-- * As políticas "Ler athletes" (qualquer autenticado via todas as atletas) e
--   "Gerenciar athletes" saem (docs/esquema-atual.md, secção 6, ponto 2).
--
-- Passagem dos dados:
--   * cada linha de athletes fica como pessoa com o MESMO id (attendances não
--     muda) e dá uma inscrição na equipa onde estava;
--   * numero passa para a inscrição; a posição em texto é convertida para a
--     lista fixa quando dá (sem distinguir maiúsculas, acentos nem espaços;
--     "Central/Zona 4" dá duas posições). O que não dá fica sem posição e o
--     texto original fica na cópia migracao_2_3.athletes;
--   * entrada_em = início da época da equipa; ativo = false dá saida_em;
--   * homónimos não são juntados (não há como confirmar que são a mesma pessoa).
--
-- Aplica-se no LVC-dev e, no fim da Fase 2, em produção (em lote).
-- Antes de aplicar em produção: supabase/diagnostico/previsao_atletas_2_3.sql
-- Reversão: supabase/reversoes/20261206100000_atletas_inscricoes.down.sql
--           (correr antes da reversão da 2.2)
-- Testes: supabase/tests/rls_atletas.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Conversão das posições (igual à do diagnóstico)
-- -----------------------------------------------------------------------------

create temporary table _posicoes_lista (codigo text primary key, norm text not null, ordem int not null)
on commit drop;
insert into _posicoes_lista values
  ('distribuidora', 'distribuidora', 1),
  ('oposta',        'oposta',        2),
  ('central',       'central',       3),
  ('zona_4',        'zona4',         4),
  ('libero',        'libero',        5);

create temporary table _posicoes_atleta on commit drop as
with partes as (
  select a.id, btrim(p.parte) as parte,
         replace(replace(lower(translate(btrim(p.parte),
           'ÁÀÂÃáàâãÉÈÊéèêÍÌíìÓÒÔÕóòôõÚÙúùÇç', 'AAAAaaaaEEEeeeIIiiOOOOooooUUuuCc')), ' ', ''), '_', '') as norm
  from public.athletes a
  cross join lateral regexp_split_to_table(coalesce(a.posicao, ''), '[/,;]') as p(parte)
  where btrim(p.parte) <> ''
)
select a.id,
       a.posicao as texto,
       coalesce((select array_agg(l.codigo order by l.ordem)
                 from _posicoes_lista l
                 where l.norm in (select pt.norm from partes pt where pt.id = a.id)), '{}') as posicoes,
       (select string_agg(pt.parte, ', ')
        from partes pt
        where pt.id = a.id and pt.norm not in (select norm from _posicoes_lista)) as nao_convertido
from public.athletes a;

do $$
declare v_txt text;
begin
  select string_agg(format('"%s"', texto), ', ') into v_txt
  from (select distinct texto from _posicoes_atleta where nao_convertido is not null) r;
  if v_txt is not null then
    raise notice 'Posições sem correspondência na lista fixa (ficam de fora; o texto está em migracao_2_3.athletes): %', v_txt;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 1. Cópia de segurança para a reversão, num esquema que a API não expõe.
--    Apagada numa migração de limpeza depois do lote de produção da Fase 2.
-- -----------------------------------------------------------------------------

create schema migracao_2_3;
revoke all on schema migracao_2_3 from public, anon, authenticated;

create table migracao_2_3.athletes as select * from public.athletes;

-- -----------------------------------------------------------------------------
-- 2. athlete_teams (inscrições) e passagem dos dados
-- -----------------------------------------------------------------------------

create table public.athlete_teams (
  athlete_id     uuid not null references public.athletes (id) on delete cascade,
  team_id        uuid not null references public.teams (id) on delete cascade,
  numero         integer check (numero >= 0),
  posicoes       text[] not null default '{}'
                 check (posicoes <@ array['distribuidora', 'oposta', 'central', 'zona_4', 'libero']),
  entrada_em     date not null default current_date,
  saida_em       date,
  criado_em      timestamptz not null default now(),
  criado_por     uuid references public.users (id) on delete set null,
  atualizado_em  timestamptz,
  atualizado_por uuid references public.users (id) on delete set null,
  primary key (athlete_id, team_id),
  constraint athlete_teams_saida_check check (saida_em >= entrada_em)
);

create index athlete_teams_team_id_idx on public.athlete_teams (team_id);

-- O número é único entre as inscrições em vigor da mesma equipa; fica livre
-- quando a atleta sai.
create unique index athlete_teams_numero_key on public.athlete_teams (team_id, numero)
  where saida_em is null and numero is not null;

insert into public.athlete_teams (athlete_id, team_id, numero, posicoes, entrada_em, saida_em, criado_em)
select a.id,
       a.team_id,
       a.numero,
       p.posicoes,
       ep.data_inicio,
       case when coalesce(a.ativo, true) then null
            else greatest(ep.data_inicio, coalesce((a.atualizado_em at time zone 'UTC')::date, current_date)) end,
       coalesce(a.criado_em at time zone 'UTC', now())
from public.athletes a
join _posicoes_atleta p on p.id = a.id
join public.teams t on t.id = a.team_id
join public.epocas ep on ep.id = t.epoca_id;

do $$
declare v_n int;
begin
  select count(*) into v_n
  from (select lower(btrim(nome)) from public.athletes group by 1 having count(*) > 1) r;
  if v_n > 0 then
    raise notice '% nomes de atleta repetidos ficaram como pessoas diferentes (ver o diagnóstico; a fusão fica para a 3.5).', v_n;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 3. athletes: só a pessoa
-- -----------------------------------------------------------------------------

drop policy "Ler athletes" on public.athletes;
drop policy "Gerenciar athletes" on public.athletes;

-- Os índices idx_athletes_* e o UNIQUE (team_id, numero) saem com as colunas.
alter table public.athletes
  drop column team_id,
  drop column numero,
  drop column posicao,
  drop column ativo;

-- Os timestamps antigos foram escritos por now() num servidor em UTC.
alter table public.athletes
  alter column criado_em     type timestamptz using coalesce(criado_em at time zone 'UTC', now()),
  alter column criado_em     set not null,
  alter column atualizado_em type timestamptz using atualizado_em at time zone 'UTC',
  alter column atualizado_em drop default,
  add column ano_nascimento smallint check (ano_nascimento between 1900 and 2100),
  add column anonimizada_em timestamptz,
  add column criado_por     uuid references public.users (id) on delete set null,
  add column atualizado_por uuid references public.users (id) on delete set null;

create trigger athletes_carimbar_autoria
  before insert or update on public.athletes
  for each row execute function public.carimbar_autoria();

-- -----------------------------------------------------------------------------
-- 4. athlete_contacts (contactos do encarregado de educação)
-- -----------------------------------------------------------------------------

create table public.athlete_contacts (
  athlete_id     uuid primary key references public.athletes (id) on delete cascade,
  ee_nome        text,
  ee_telefone    text,
  ee_email       text,
  criado_em      timestamptz not null default now(),
  criado_por     uuid references public.users (id) on delete set null,
  atualizado_em  timestamptz,
  atualizado_por uuid references public.users (id) on delete set null
);

create trigger athlete_contacts_carimbar_autoria
  before insert or update on public.athlete_contacts
  for each row execute function public.carimbar_autoria();

-- -----------------------------------------------------------------------------
-- 5. Triggers de athlete_teams
-- -----------------------------------------------------------------------------

-- Posições sem repetidos e pela ordem da lista; um cliente não inscreve atletas
-- numa equipa arquivada (equipas pendentes são aceites, A6).
create function public.athlete_teams_validar()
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

create trigger athlete_teams_validar
  before insert or update on public.athlete_teams
  for each row execute function public.athlete_teams_validar();

create trigger athlete_teams_carimbar_autoria
  before insert or update on public.athlete_teams
  for each row execute function public.carimbar_autoria();

-- -----------------------------------------------------------------------------
-- 6. Helpers de RLS (SECURITY DEFINER, STABLE, search_path fixo)
-- -----------------------------------------------------------------------------

-- A atleta tem alguma inscrição, em qualquer equipa (incluindo as que quem
-- pergunta não vê).
create function public.atleta_tem_inscricao(p_athlete_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.athlete_teams at where at.athlete_id = p_athlete_id)
$$;

-- Atleta criada por quem pergunta e ainda sem nenhuma inscrição (o passo entre
-- "criar a atleta" e "inscrevê-la").
create function public.atleta_criada_sem_inscricao(p_athlete_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.app_role() is not null
     and exists (select 1 from public.athletes a
                 where a.id = p_athlete_id and a.criado_por = auth.uid())
     and not public.atleta_tem_inscricao(p_athlete_id)
$$;

-- Coordenador, ou treinador de uma equipa onde a atleta está ou esteve
-- inscrita, ou quem a criou enquanto não tiver inscrições.
create function public.can_see_athlete(p_athlete_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.is_coord()
      or (public.app_role() is not null
          and exists (select 1 from public.athlete_teams at
                      join public.team_coaches tc on tc.team_id = at.team_id
                      where at.athlete_id = p_athlete_id and tc.user_id = auth.uid()))
      or public.atleta_criada_sem_inscricao(p_athlete_id)
$$;

-- Coordenador, ou treinador de uma equipa não arquivada onde a atleta tem uma
-- inscrição em vigor (saida_em vazia ou >= hoje), ou quem a criou enquanto não
-- tiver inscrições. Regra para editar a atleta e ver/editar os contactos do EE.
create function public.can_edit_athlete(p_athlete_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.is_coord()
      or (public.app_role() is not null
          and exists (select 1 from public.athlete_teams at
                      join public.team_coaches tc on tc.team_id = at.team_id
                      join public.teams t on t.id = at.team_id
                      where at.athlete_id = p_athlete_id
                        and tc.user_id = auth.uid()
                        and t.estado <> 'arquivada'
                        and (at.saida_em is null or at.saida_em >= current_date)))
      or public.atleta_criada_sem_inscricao(p_athlete_id)
$$;

grant execute on function public.atleta_tem_inscricao(uuid) to authenticated;
grant execute on function public.atleta_criada_sem_inscricao(uuid) to authenticated;
grant execute on function public.can_see_athlete(uuid) to authenticated;
grant execute on function public.can_edit_athlete(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Vista v_historico_atleta: uma linha por inscrição (security_invoker: o
--    treinador só vê as inscrições das suas equipas; o coordenador vê tudo)
-- -----------------------------------------------------------------------------

create view public.v_historico_atleta
with (security_invoker = true) as
select at.athlete_id,
       a.nome,
       at.team_id,
       t.nome       as equipa,
       t.escalao,
       es.nome      as escalao_nome,
       t.epoca_id,
       ep.nome      as epoca,
       ep.data_inicio as epoca_inicio,
       at.numero,
       at.posicoes,
       at.entrada_em,
       at.saida_em
from public.athlete_teams at
join public.athletes a  on a.id = at.athlete_id
join public.teams t     on t.id = at.team_id
join public.epocas ep   on ep.id = t.epoca_id
left join public.escaloes es on es.codigo = t.escalao;

-- -----------------------------------------------------------------------------
-- 8. RLS e privilégios
-- -----------------------------------------------------------------------------

-- athletes. No SELECT, o caso "criei e ainda não inscrevi" é escrito com a
-- coluna criado_por para funcionar também no RETURNING do próprio INSERT (as
-- funções STABLE não veem a linha que o comando está a inserir).
create policy athletes_select on public.athletes
  for select to authenticated
  using (public.can_see_athlete(id)
         or (criado_por = (select auth.uid()) and public.app_role() is not null
             and not public.atleta_tem_inscricao(id)));

create policy athletes_insert on public.athletes
  for insert to authenticated
  with check (public.app_role() is not null);

create policy athletes_update on public.athletes
  for update to authenticated
  using (public.can_edit_athlete(id))
  with check (public.can_edit_athlete(id));

create policy athletes_delete on public.athletes
  for delete to authenticated
  using (public.is_coord());

revoke all on public.athletes from anon, authenticated;
grant select, delete on public.athletes to authenticated;
grant insert (id, nome, ano_nascimento) on public.athletes to authenticated;
grant update (nome, ano_nascimento) on public.athletes to authenticated;

-- athlete_teams. Para inscrever, é preciso gerir a equipa e já ver a atleta
-- (um treinador não inscreve atletas de outras equipas que não conhece).
alter table public.athlete_teams enable row level security;

create policy athlete_teams_select on public.athlete_teams
  for select to authenticated
  using (public.can_manage_team(team_id));

create policy athlete_teams_insert on public.athlete_teams
  for insert to authenticated
  with check (public.can_manage_team(team_id) and public.can_see_athlete(athlete_id));

create policy athlete_teams_update on public.athlete_teams
  for update to authenticated
  using (public.can_manage_team(team_id))
  with check (public.can_manage_team(team_id));

create policy athlete_teams_delete on public.athlete_teams
  for delete to authenticated
  using (public.is_coord());

revoke all on public.athlete_teams from anon, authenticated;
grant select, delete on public.athlete_teams to authenticated;
grant insert (athlete_id, team_id, numero, posicoes, entrada_em, saida_em)
  on public.athlete_teams to authenticated;
grant update (numero, posicoes, entrada_em, saida_em) on public.athlete_teams to authenticated;

-- athlete_contacts
alter table public.athlete_contacts enable row level security;

create policy athlete_contacts_select on public.athlete_contacts
  for select to authenticated
  using (public.can_edit_athlete(athlete_id));

create policy athlete_contacts_insert on public.athlete_contacts
  for insert to authenticated
  with check (public.can_edit_athlete(athlete_id));

create policy athlete_contacts_update on public.athlete_contacts
  for update to authenticated
  using (public.can_edit_athlete(athlete_id))
  with check (public.can_edit_athlete(athlete_id));

create policy athlete_contacts_delete on public.athlete_contacts
  for delete to authenticated
  using (public.is_coord());

revoke all on public.athlete_contacts from anon, authenticated;
grant select, delete on public.athlete_contacts to authenticated;
grant insert (athlete_id, ee_nome, ee_telefone, ee_email) on public.athlete_contacts to authenticated;
grant update (ee_nome, ee_telefone, ee_email) on public.athlete_contacts to authenticated;

-- v_historico_atleta
revoke all on public.v_historico_atleta from anon, authenticated;
grant select on public.v_historico_atleta to authenticated;

commit;
