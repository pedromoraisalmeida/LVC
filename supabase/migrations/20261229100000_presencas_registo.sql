-- =============================================================================
-- Tarefa 5.1: presenças com 5 estados e registo de alterações
-- =============================================================================
-- * attendances: PK (event_id, athlete_id); estado (presente, falta,
--   falta_justificada, atraso, saida_antecipada); motivo (doenca, escola,
--   lesao, outro) obrigatório na falta justificada e só nela; autoria
--   (criado_por/criado_em, atualizado_por/atualizado_em).
-- * attendance_log: uma linha por marcação, alteração ou remoção, com o estado
--   e o motivo antes e depois, quem e quando. Só o trigger escreve, e o autor é
--   sempre auth.uid().
-- * Só se cria uma presença a uma atleta inscrita na equipa na data do evento.
--
-- Passagem dos dados:
--   * cópia integral de attendances e justifications em migracao_5_1;
--   * confirmado -> presente; ausente e falta -> falta; justificado ->
--     falta_justificada. Motivos: Doença -> doenca, Lesão -> lesao,
--     Escola/Exames -> escola; os outros, e as justificadas sem motivo ->
--     outro (o motivo original fica em justification_id e na cópia);
--   * o autor das presenças antigas fica vazio (nunca foi guardado);
--   * duplicadas (mesmo evento e atleta) com o mesmo estado e motivo juntam-se
--     na mais recente. Duplicadas contraditórias, linhas sem atleta e estados
--     desconhecidos param a migração, sem mudar nada;
--   * não gera linhas em attendance_log (verificado no fim).
--
-- Compatível com o código do main: status, justification_id, a tabela
-- justifications e o id (com UNIQUE) ficam até à 5.2, e um trigger mantém
-- status/justification_id e estado/motivo iguais nos dois sentidos. Aplicar
-- ANTES do merge. Precisa da 20261224100000_excecoes_cancelamentos.
--
-- Antes de aplicar em produção: supabase/diagnostico/previsao_presencas_5_1.sql
-- Reversão: supabase/reversoes/20261229100000_presencas_registo.down.sql
-- Testes: supabase/tests/rls_presencas.sql
-- =============================================================================

begin;

lock table public.attendances in access exclusive mode;
lock table public.justifications in share row exclusive mode;

-- -----------------------------------------------------------------------------
-- 1. Cópia de segurança, num esquema que a API não expõe. Apagada numa
--    migração de limpeza posterior.
-- -----------------------------------------------------------------------------

create schema migracao_5_1;
revoke all on schema migracao_5_1 from public, anon, authenticated;

create table migracao_5_1.attendances    as select * from public.attendances;
create table migracao_5_1.justifications as select * from public.justifications;

-- -----------------------------------------------------------------------------
-- 2. Colunas novas
-- -----------------------------------------------------------------------------

alter table public.attendances
  add column estado         text,
  add column motivo         text,
  add column criado_em      timestamptz,
  add column criado_por     uuid references public.users (id) on delete set null,
  add column atualizado_por uuid references public.users (id) on delete set null,
  alter column atualizado_em drop default;

-- A coluna antiga user_id (sem uso; sai na 5.2) também não bloqueia apagar contas.
alter table public.attendances
  drop constraint attendances_user_id_fkey,
  add constraint attendances_user_id_fkey
    foreign key (user_id) references public.users (id) on delete set null;

-- -----------------------------------------------------------------------------
-- 3. status/justification_id <-> estado/motivo (até à 5.2)
-- -----------------------------------------------------------------------------
-- Quem escreve estado/motivo (código novo) atualiza as colunas antigas, e quem
-- escreve status/justification_id (código anterior à 5.1) atualiza as novas. Se
-- vierem as duas, mandam as novas. Para o código antigo, atraso e saída
-- antecipada são 'confirmado'.

create function public.attendances_sincronizar()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_pelo_status boolean;
  v_tipo        text;
begin
  if new.estado is null then
    v_pelo_status := true;
  elsif tg_op = 'INSERT' then
    v_pelo_status := false;
  elsif new.estado is distinct from old.estado or new.motivo is distinct from old.motivo then
    v_pelo_status := false;
  elsif new.status is distinct from old.status
        or new.justification_id is distinct from old.justification_id then
    v_pelo_status := true;
  else
    return new;
  end if;

  if v_pelo_status then
    new.estado := case new.status
      when 'confirmado'  then 'presente'
      when 'ausente'     then 'falta'
      when 'falta'       then 'falta'
      when 'justificado' then 'falta_justificada'
    end;
    if new.estado is null then
      raise exception using errcode = '23514',
        message = format('Estado de presença desconhecido: %s.', coalesce(new.status, '(vazio)'));
    end if;
    if new.estado = 'falta_justificada' then
      select j.tipo into v_tipo from public.justifications j where j.id = new.justification_id;
      -- O código antigo grava primeiro a falta justificada e só depois o motivo.
      new.motivo := case lower(btrim(v_tipo))
        when lower('Doença')        then 'doenca'
        when lower('Lesão')         then 'lesao'
        when lower('Escola/Exames') then 'escola'
        else 'outro'
      end;
    else
      new.motivo := null;
    end if;
  else
    new.status := case new.estado
      when 'falta'             then 'ausente'
      when 'falta_justificada' then 'justificado'
      else 'confirmado'
    end;
    new.justification_id := null;
    if new.motivo is not null then
      select j.id into new.justification_id
      from public.justifications j
      where lower(btrim(j.tipo)) = lower(case new.motivo
        when 'doenca' then 'Doença'
        when 'lesao'  then 'Lesão'
        when 'escola' then 'Escola/Exames'
        else 'Outro'
      end)
      order by j.criado_em, j.id
      limit 1;
    end if;
  end if;
  return new;
end;
$$;

create trigger attendances_sincronizar
  before insert or update on public.attendances
  for each row execute function public.attendances_sincronizar();

-- -----------------------------------------------------------------------------
-- 4. Passagem dos dados
-- -----------------------------------------------------------------------------

do $$
declare
  v_n integer;
begin
  select count(*) into v_n from public.attendances where athlete_id is null;
  if v_n > 0 then
    raise exception 'Há % presença(s) sem atleta: ver supabase/diagnostico/previsao_presencas_5_1.sql e resolver antes de aplicar.', v_n;
  end if;
  select count(*) into v_n from public.attendances
  where status not in ('confirmado', 'ausente', 'falta', 'justificado');
  if v_n > 0 then
    raise exception 'Há % presença(s) com um estado desconhecido: ver supabase/diagnostico/previsao_presencas_5_1.sql e resolver antes de aplicar.', v_n;
  end if;
end $$;

-- A conversão é a do trigger: sem estado, este vem do status.
update public.attendances
set estado = null,
    criado_em = coalesce(marcado_em, confirmado_em, atualizado_em) at time zone 'UTC',
    -- A última alteração está em confirmado_em (o atualizado_em nunca foi
    -- escrito); à marcação, as duas datas só diferem milissegundos.
    atualizado_em = case when confirmado_em > marcado_em + interval '1 second' then confirmado_em end;

update public.attendances set criado_em = now() where criado_em is null;

do $$
declare
  v_n integer;
begin
  select count(*) into v_n
  from (select 1 from public.attendances
        group by event_id, athlete_id
        having count(distinct (estado, coalesce(motivo, ''))) > 1) d;
  if v_n > 0 then
    raise exception 'Há % par(es) evento/atleta com presenças contraditórias: ver supabase/diagnostico/previsao_presencas_5_1.sql e resolver antes de aplicar.', v_n;
  end if;

  delete from public.attendances a
  using (select id, row_number() over (
           partition by event_id, athlete_id
           order by coalesce(confirmado_em, marcado_em) desc nulls last, id) as ordem
         from public.attendances) r
  where r.id = a.id and r.ordem > 1;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    raise notice '% presença(s) repetida(s), iguais a outra, foram juntas (originais em migracao_5_1.attendances).', v_n;
  end if;

  select count(*) into v_n from public.attendances
  where estado = 'falta_justificada' and justification_id is null;
  if v_n > 0 then
    raise notice '% falta(s) justificada(s) sem motivo escolhido ficaram com o motivo "outro".', v_n;
  end if;

  select count(*) into v_n
  from public.attendances a
  join public.justifications j on j.id = a.justification_id
  where a.motivo = 'outro' and lower(btrim(j.tipo)) <> 'outro';
  if v_n > 0 then
    raise notice '% falta(s) justificada(s) com um motivo que saiu da lista ficaram com "outro" (o original continua em justification_id).', v_n;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Restrições
-- -----------------------------------------------------------------------------

alter table public.attendances
  alter column atualizado_em type timestamptz using atualizado_em at time zone 'UTC',
  alter column estado    set not null,
  alter column criado_em set not null,
  alter column criado_em set default now(),
  add constraint attendances_estado_check
    check (estado in ('presente', 'falta', 'falta_justificada', 'atraso', 'saida_antecipada')),
  add constraint attendances_motivo_check
    check (motivo in ('doenca', 'escola', 'lesao', 'outro')),
  add constraint attendances_motivo_estado_check
    check ((estado = 'falta_justificada') = (motivo is not null)),
  drop constraint attendances_pkey,
  add constraint attendances_pkey primary key (event_id, athlete_id),
  add constraint attendances_id_key unique (id); -- o main ainda o lê; sai na 5.2

-- -----------------------------------------------------------------------------
-- 6. Autoria
-- -----------------------------------------------------------------------------
-- carimbar_autoria repõe criado_por em cada UPDATE. Só pode correr quando muda
-- a presença: se corresse também no UPDATE do "on delete set null", repunha a
-- referência a uma conta já apagada.

create trigger attendances_carimbar_insert
  before insert on public.attendances
  for each row execute function public.carimbar_autoria();

create trigger attendances_carimbar_update
  before update of event_id, athlete_id, estado, motivo, status, justification_id
  on public.attendances
  for each row execute function public.carimbar_autoria();

-- -----------------------------------------------------------------------------
-- 7. Só atletas inscritas na data do evento
-- -----------------------------------------------------------------------------
-- events.data é a data do evento em Europe/Lisbon (date, sem hora nem fuso), e
-- entrada_em/saida_em também são datas: comparam-se diretamente. Não converter
-- com o fuso da sessão (UTC no Supabase), que podia dar o dia ao lado.
--
-- Vale para todos os papéis. Uma presença já marcada pode ser corrigida mesmo
-- que a inscrição ou a data do evento tenham mudado depois; num upsert, o
-- BEFORE INSERT também corre para as linhas que já existem.
--
-- SECURITY INVOKER: se quem escreve não vê o evento, a função não diz nada e é
-- o RLS (ou a FK) que recusa.

create function public.attendances_validar_inscricao()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_team uuid;
  v_data date;
begin
  if tg_op = 'UPDATE' then
    if new.event_id is distinct from old.event_id or new.athlete_id is distinct from old.athlete_id then
      raise exception using errcode = '23514',
        message = 'Uma presença não muda de evento nem de atleta.';
    end if;
    return new;
  end if;

  select e.team_id, e.data into v_team, v_data from public.events e where e.id = new.event_id;
  if not found then
    return new;
  end if;
  if exists (select 1 from public.attendances a
             where a.event_id = new.event_id and a.athlete_id = new.athlete_id) then
    return new;
  end if;
  if not exists (select 1 from public.athlete_teams i
                 where i.team_id = v_team
                   and i.athlete_id = new.athlete_id
                   and i.entrada_em <= v_data
                   and (i.saida_em is null or i.saida_em >= v_data)) then
    raise exception using errcode = '23514',
      message = format('A atleta não está inscrita nesta equipa na data do evento (%s).', to_char(v_data, 'DD/MM/YYYY'));
  end if;
  return new;
end;
$$;

create trigger attendances_validar_inscricao
  before insert or update on public.attendances
  for each row execute function public.attendances_validar_inscricao();

-- -----------------------------------------------------------------------------
-- 8. Registo de alterações
-- -----------------------------------------------------------------------------
-- Sem FK para o evento, a atleta e a equipa: um treino marcado e desmarcado
-- tem linhas aqui, e uma FK impedia a série de o refazer ou a atleta de ser
-- apagada. O team_id serve o RLS mesmo depois de o evento sair.

create table public.attendance_log (
  id            bigint generated always as identity primary key,
  event_id      uuid not null,
  athlete_id    uuid not null,
  team_id       uuid not null,
  operacao      text not null check (operacao in ('marcar', 'alterar', 'apagar')),
  estado_antes  text,
  estado_depois text,
  motivo_antes  text,
  motivo_depois text,
  alterado_por  uuid references public.users (id) on delete set null,
  alterado_em   timestamptz not null default now()
);

create index attendance_log_presenca_idx on public.attendance_log (event_id, athlete_id, id);
create index attendance_log_athlete_id_idx on public.attendance_log (athlete_id);

-- SECURITY DEFINER: os clientes não têm escrita em attendance_log. O autor vem
-- de auth.uid() (o token do pedido), nunca de uma coluna enviada pelo cliente;
-- é nulo na manutenção (SQL Editor, seed, service_role).
create function public.attendances_registar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event   uuid := case when tg_op = 'DELETE' then old.event_id else new.event_id end;
  v_athlete uuid := case when tg_op = 'DELETE' then old.athlete_id else new.athlete_id end;
begin
  if tg_op = 'UPDATE' and new.estado is not distinct from old.estado
     and new.motivo is not distinct from old.motivo then
    return null;
  end if;
  insert into public.attendance_log
    (event_id, athlete_id, team_id, operacao, estado_antes, estado_depois, motivo_antes, motivo_depois, alterado_por)
  select v_event, v_athlete, e.team_id,
         case tg_op when 'INSERT' then 'marcar' when 'UPDATE' then 'alterar' else 'apagar' end,
         case when tg_op <> 'INSERT' then old.estado end,
         case when tg_op <> 'DELETE' then new.estado end,
         case when tg_op <> 'INSERT' then old.motivo end,
         case when tg_op <> 'DELETE' then new.motivo end,
         auth.uid()
  from public.events e
  where e.id = v_event;
  return null;
end;
$$;

create trigger attendances_registar
  after insert or update or delete on public.attendances
  for each row execute function public.attendances_registar();

-- -----------------------------------------------------------------------------
-- 9. RLS e privilégios
-- -----------------------------------------------------------------------------

alter table public.attendance_log enable row level security;

create policy attendance_log_select on public.attendance_log
  for select to authenticated
  using (public.can_manage_team(team_id));

revoke all on public.attendance_log from anon, authenticated;
grant select on public.attendance_log to authenticated;
grant select, insert, update, delete, truncate, references, trigger on public.attendance_log to service_role;

-- attendances: as políticas ficam iguais. Os clientes só escrevem as colunas da
-- presença; a autoria é dos triggers. (As antigas saem na 5.2; event_id e
-- athlete_id estão no UPDATE porque o upsert do PostgREST os inclui.)
revoke all on public.attendances from anon, authenticated;
grant select, delete on public.attendances to authenticated;
grant insert (event_id, athlete_id, estado, motivo, status, justification_id, marcado_em, confirmado_em)
  on public.attendances to authenticated;
grant update (event_id, athlete_id, estado, motivo, status, justification_id, marcado_em, confirmado_em)
  on public.attendances to authenticated;

-- Funções de trigger: ninguém as chama diretamente.
revoke all on function public.attendances_sincronizar() from public, anon, authenticated;
revoke all on function public.attendances_validar_inscricao() from public, anon, authenticated;
revoke all on function public.attendances_registar() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 10. Verificação: nenhuma presença perdida e nenhuma linha no registo
-- -----------------------------------------------------------------------------

do $$
declare
  v_antes  integer;
  v_depois integer;
begin
  select count(*) into v_antes
  from (select distinct event_id, athlete_id from migracao_5_1.attendances) c;
  select count(*) into v_depois from public.attendances;
  if v_antes <> v_depois then
    raise exception 'Passagem das presenças: esperava % e ficaram %.', v_antes, v_depois;
  end if;
  if exists (select 1 from public.attendance_log) then
    raise exception 'A passagem das presenças gerou linhas em attendance_log.';
  end if;
end $$;

commit;
