-- Reversão da migração 20261223100000_series_treinos (tarefa 4.1).
--
-- * Apaga training_series, epoca_pausas, as funções e os triggers da 4.1.
-- * Os eventos já gerados pelas séries FICAM, como eventos normais: têm hora,
--   local e tipo 'treino', que é o que o código do main lê. Perdem a ligação à
--   série (series_id, data_original) e as colunas novas (hora_fim, estado,
--   notas, ...). Se quiseres que desapareçam, apaga-os ANTES de correr isto:
--     delete from public.events e
--     where e.series_id is not null
--       and not exists (select 1 from public.attendances a where a.event_id = e.id);
--   (os que têm presenças não se apagam: a FK de attendances não tem cascade).
-- * Um treino cancelado (estado 'cancelado') volta a parecer agendado, porque
--   a coluna estado sai.
-- * Volta a criar events.serie_id (vazia) e repõe os privilégios de events
--   para authenticated como estavam (select, insert, update, delete,
--   references, trigger) e só a política de leitura.

begin;

-- Triggers e funções que chamam o gerador
drop trigger if exists epocas_preencher_feriados on public.epocas;
drop function if exists public.epocas_preencher_feriados();

drop trigger if exists epoca_pausas_regenerar on public.epoca_pausas;
drop function if exists public.epoca_pausas_regenerar();

drop trigger if exists training_series_limpar on public.training_series;
drop function if exists public.training_series_limpar();
drop trigger if exists training_series_gerar on public.training_series;
drop function if exists public.training_series_gerar();

drop function if exists public.gerar_eventos_serie(uuid);

-- events
drop policy if exists events_insert on public.events;
drop policy if exists events_update on public.events;
drop policy if exists events_delete on public.events;

drop trigger if exists events_impedir_apagar_da_serie on public.events;
drop function if exists public.events_impedir_apagar_da_serie();
drop trigger if exists events_carimbar_autoria on public.events;
drop trigger if exists events_validar on public.events;
drop function if exists public.events_validar();

alter table public.events
  drop constraint if exists events_tipo_check,
  drop constraint if exists events_estado_check,
  drop constraint if exists events_casa_fora_check,
  drop constraint if exists events_horas_check,
  drop constraint if exists events_motivo_cancelamento_check,
  drop constraint if exists events_serie_dia_unico,
  drop column if exists series_id,
  drop column if exists data_original,
  drop column if exists hora_inicio,
  drop column if exists hora_fim,
  drop column if exists adversario,
  drop column if exists casa_fora,
  drop column if exists estado,
  drop column if exists motivo_cancelamento,
  drop column if exists alterado,
  drop column if exists notas,
  drop column if exists criado_por,
  drop column if exists atualizado_por,
  add column serie_id uuid;

create index idx_events_serie_id on public.events (serie_id);

revoke all on public.events from authenticated;
grant select, insert, update, delete, references, trigger on public.events to authenticated;

-- training_series e epoca_pausas
drop table if exists public.training_series;
drop function if exists public.training_series_validar();
drop table if exists public.epoca_pausas;
drop function if exists public.epoca_pausas_validar();

-- Auxiliares
drop function if exists public.feriados_nacionais(integer);
drop function if exists public.can_edit_calendar(uuid);
drop function if exists public.hoje_lisboa();

commit;
