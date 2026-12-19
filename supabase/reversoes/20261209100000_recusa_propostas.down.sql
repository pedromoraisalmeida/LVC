-- =============================================================================
-- Reversão da tarefa 3.3 (20261209100000_recusa_propostas)
-- =============================================================================
-- Repõe teams_validar da 2.2 e apaga as colunas da recusa. Perde-se o motivo
-- e a autoria das recusas; as propostas recusadas continuam arquivadas.
-- Correr antes da reversão da 2.2.
-- =============================================================================

begin;

create or replace function public.teams_validar()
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

alter table public.teams
  drop constraint teams_motivo_recusa_check,
  drop column motivo_recusa,
  drop column recusada_por,
  drop column recusada_em;

commit;
