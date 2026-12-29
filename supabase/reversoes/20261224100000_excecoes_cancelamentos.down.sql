-- Reversão da migração 20261224100000_excecoes_cancelamentos (tarefa 4.3).
--
-- Repõe o CHECK e a função events_validar da 4.1 e tira a proteção das
-- presenças dos eventos cancelados. Os treinos cancelados ou alterados
-- continuam como estão, com o motivo, e nenhuma presença se perde. Correr
-- antes da reversão da 4.1.
--
-- Atenção: o código anterior à 4.3 conta as presenças dos treinos cancelados
-- no relatório de assiduidade e deixa editá-las.

begin;

drop trigger if exists attendances_impedir_evento_cancelado on public.attendances;
drop function if exists public.attendances_impedir_evento_cancelado();

alter table public.events
  drop constraint events_motivo_cancelamento_check,
  add constraint events_motivo_cancelamento_check
    check (estado = 'cancelado' or motivo_cancelamento is null);

create or replace function public.events_validar()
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

revoke all on function public.events_validar() from public, anon, authenticated;

commit;
