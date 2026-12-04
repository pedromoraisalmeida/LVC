-- =============================================================================
-- Previsão da conversão de papéis da tarefa 2.1 (só leitura)
-- =============================================================================
-- Correr ANTES de aplicar 20261204100000_papeis_epocas_escaloes.sql, por
-- exemplo no SQL Editor de produção. Não altera nada: mostra, por utilizador, o
-- papel que vai ficar a ter, se fica ativo e que ligações a equipas saem.
-- A regra é a mesma da migração (secção 3).
-- =============================================================================

select
  u.email,
  split_part(lower(u.email), '@', 1)                       as username_novo,
  u.role                                                   as role_atual,
  coalesce(string_agg(t.name || ' (' || ut.role || ')', ', ' order by t.name), '-')
                                                           as equipas_atuais,
  case
    when u.role = 'super_admin' then 'super_admin'
    when u.role = 'coordenador'
      or bool_or(ut.role in ('coordenador', 'super_admin')) then 'coordenador'
    else 'treinador'
  end                                                      as role_novo,
  (u.role in ('super_admin', 'coordenador', 'treinador')
   or coalesce(bool_or(ut.role in ('coordenador', 'treinador', 'super_admin')), false))
                                                           as ativo_novo,
  coalesce(string_agg(t.name || ' (' || ut.role || ')', ', ' order by t.name)
             filter (where ut.role not in ('treinador', 'coordenador', 'super_admin')), '-')
                                                           as ligacoes_que_saem,
  count(*) over (partition by split_part(lower(u.email), '@', 1)) > 1
                                                           as username_repetido,
  not exists (select 1 from auth.users a where a.id = u.id) as sem_conta_no_auth
from public.users u
left join public.user_teams ut on ut.user_id = u.id
left join public.teams t on t.id = ut.team_id
group by u.id, u.email, u.role
order by role_novo, ativo_novo desc, u.email;
