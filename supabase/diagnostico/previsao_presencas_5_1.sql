-- =============================================================================
-- Previsão da migração 20261229100000_presencas_registo (tarefa 5.1). SÓ LEITURA.
-- =============================================================================
-- Correr no SQL Editor (produção ou dev) ANTES de aplicar a migração. Uma linha
-- por verificação: as marcadas "IMPEDE" param a migração se n > 0 (os ids estão
-- no detalhe); as outras são só informação.
-- =============================================================================

with conv as (
  select a.*,
         j.tipo,
         case a.status when 'confirmado' then 'presente' when 'ausente' then 'falta'
                       when 'falta' then 'falta' when 'justificado' then 'falta_justificada' end as estado_novo,
         case when a.status = 'justificado' then
           case lower(btrim(j.tipo)) when lower('Doença') then 'doenca' when lower('Lesão') then 'lesao'
                                     when lower('Escola/Exames') then 'escola' else 'outro' end end as motivo_novo
  from public.attendances a
  left join public.justifications j on j.id = a.justification_id
),
pares as (
  select event_id, athlete_id, count(*) as linhas,
         count(distinct (estado_novo, coalesce(motivo_novo, ''))) as diferentes
  from conv
  where athlete_id is not null
  group by event_id, athlete_id
  having count(*) > 1
)
select 1 as ordem, 'IMPEDE' as tipo, 'presenças sem atleta' as verificacao,
       count(*) as n, string_agg(id::text, ', ') as detalhe
from conv where athlete_id is null
union all
select 2, 'IMPEDE', 'estado desconhecido', count(*), string_agg(format('%s (%s)', id, status), ', ')
from conv where estado_novo is null
union all
select 3, 'IMPEDE', 'mesmo evento e atleta com presenças contraditórias', count(*),
       string_agg(format('evento %s, atleta %s', event_id, athlete_id), '; ')
from pares where diferentes > 1
union all
select 4, 'info', 'linhas repetidas iguais (juntam-se)', coalesce(sum(linhas - 1), 0), null
from pares where diferentes = 1
union all
select 5, 'info', 'justificadas sem motivo (ficam "outro")', count(*), null
from conv where status = 'justificado' and justification_id is null
union all
select 6, 'info', 'justificadas com um motivo que sai da lista (ficam "outro")', count(*),
       string_agg(distinct tipo, ', ')
from conv where motivo_novo = 'outro' and lower(btrim(tipo)) <> 'outro'
union all
select 7, 'info', 'presenças de atletas não inscritas na data do evento (ficam e contam)', count(*), null
from conv c join public.events e on e.id = c.event_id
where c.athlete_id is not null
  and not exists (select 1 from public.athlete_teams i
                  where i.team_id = e.team_id and i.athlete_id = c.athlete_id
                    and i.entrada_em <= e.data and (i.saida_em is null or i.saida_em >= e.data))
union all
select 8, 'info', 'presenças em eventos cancelados (ficam guardadas)', count(*), null
from conv c join public.events e on e.id = c.event_id where e.estado = 'cancelado'
union all
select 9, 'info', 'total de presenças', count(*),
       (select string_agg(format('%s: %s', status, t), ', ' order by status)
        from (select status, count(*) as t from conv group by status) s)
from conv
order by ordem;
