-- =============================================================================
-- Tarefa 3.3: recusa de propostas de equipa
-- =============================================================================
-- Recusar uma proposta é arquivá-la com um motivo, que o treinador que a propôs
-- vê no dashboard. Não há estado novo: a equipa fica 'arquivada', como qualquer
-- outra (sai do dashboard, não aceita treinadores, o treinador deixa de ver os
-- contactos do EE). Desarquivar (arquivada -> aprovada) limpa a recusa.
--
-- * teams: recusada_em, recusada_por, motivo_recusa (até 300 caracteres).
-- * teams_validar (create or replace; o resto do corpo é igual ao da 2.2):
--   - num INSERT de cliente, as 3 colunas ficam a null;
--   - num UPDATE de cliente, ficam como estavam, exceto na passagem
--     pendente -> arquivada pelo coordenador: recusada_por = auth.uid(),
--     recusada_em = now(), motivo_recusa = o texto aparado (vazio -> null);
--   - ao sair de arquivada, as 3 colunas são limpas (seja quem for).
--
-- Compatível com o frontend anterior: nunca envia motivo_recusa; arquivar uma
-- pendente fica registado como recusa sem motivo. O motivo é obrigatório só na
-- interface (src/equipas/propostas.js).
-- Sem grants novos: teams tem privilégios ao nível da tabela (as colunas novas
-- ficam incluídas) e as políticas não mudam (o proponente já lê as suas
-- propostas por proposta_por).
--
-- Reversão: supabase/reversoes/20261209100000_recusa_propostas.down.sql
-- Testes: supabase/tests/rls_equipas.sql (testes 20 a 23)
-- =============================================================================

begin;

alter table public.teams
  add column recusada_em   timestamptz,
  add column recusada_por  uuid references public.users (id) on delete set null,
  add column motivo_recusa text,
  add constraint teams_motivo_recusa_check
    check (motivo_recusa is null or char_length(motivo_recusa) between 1 and 300);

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
      new.aprovada_por  := null;
      new.aprovada_em   := null;
      new.ativada_em    := null;
      new.recusada_por  := null;
      new.recusada_em   := null;
      new.motivo_recusa := null;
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
    new.proposta_por  := old.proposta_por;
    new.aprovada_por  := old.aprovada_por;
    new.aprovada_em   := old.aprovada_em;
    new.ativada_em    := old.ativada_em;
    new.recusada_por  := old.recusada_por;
    new.recusada_em   := old.recusada_em;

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

    -- Recusa: pendente -> arquivada pelo coordenador (o motivo vem do pedido).
    if old.estado = 'pendente' and new.estado = 'arquivada' then
      new.recusada_por  := auth.uid();
      new.recusada_em   := now();
      new.motivo_recusa := nullif(btrim(new.motivo_recusa), '');
    else
      new.motivo_recusa := old.motivo_recusa;
    end if;
  end if;

  -- Desarquivar limpa a recusa.
  if old.estado = 'arquivada' and new.estado <> 'arquivada' then
    new.recusada_por  := null;
    new.recusada_em   := null;
    new.motivo_recusa := null;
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

commit;
