-- =============================================================================
-- Tarefa 4.1: séries de treinos, colunas novas de events, pausas da época
-- (feriados e férias) e gerar_eventos_serie
-- =============================================================================
-- * training_series: treinos recorrentes de uma equipa (dias da semana, hora,
--   local, período). Por defeito o período é o da época da equipa; nunca sai
--   dela, por isso uma série tem sempre fim.
-- * epoca_pausas: feriados e férias de uma época. Os feriados nacionais são
--   pré-preenchidos (épocas que já existem e cada época nova, por trigger); o
--   coordenador acrescenta o feriado municipal e as férias escolares e pode
--   apagar um feriado em que se treine. As séries com saltar_pausas = true
--   (por defeito) não geram treinos nesses dias.
-- * events ganha as colunas do modelo novo (hora_inicio, hora_fim, adversario,
--   casa_fora, estado, motivo_cancelamento, alterado, notas, series_id,
--   data_original e autoria) e políticas de escrita.
-- * gerar_eventos_serie(series_id): cria os treinos da série, na base de dados,
--   de hoje (data de Lisboa) ou do início da série, o que for mais tarde, até
--   ao fim da série. Corre sozinha (trigger) quando a série é criada ou
--   editada e quando uma pausa da época muda. Pode correr várias vezes.
--   - Ao voltar a gerar, só se refazem os eventos da série a partir de hoje
--     que estão agendados, não são exceções (alterado = false), não têm
--     presenças e já não batem certo com a série (dia, hora ou local). Os
--     passados, as exceções, os cancelados e os que têm presenças ficam como
--     estão. Gerar sem mudanças não mexe em nada (devolve 0).
--   - data_original guarda o dia da série de onde o treino veio (único por
--     série): um treino mudado para outro dia não é gerado outra vez no dia
--     original.
--   - Mudar a data, a hora ou o local de um treino da série marca-o como
--     exceção (alterado = true). O cliente não pode apagar um treino da série
--     (cancela-o, tarefa 4.3, ou edita a série).
-- * Apagar uma série apaga os seus eventos a partir de hoje sem presenças
--   (exceções e cancelados incluídos). Os passados e os que têm presenças
--   ficam como eventos soltos (series_id = null).
-- * Hora de verão: guardam-se date + time locais (Europe/Lisbon) e as datas
--   avançam por dias de calendário (aritmética de date, sem timestamps), por
--   isso 18:30 fica 18:30 dos dois lados da mudança da hora.
--
-- Compatível com o código do main: as colunas que o main lê (hora, oponente,
-- descricao, sets_*, resultado_confirmado) ficam, e um trigger mantém
-- hora = hora_inicio, oponente = adversario e descricao = notas. Saem quando a
-- interface mudar (4.2 e 4.4). Só sai events.serie_id (sem FK nem uso no
-- código); a migração pára se alguma linha a tiver preenchida.
--
-- Reversão: supabase/reversoes/20261223100000_series_treinos.down.sql
-- Testes: supabase/tests/rls_series_treinos.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Verificações antes de mexer em events
-- -----------------------------------------------------------------------------

do $$
declare
  v_n integer;
begin
  select count(*) into v_n from public.events where serie_id is not null;
  if v_n > 0 then
    raise exception 'events.serie_id está preenchida em % linha(s): a coluna é apagada por esta migração. Ver esses eventos antes de aplicar.', v_n;
  end if;
  select count(*) into v_n from public.events where tipo not in ('treino', 'jogo');
  if v_n > 0 then
    raise exception 'Há % evento(s) com tipo diferente de treino/jogo: corrigir antes de aplicar.', v_n;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 1. Funções auxiliares
-- -----------------------------------------------------------------------------

-- "Hoje" no fuso do clube (o current_date do servidor é UTC).
create function public.hoje_lisboa()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Europe/Lisbon')::date
$$;

-- Pode criar, editar e apagar séries e eventos da equipa: o coordenador (e o
-- super_admin) em qualquer equipa (A4); o treinador só nas suas equipas ativas
-- (A6: calendário só com a equipa ativa).
create function public.can_edit_calendar(p_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_coord()
      or (public.is_coach_of(p_team_id)
          and exists (select 1 from public.teams t
                      where t.id = p_team_id and t.estado = 'ativa'))
$$;

-- Feriados nacionais obrigatórios de um ano (Código do Trabalho, art. 234.º):
-- os fixos e os que dependem da Páscoa (Sexta-feira Santa, Páscoa, Corpo de
-- Deus). O Carnaval e o feriado municipal não entram (acrescenta-os o
-- coordenador). A Páscoa é calculada pelo algoritmo de Meeus/Jones/Butcher
-- (calendário gregoriano). A mesma regra está em src/treinos/recorrencia.js.
create function public.feriados_nacionais(p_ano integer)
returns table (data date, nome text)
language plpgsql
immutable
set search_path = ''
as $$
declare
  a integer := p_ano % 19;
  b integer := p_ano / 100;
  c integer := p_ano % 100;
  d integer := b / 4;
  e integer := b % 4;
  f integer := (b + 8) / 25;
  g integer := (b - f + 1) / 3;
  h integer := (19 * a + b - d - g + 15) % 30;
  i integer := c / 4;
  k integer := c % 4;
  l integer := (32 + 2 * e + 2 * i - h - k) % 7;
  m integer := (a + 11 * h + 22 * l) / 451;
  v_pascoa date := make_date(p_ano, (h + l - 7 * m + 114) / 31, ((h + l - 7 * m + 114) % 31) + 1);
begin
  return query
  select x.data, x.nome
  from (values
    (make_date(p_ano,  1,  1), 'Ano Novo'),
    (v_pascoa - 2,             'Sexta-feira Santa'),
    (v_pascoa,                 'Páscoa'),
    (make_date(p_ano,  4, 25), 'Dia da Liberdade'),
    (make_date(p_ano,  5,  1), 'Dia do Trabalhador'),
    (v_pascoa + 60,            'Corpo de Deus'),
    (make_date(p_ano,  6, 10), 'Dia de Portugal'),
    (make_date(p_ano,  8, 15), 'Assunção de Nossa Senhora'),
    (make_date(p_ano, 10,  5), 'Implantação da República'),
    (make_date(p_ano, 11,  1), 'Todos os Santos'),
    (make_date(p_ano, 12,  1), 'Restauração da Independência'),
    (make_date(p_ano, 12,  8), 'Imaculada Conceição'),
    (make_date(p_ano, 12, 25), 'Natal')
  ) as x(data, nome)
  order by x.data;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. epoca_pausas: feriados e férias de uma época
-- -----------------------------------------------------------------------------

create table public.epoca_pausas (
  id             uuid primary key default gen_random_uuid(),
  epoca_id       uuid not null references public.epocas (id) on delete cascade,
  nome           text not null,
  tipo           text not null,
  data_inicio    date not null,
  data_fim       date not null,
  criado_em      timestamptz not null default now(),
  criado_por     uuid references public.users (id) on delete set null,
  atualizado_em  timestamptz,
  atualizado_por uuid references public.users (id) on delete set null,
  constraint epoca_pausas_tipo_check  check (tipo in ('feriado', 'ferias')),
  constraint epoca_pausas_nome_check  check (btrim(nome) <> ''),
  constraint epoca_pausas_datas_check check (data_fim >= data_inicio),
  constraint epoca_pausas_unica       unique (epoca_id, nome, data_inicio)
);

create index epoca_pausas_epoca_datas on public.epoca_pausas (epoca_id, data_inicio, data_fim);

create function public.epoca_pausas_validar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ini date;
  v_fim date;
begin
  if tg_op = 'UPDATE' and new.epoca_id is distinct from old.epoca_id then
    raise exception using errcode = '23514', message = 'A época de uma pausa não muda: apagar e criar outra.';
  end if;
  new.nome := btrim(coalesce(new.nome, ''));
  new.data_fim := coalesce(new.data_fim, new.data_inicio);
  select e.data_inicio, e.data_fim into v_ini, v_fim from public.epocas e where e.id = new.epoca_id;
  if new.data_inicio < v_ini or new.data_fim > v_fim then
    raise exception using errcode = '23514',
      message = format('A pausa tem de ficar dentro da época (%s a %s).', v_ini, v_fim);
  end if;
  return new;
end;
$$;

create trigger epoca_pausas_validar
  before insert or update on public.epoca_pausas
  for each row execute function public.epoca_pausas_validar();

create trigger epoca_pausas_carimbar_autoria
  before insert or update on public.epoca_pausas
  for each row execute function public.carimbar_autoria();

alter table public.epoca_pausas enable row level security;
revoke all on public.epoca_pausas from anon, authenticated;
grant select, delete on public.epoca_pausas to authenticated;
grant insert (epoca_id, nome, tipo, data_inicio, data_fim) on public.epoca_pausas to authenticated;
grant update (nome, tipo, data_inicio, data_fim) on public.epoca_pausas to authenticated;

create policy epoca_pausas_select on public.epoca_pausas
  for select to authenticated using (true);
create policy epoca_pausas_insert on public.epoca_pausas
  for insert to authenticated with check (public.is_coord());
create policy epoca_pausas_update on public.epoca_pausas
  for update to authenticated using (public.is_coord()) with check (public.is_coord());
create policy epoca_pausas_delete on public.epoca_pausas
  for delete to authenticated using (public.is_coord());

-- -----------------------------------------------------------------------------
-- 3. training_series
-- -----------------------------------------------------------------------------

create table public.training_series (
  id             uuid primary key default gen_random_uuid(),
  team_id        uuid not null references public.teams (id) on delete cascade,
  dias_semana    smallint[] not null,
  hora_inicio    time not null,
  hora_fim       time,
  local          text not null,
  data_inicio    date not null,
  data_fim       date not null,
  saltar_pausas  boolean not null default true,
  criado_em      timestamptz not null default now(),
  criado_por     uuid references public.users (id) on delete set null,
  atualizado_em  timestamptz,
  atualizado_por uuid references public.users (id) on delete set null,
  -- 1 = segunda … 7 = domingo (isodow)
  constraint training_series_dias_check
    check (cardinality(dias_semana) >= 1 and dias_semana <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  constraint training_series_horas_check check (hora_fim is null or hora_fim > hora_inicio),
  constraint training_series_local_check check (btrim(local) <> ''),
  constraint training_series_datas_check check (data_fim >= data_inicio)
);

create index training_series_team on public.training_series (team_id);

-- Normaliza os dias (sem repetidos, por ordem), põe as datas da época por
-- defeito e recusa datas fora da época. Corre antes dos CHECK.
create function public.training_series_validar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ini date;
  v_fim date;
begin
  if tg_op = 'UPDATE' and new.team_id is distinct from old.team_id then
    raise exception using errcode = '23514', message = 'A equipa de uma série não muda.';
  end if;

  new.dias_semana := array(select distinct x from unnest(new.dias_semana) as u(x)
                           where x is not null order by x);
  new.local := btrim(coalesce(new.local, ''));

  select e.data_inicio, e.data_fim into v_ini, v_fim
  from public.teams t join public.epocas e on e.id = t.epoca_id
  where t.id = new.team_id;
  if not found then
    raise exception using errcode = '23503', message = 'Equipa não encontrada.';
  end if;

  new.data_inicio := coalesce(new.data_inicio, v_ini);
  new.data_fim := coalesce(new.data_fim, v_fim);
  if new.data_inicio < v_ini or new.data_fim > v_fim then
    raise exception using errcode = '23514',
      message = format('As datas da série têm de ficar dentro da época (%s a %s).', v_ini, v_fim);
  end if;
  return new;
end;
$$;

create trigger training_series_validar
  before insert or update on public.training_series
  for each row execute function public.training_series_validar();

create trigger training_series_carimbar_autoria
  before insert or update on public.training_series
  for each row execute function public.carimbar_autoria();

alter table public.training_series enable row level security;
revoke all on public.training_series from anon, authenticated;
grant select, delete on public.training_series to authenticated;
grant insert (id, team_id, dias_semana, hora_inicio, hora_fim, local, data_inicio, data_fim, saltar_pausas)
  on public.training_series to authenticated;
grant update (dias_semana, hora_inicio, hora_fim, local, data_inicio, data_fim, saltar_pausas)
  on public.training_series to authenticated;

create policy training_series_select on public.training_series
  for select to authenticated using (public.can_manage_team(team_id));
create policy training_series_insert on public.training_series
  for insert to authenticated with check (public.can_edit_calendar(team_id));
create policy training_series_update on public.training_series
  for update to authenticated
  using (public.can_edit_calendar(team_id)) with check (public.can_edit_calendar(team_id));
create policy training_series_delete on public.training_series
  for delete to authenticated using (public.can_edit_calendar(team_id));

-- -----------------------------------------------------------------------------
-- 4. events: colunas do modelo novo
-- -----------------------------------------------------------------------------

alter table public.events
  drop column serie_id,
  add column series_id           uuid references public.training_series (id) on delete set null,
  add column data_original       date,
  add column hora_inicio         time,
  add column hora_fim            time,
  add column adversario          text,
  add column casa_fora           text,
  add column estado              text not null default 'agendado',
  add column motivo_cancelamento text,
  add column alterado            boolean not null default false,
  add column notas               text,
  add column criado_por          uuid references public.users (id) on delete set null,
  add column atualizado_por      uuid references public.users (id) on delete set null;

update public.events
set hora_inicio = hora,
    adversario  = oponente,
    notas       = descricao;

alter table public.events
  alter column hora_inicio set not null,
  add constraint events_tipo_check      check (tipo in ('treino', 'jogo')),
  add constraint events_estado_check    check (estado in ('agendado', 'cancelado')),
  add constraint events_casa_fora_check check (casa_fora is null or casa_fora in ('casa', 'fora')),
  add constraint events_horas_check     check (hora_fim is null or hora_fim > hora_inicio),
  add constraint events_motivo_cancelamento_check
    check (estado = 'cancelado' or motivo_cancelamento is null),
  -- Um treino por dia da série (data_original): é o que impede gerar outra vez
  -- um treino que mudou de dia. Também serve o ON CONFLICT do gerador.
  add constraint events_serie_dia_unico unique (series_id, data_original);

create index events_series on public.events (series_id);

-- Mantém as colunas antigas (lidas pelo main) iguais às novas, marca as
-- exceções à série e protege o tipo dos treinos da série.
create function public.events_validar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.hora_inicio := coalesce(new.hora_inicio, new.hora);
    new.hora        := new.hora_inicio;
    new.adversario  := coalesce(new.adversario, new.oponente);
    new.oponente    := new.adversario;
    new.notas       := coalesce(new.notas, new.descricao);
    new.descricao   := new.notas;
  else
    if new.hora_inicio is distinct from old.hora_inicio then new.hora := new.hora_inicio;
    elsif new.hora is distinct from old.hora then new.hora_inicio := new.hora;
    end if;
    if new.adversario is distinct from old.adversario then new.oponente := new.adversario;
    elsif new.oponente is distinct from old.oponente then new.adversario := new.oponente;
    end if;
    if new.notas is distinct from old.notas then new.descricao := new.notas;
    elsif new.descricao is distinct from old.descricao then new.notas := new.descricao;
    end if;

    if new.team_id is distinct from old.team_id then
      raise exception using errcode = '23514', message = 'A equipa de um evento não muda.';
    end if;
    if old.series_id is not null and new.series_id is not null then
      if new.tipo is distinct from old.tipo then
        raise exception using errcode = '23514', message = 'Um treino de uma série não muda de tipo.';
      end if;
      if new.data is distinct from old.data
         or new.hora_inicio is distinct from old.hora_inicio
         or new.hora_fim is distinct from old.hora_fim
         or new.local is distinct from old.local then
        new.alterado := true;
      end if;
    end if;
  end if;
  if new.local is not null then
    new.local := btrim(new.local);
  end if;
  return new;
end;
$$;

create trigger events_validar
  before insert or update on public.events
  for each row execute function public.events_validar();

create trigger events_carimbar_autoria
  before insert or update on public.events
  for each row execute function public.carimbar_autoria();

-- O cliente não apaga treinos de uma série: voltavam a ser gerados na próxima
-- edição. Cancela-se o treino ou muda-se a série. O gerador e a limpeza da
-- série (SECURITY DEFINER, correm como o dono) apagam à mesma.
create function public.events_impedir_apagar_da_serie()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.series_id is not null and current_user in ('authenticated', 'anon') then
    raise exception using errcode = '23001',
      message = 'Este treino faz parte de uma série: cancela-o ou muda a série.';
  end if;
  return old;
end;
$$;

create trigger events_impedir_apagar_da_serie
  before delete on public.events
  for each row execute function public.events_impedir_apagar_da_serie();

-- Privilégios e políticas: lê quem gere a equipa (como antes); escreve quem
-- pode editar o calendário. series_id, data_original, alterado e a autoria
-- não vêm do cliente.
revoke all on public.events from anon, authenticated;
grant select, delete on public.events to authenticated;
grant insert (id, team_id, tipo, data, hora, hora_inicio, hora_fim, local, oponente, adversario,
              casa_fora, descricao, notas, estado, motivo_cancelamento,
              "sets_nós", sets_oponente, resultado_confirmado)
  on public.events to authenticated;
grant update (tipo, data, hora, hora_inicio, hora_fim, local, oponente, adversario,
              casa_fora, descricao, notas, estado, motivo_cancelamento,
              "sets_nós", sets_oponente, resultado_confirmado)
  on public.events to authenticated;

create policy events_insert on public.events
  for insert to authenticated with check (public.can_edit_calendar(team_id));
create policy events_update on public.events
  for update to authenticated
  using (public.can_edit_calendar(team_id)) with check (public.can_edit_calendar(team_id));
create policy events_delete on public.events
  for delete to authenticated using (public.can_edit_calendar(team_id));

-- -----------------------------------------------------------------------------
-- 5. gerar_eventos_serie
-- -----------------------------------------------------------------------------
-- SECURITY DEFINER porque escreve series_id e data_original, que o cliente
-- não pode escrever. Verifica ela própria a permissão (can_edit_calendar)
-- quando é chamada por um utilizador (auth.uid() preenchido); como postgres
-- ou service_role (seed, Edge Functions) não há utilizador e não verifica.
-- Devolve o número de treinos criados.

create function public.gerar_eventos_serie(p_series_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_s       public.training_series%rowtype;
  v_epoca   uuid;
  v_hoje    date := public.hoje_lisboa();
  v_inicio  date;
  v_dias    date[];
  v_criados integer;
begin
  select * into v_s from public.training_series where id = p_series_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Série de treinos não encontrada.';
  end if;
  if auth.uid() is not null and not public.can_edit_calendar(v_s.team_id) then
    raise exception using errcode = '42501', message = 'Sem permissão para gerar os treinos desta equipa.';
  end if;

  select t.epoca_id into v_epoca from public.teams t where t.id = v_s.team_id;

  -- Dias da série a partir de hoje. Aritmética de date (dia a dia), sem
  -- timestamps: a mudança da hora não mexe nem nas datas nem nas horas.
  v_inicio := greatest(v_hoje, v_s.data_inicio);
  select coalesce(array_agg(d.dia order by d.dia), '{}') into v_dias
  from (select v_inicio + g.i as dia
        from generate_series(0, v_s.data_fim - v_inicio) as g(i)) as d
  where extract(isodow from d.dia)::smallint = any (v_s.dias_semana)
    and (not v_s.saltar_pausas
         or not exists (select 1 from public.epoca_pausas p
                        where p.epoca_id = v_epoca
                          and d.dia between p.data_inicio and p.data_fim));

  -- Eventos que se podem refazer (a partir de hoje, agendados, sem exceção e
  -- sem presenças) e que já não batem certo com a série: saem, e o INSERT
  -- abaixo cria-os outra vez com os dados novos. Os que batem certo ficam
  -- (mesmo id).
  delete from public.events e
  where e.series_id = v_s.id
    and e.data >= v_hoje
    and e.estado = 'agendado'
    and not e.alterado
    and not exists (select 1 from public.attendances a where a.event_id = e.id)
    and not (e.data_original = any (v_dias)
             and e.data = e.data_original
             and e.hora_inicio = v_s.hora_inicio
             and e.hora_fim is not distinct from v_s.hora_fim
             and e.local = v_s.local);

  insert into public.events (team_id, tipo, series_id, data, data_original,
                             hora, hora_inicio, hora_fim, local)
  select v_s.team_id, 'treino', v_s.id, d.dia, d.dia,
         v_s.hora_inicio, v_s.hora_inicio, v_s.hora_fim, v_s.local
  from unnest(v_dias) as d(dia)
  order by d.dia
  on conflict (series_id, data_original) do nothing;

  get diagnostics v_criados = row_count;
  return v_criados;
end;
$$;

revoke all on function public.gerar_eventos_serie(uuid) from public, anon;
grant execute on function public.gerar_eventos_serie(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. Triggers que chamam o gerador
-- -----------------------------------------------------------------------------

-- Série criada ou editada: gera (ou refaz) os treinos.
create function public.training_series_gerar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform public.gerar_eventos_serie(new.id);
  return null;
end;
$$;

create trigger training_series_gerar
  after insert or update on public.training_series
  for each row execute function public.training_series_gerar();

-- Série apagada: saem os eventos a partir de hoje sem presenças (exceções e
-- cancelados incluídos); os outros ficam soltos (FK on delete set null).
create function public.training_series_limpar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.events e
  where e.series_id = old.id
    and e.data >= public.hoje_lisboa()
    and not exists (select 1 from public.attendances a where a.event_id = e.id);
  return old;
end;
$$;

create trigger training_series_limpar
  before delete on public.training_series
  for each row execute function public.training_series_limpar();

-- Pausa criada, alterada ou apagada: refaz as séries da época que saltam
-- pausas (equipas não arquivadas).
create function public.epoca_pausas_regenerar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_epoca uuid;
  v_id    uuid;
begin
  if tg_op = 'DELETE' then v_epoca := old.epoca_id; else v_epoca := new.epoca_id; end if;
  for v_id in
    select s.id
    from public.training_series s
    join public.teams t on t.id = s.team_id
    where t.epoca_id = v_epoca and s.saltar_pausas and t.estado <> 'arquivada'
  loop
    perform public.gerar_eventos_serie(v_id);
  end loop;
  return null;
end;
$$;

create trigger epoca_pausas_regenerar
  after insert or update or delete on public.epoca_pausas
  for each row execute function public.epoca_pausas_regenerar();

-- -----------------------------------------------------------------------------
-- 7. Feriados nacionais pré-preenchidos
-- -----------------------------------------------------------------------------

create function public.epocas_preencher_feriados()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.epoca_pausas (epoca_id, nome, tipo, data_inicio, data_fim)
  select new.id, f.nome, 'feriado', f.data, f.data
  from generate_series(extract(year from new.data_inicio)::integer,
                       extract(year from new.data_fim)::integer) as a(ano)
  cross join lateral public.feriados_nacionais(a.ano) as f
  where f.data between new.data_inicio and new.data_fim
  on conflict (epoca_id, nome, data_inicio) do nothing;
  return null;
end;
$$;

create trigger epocas_preencher_feriados
  after insert on public.epocas
  for each row execute function public.epocas_preencher_feriados();

-- Épocas que já existem
insert into public.epoca_pausas (epoca_id, nome, tipo, data_inicio, data_fim)
select ep.id, f.nome, 'feriado', f.data, f.data
from public.epocas ep
cross join lateral generate_series(extract(year from ep.data_inicio)::integer,
                                   extract(year from ep.data_fim)::integer) as a(ano)
cross join lateral public.feriados_nacionais(a.ano) as f
where f.data between ep.data_inicio and ep.data_fim
on conflict (epoca_id, nome, data_inicio) do nothing;

-- -----------------------------------------------------------------------------
-- 8. Privilégios das funções e do service_role
-- -----------------------------------------------------------------------------
-- As funções de public não têm EXECUTE para PUBLIC (privilégios por omissão),
-- mas revoga-se à mesma, explicitamente.

revoke all on function public.hoje_lisboa() from public, anon;
grant execute on function public.hoje_lisboa() to authenticated, service_role;

revoke all on function public.can_edit_calendar(uuid) from public, anon;
grant execute on function public.can_edit_calendar(uuid) to authenticated, service_role;

revoke all on function public.feriados_nacionais(integer) from public, anon;
grant execute on function public.feriados_nacionais(integer) to authenticated, service_role;

-- Funções de trigger: ninguém as chama diretamente.
revoke all on function public.epoca_pausas_validar()            from public, anon, authenticated;
revoke all on function public.training_series_validar()         from public, anon, authenticated;
revoke all on function public.events_validar()                  from public, anon, authenticated;
revoke all on function public.events_impedir_apagar_da_serie()  from public, anon, authenticated;
revoke all on function public.training_series_gerar()           from public, anon, authenticated;
revoke all on function public.training_series_limpar()          from public, anon, authenticated;
revoke all on function public.epoca_pausas_regenerar()          from public, anon, authenticated;
revoke all on function public.epocas_preencher_feriados()       from public, anon, authenticated;

grant select, insert, update, delete on public.training_series, public.epoca_pausas, public.events
  to service_role;

commit;
