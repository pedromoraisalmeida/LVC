-- =============================================================================
-- Previsão da migração 20261206100000_atletas_inscricoes (tarefa 2.3). SÓ LEITURA.
-- =============================================================================
-- Correr no SQL Editor (produção ou dev) ANTES de aplicar a migração, depois da
-- 2.2. Mostra uma linha por atleta com a inscrição que vai ter (equipa, número,
-- posições, entrada e saída). Nenhuma situação impede a migração; as notas
-- assinalam o que convém rever:
--   * "SEM POSIÇÃO": o texto da posição não corresponde a nenhuma da lista fixa
--     (Distribuidora, Oposta, Central, Zona 4, Líbero) e a atleta fica sem
--     posição;
--   * "PARCIAL": só parte do texto foi convertida (o resto perde-se);
--   * "homónimo": o mesmo nome noutra linha; ficam como pessoas diferentes.
-- O texto original fica sempre em migracao_2_3.athletes.
-- =============================================================================

with lista (codigo, norm, ordem) as (
  values ('distribuidora', 'distribuidora', 1),
         ('oposta',        'oposta',        2),
         ('central',       'central',       3),
         ('zona_4',        'zona4',         4),
         ('libero',        'libero',        5)
),
partes as (
  select a.id, btrim(p.parte) as parte,
         replace(replace(lower(translate(btrim(p.parte),
           'ÁÀÂÃáàâãÉÈÊéèêÍÌíìÓÒÔÕóòôõÚÙúùÇç', 'AAAAaaaaEEEeeeIIiiOOOOooooUUuuCc')), ' ', ''), '_', '') as norm
  from public.athletes a
  cross join lateral regexp_split_to_table(coalesce(a.posicao, ''), '[/,;]') as p(parte)
  where btrim(p.parte) <> ''
),
conv as (
  select a.id,
         coalesce((select array_agg(l.codigo order by l.ordem) from lista l
                   where l.norm in (select pt.norm from partes pt where pt.id = a.id)), '{}') as posicoes,
         (select string_agg(pt.parte, ', ') from partes pt
          where pt.id = a.id and pt.norm not in (select norm from lista)) as nao_convertido
  from public.athletes a
),
homonimos as (
  select lower(btrim(nome)) as nome from public.athletes group by 1 having count(*) > 1
)
select a.nome as atleta,
       t.nome as equipa,
       ep.nome as epoca,
       a.posicao as posicao_atual,
       format('nº %s; posições %s; entrada %s%s',
              coalesce(a.numero::text, '-'),
              case when cardinality(c.posicoes) = 0 then '(nenhuma)' else array_to_string(c.posicoes, ', ') end,
              ep.data_inicio,
              case when coalesce(a.ativo, true) then ''
                   else format('; saída %s', greatest(ep.data_inicio,
                          coalesce((a.atualizado_em at time zone 'UTC')::date, current_date))) end) as resultado,
       concat_ws('; ',
         case when c.nao_convertido is not null and cardinality(c.posicoes) = 0
              then format('SEM POSIÇÃO: "%s" não está na lista', c.nao_convertido) end,
         case when c.nao_convertido is not null and cardinality(c.posicoes) > 0
              then format('PARCIAL: "%s" perde-se', c.nao_convertido) end,
         case when lower(btrim(a.nome)) in (select nome from homonimos)
              then 'homónimo: fica como pessoa diferente' end,
         case when t.estado = 'arquivada' then 'equipa arquivada' end
       ) as notas
from public.athletes a
join conv c on c.id = a.id
join public.teams t on t.id = a.team_id
join public.epocas ep on ep.id = t.epoca_id
order by (c.nao_convertido is null), t.nome, a.numero;
