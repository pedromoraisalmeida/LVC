-- =============================================================================
-- Previsão da migração 20261205100000_equipas_epoca (tarefa 2.2). SÓ LEITURA.
-- =============================================================================
-- Correr no SQL Editor (produção ou dev) ANTES de aplicar a migração, depois da
-- 2.1. Mostra uma linha por equipa e por ligação de user_teams, com o que lhe
-- vai acontecer. As linhas com "ABORTA" fazem a migração falhar: corrigir à mão
-- antes de a aplicar.
-- =============================================================================

with escalao as (
  select t.id,
         (select e.codigo from public.escaloes e
          where lower(btrim(t.escalao)) in (lower(e.nome), e.codigo,
                                            replace(lower(e.nome), ' ', '_'))) as codigo
  from public.teams t
),
treinadores as (
  select ut.team_id, count(*) as n
  from public.user_teams ut
  join public.users u on u.id = ut.user_id
  where ut.role = 'treinador' and u.ativo and u.role in ('treinador', 'coordenador')
  group by ut.team_id
),
repetidos as (
  select name from public.teams group by name having count(*) > 1
)
select 'equipa' as tipo,
       t.name as equipa,
       null::text as utilizador,
       format('escalão "%s" -> %s; estado -> %s; treinadores: %s',
              t.escalao, coalesce(m.codigo, '?'),
              case when coalesce(t.ativo, true) then 'ativa' else 'arquivada' end,
              coalesce(tr.n, 0)) as resultado,
       concat_ws('; ',
         case when m.codigo is null then 'ABORTA: escalão sem correspondência' end,
         case when coalesce(tr.n, 0) > 2 then 'ABORTA: mais de 2 treinadores' end,
         case when t.name in (select name from repetidos) then 'ABORTA: nome repetido' end,
         case when coalesce(t.ativo, true) and coalesce(tr.n, 0) < 2
              then 'aviso: ativa com menos de 2 treinadores (aparece em teams_alertas)' end
       ) as notas
from public.teams t
join escalao m on m.id = t.id
left join treinadores tr on tr.team_id = t.id

union all

select 'ligação',
       t.name,
       u.username,
       format('user_teams.role = %s (users.role = %s, ativo = %s)', ut.role, u.role, u.ativo),
       case
         when ut.role = 'treinador' and u.ativo and u.role in ('treinador', 'coordenador')
              and coalesce(t.ativo, true)
           then 'passa para team_coaches'
         else 'NÃO passa (fica em migracao_2_2.user_teams)'
       end
from public.user_teams ut
join public.users u on u.id = ut.user_id
join public.teams t on t.id = ut.team_id

union all

select 'época', null, null,
       coalesce((select format('época atual: %s', nome) from public.epocas where atual),
                'sem época atual'),
       case when not exists (select 1 from public.epocas where atual)
            then 'ABORTA: não há época atual' end

order by 1, 2, 3;
