-- =============================================================================
-- Tarefa 4.3: exceções e cancelamentos de treinos
-- =============================================================================
-- As colunas (estado, motivo_cancelamento, alterado) e as permissões são da
-- 4.1. Aqui acrescentam-se as regras que faltavam:
-- * Um evento cancelado tem sempre motivo (CHECK). Anular o cancelamento
--   limpa o motivo.
-- * Anular o cancelamento de um treino que já não bate certo com a série (hora,
--   local, dia ou pausa mudados entretanto) marca-o como exceção
--   (alterado = true), para a próxima edição da série não o apagar nem mudar.
-- * A data de um treino de uma série tem de ficar dentro da época da equipa.
-- * As presenças de um evento cancelado ficam guardadas mas só se consultam: o
--   cliente não as cria, altera nem apaga. Voltam a poder mudar quando o
--   cancelamento é anulado.
--
-- Precisa da 20261223100000_series_treinos. Compatível com o código do main,
-- que não cancela eventos: aplicar ANTES do merge.
--
-- Reversão: supabase/reversoes/20261224100000_excecoes_cancelamentos.down.sql
-- Testes: supabase/tests/rls_excecoes_cancelamentos.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Motivo obrigatório
-- -----------------------------------------------------------------------------

do $$
declare
  v_n integer;
begin
  select count(*) into v_n from public.events
  where estado = 'cancelado' and btrim(coalesce(motivo_cancelamento, '')) = '';
  if v_n > 0 then
    raise exception 'Há % evento(s) cancelado(s) sem motivo: preencher motivo_cancelamento antes de aplicar.', v_n;
  end if;
end $$;

alter table public.events
  drop constraint events_motivo_cancelamento_check,
  add constraint events_motivo_cancelamento_check
    check ((estado = 'cancelado') = (motivo_cancelamento is not null
                                     and btrim(motivo_cancelamento) <> ''));

-- -----------------------------------------------------------------------------
-- 2. events_validar: a da 4.1, mais a época, a anulação e o motivo
-- -----------------------------------------------------------------------------

create or replace function public.events_validar()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_ini date;
  v_fim date;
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

      -- (4.3) A nova data fica dentro da época da equipa.
      if new.data is distinct from old.data then
        select e.data_inicio, e.data_fim into v_ini, v_fim
        from public.teams t join public.epocas e on e.id = t.epoca_id
        where t.id = new.team_id;
        if new.data < v_ini or new.data > v_fim then
          raise exception using errcode = '23514',
            message = format('A data do treino tem de ficar dentro da época (%s a %s).', v_ini, v_fim);
        end if;
      end if;
    end if;

    -- (4.3) Anular um cancelamento.
    if old.estado = 'cancelado' and new.estado = 'agendado' then
      new.motivo_cancelamento := null;
      -- A série pode ter mudado entretanto (o gerador não mexe nos cancelados).
      -- Se o treino já não bate certo com ela, fica como exceção: senão, a
      -- próxima edição da série apagava-o ou mudava-o. Os passados não
      -- precisam, porque o gerador nunca lhes mexe.
      if new.series_id is not null and not new.alterado
         and new.data >= public.hoje_lisboa()
         and not exists (
           select 1
           from public.training_series s
           join public.teams t on t.id = s.team_id
           where s.id = new.series_id
             and new.data = new.data_original
             and new.data between s.data_inicio and s.data_fim
             and extract(isodow from new.data)::smallint = any (s.dias_semana)
             and new.hora_inicio = s.hora_inicio
             and new.hora_fim is not distinct from s.hora_fim
             and new.local = s.local
             and (not s.saltar_pausas
                  or not exists (select 1 from public.epoca_pausas p
                                 where p.epoca_id = t.epoca_id
                                   and new.data between p.data_inicio and p.data_fim))) then
        new.alterado := true;
      end if;
    end if;
  end if;
  if new.local is not null then
    new.local := btrim(new.local);
  end if;
  new.motivo_cancelamento := nullif(btrim(new.motivo_cancelamento), '');
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Presenças de um evento cancelado: só consulta
-- -----------------------------------------------------------------------------
-- Só para pedidos de clientes; o seed e a manutenção (postgres, service_role)
-- não ficam presos. O RLS de attendances já exige acesso ao evento, por isso
-- quem chega aqui consegue lê-lo.

create function public.attendances_impedir_evento_cancelado()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_eventos uuid[];
begin
  if current_user not in ('authenticated', 'anon') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  v_eventos := case tg_op
    when 'INSERT' then array[new.event_id]
    when 'DELETE' then array[old.event_id]
    else array[old.event_id, new.event_id]
  end;
  if exists (select 1 from public.events e
             where e.id = any (v_eventos) and e.estado = 'cancelado') then
    raise exception using errcode = '23514',
      message = 'Este treino está cancelado: as presenças só se consultam.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger attendances_impedir_evento_cancelado
  before insert or update or delete on public.attendances
  for each row execute function public.attendances_impedir_evento_cancelado();

-- Funções de trigger: ninguém as chama diretamente.
revoke all on function public.events_validar() from public, anon, authenticated;
revoke all on function public.attendances_impedir_evento_cancelado() from public, anon, authenticated;

commit;
