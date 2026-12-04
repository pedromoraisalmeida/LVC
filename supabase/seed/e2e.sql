-- =============================================================================
-- Seed de testes E2E (só para o LVC-dev; nunca em produção)
-- =============================================================================
-- Cria (desde a tarefa 2.2, as equipas pertencem a uma época):
--   * a equipa "E2E Teste" (época atual, ativa, com 2 treinadores), com 8
--     atletas fictícias, treinos e jogos à volta da data de hoje, e algumas
--     presenças nos eventos passados;
--   * a equipa "E2E Outra Equipa" (época atual, ativa, sem treinadores: aparece
--     em teams_alertas), com 2 atletas e 1 treino, para testar que um treinador
--     não vê equipas que não são suas;
--   * a equipa "E2E Época Anterior" (época 2025/26, criada se não existir),
--     treinada pelo e2e_treinador, para testar que o dashboard só mostra a
--     época atual.
-- Precisa de uma época atual em epocas (a migração da 2.1 cria a 2026/27).
--
-- Pode ser reaplicado: apaga primeiro tudo o que criou (pelos UUID fixos
-- abaixo) e volta a criar. As datas são relativas a current_date, por isso há
-- sempre eventos passados e futuros.
--
-- Utilizadores de teste (opcional): se já existirem no Auth contas com estes
-- usernames, o seed define os papéis (users.role, desde a tarefa 2.1), ativa-as
-- e associa-as às equipas. Se não existirem, essa parte não faz nada.
--   e2e_admin        -> super_admin
--   e2e_coordenador  -> coordenador (global); também treina "E2E Teste"
--   e2e_treinador    -> treinador de "E2E Teste" e de "E2E Época Anterior"
--   e2e_jogador      -> conta antiga: fica inativa e sem equipa (o papel
--                       jogador desapareceu na tarefa 2.1)
-- As contas criadas no painel do Auth chegam como treinador inativo (ver o
-- handle_new_user); voltar a correr este seed depois de as criar.
-- (o login usa <username>@LVC.local; o Auth guarda o email em minúsculas)
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- Limpeza (ordem inversa das FK; events e attendances não têm cascade)
-- -----------------------------------------------------------------------------

delete from public.attendances
where event_id in (select id from public.events
                   where team_id in ('e2e00000-0000-4000-8000-000000000001',
                                     'e2e00000-0000-4000-8000-000000000002'));

delete from public.events
where team_id in ('e2e00000-0000-4000-8000-000000000001',
                  'e2e00000-0000-4000-8000-000000000002');

-- athletes e team_coaches saem por cascade
delete from public.teams
where id in ('e2e00000-0000-4000-8000-000000000001',
             'e2e00000-0000-4000-8000-000000000002',
             'e2e00000-0000-4000-8000-000000000003');

-- -----------------------------------------------------------------------------
-- Épocas: a atual tem de existir; a anterior (2025/26) cria-se se faltar
-- -----------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from public.epocas where atual) then
    raise exception 'Não há época atual em epocas: aplicar as migrações antes do seed.';
  end if;
end $$;

insert into public.epocas (nome, data_inicio, data_fim)
values ('2025/26', '2025-09-01', '2026-08-31')
on conflict (nome) do nothing;

-- -----------------------------------------------------------------------------
-- Equipas
-- -----------------------------------------------------------------------------

-- "E2E Teste" entra aprovada e passa a ativa pelo trigger quando recebe os 2
-- treinadores (mais abaixo). As outras entram já ativas (o seed corre como
-- postgres, sem as regras de cliente).
insert into public.teams (id, epoca_id, nome, escalao, descricao, estado) values
  ('e2e00000-0000-4000-8000-000000000001', (select id from public.epocas where atual),
   'E2E Teste', 'juvenis',
   'Equipa fictícia para testes automáticos. Não usar.', 'aprovada'),
  ('e2e00000-0000-4000-8000-000000000002', (select id from public.epocas where atual),
   'E2E Outra Equipa', 'iniciados',
   'Equipa fictícia para testes de visibilidade. Não usar.', 'ativa'),
  ('e2e00000-0000-4000-8000-000000000003', (select id from public.epocas where nome = '2025/26'),
   'E2E Época Anterior', 'juvenis',
   'Equipa fictícia de uma época anterior. Não usar.', 'ativa');

-- -----------------------------------------------------------------------------
-- Atletas (nomes fictícios)
-- -----------------------------------------------------------------------------

insert into public.athletes (id, team_id, nome, numero, posicao) values
  ('e2e00000-0000-4000-8000-0000000000a1', 'e2e00000-0000-4000-8000-000000000001', 'Atleta Teste Um',    1, 'Distribuidora'),
  ('e2e00000-0000-4000-8000-0000000000a2', 'e2e00000-0000-4000-8000-000000000001', 'Atleta Teste Dois',  2, 'Oposta'),
  ('e2e00000-0000-4000-8000-0000000000a3', 'e2e00000-0000-4000-8000-000000000001', 'Atleta Teste Três',  3, 'Central'),
  ('e2e00000-0000-4000-8000-0000000000a4', 'e2e00000-0000-4000-8000-000000000001', 'Atleta Teste Quatro',4, 'Central'),
  ('e2e00000-0000-4000-8000-0000000000a5', 'e2e00000-0000-4000-8000-000000000001', 'Atleta Teste Cinco', 5, 'Zona 4'),
  ('e2e00000-0000-4000-8000-0000000000a6', 'e2e00000-0000-4000-8000-000000000001', 'Atleta Teste Seis',  6, 'Zona 4'),
  ('e2e00000-0000-4000-8000-0000000000a7', 'e2e00000-0000-4000-8000-000000000001', 'Atleta Teste Sete',  7, 'Libero'),
  ('e2e00000-0000-4000-8000-0000000000a8', 'e2e00000-0000-4000-8000-000000000001', 'Atleta Teste Oito',  8, 'Zona 4'),
  ('e2e00000-0000-4000-8000-0000000000b1', 'e2e00000-0000-4000-8000-000000000002', 'Atleta Outra Um',    1, 'Distribuidora'),
  ('e2e00000-0000-4000-8000-0000000000b2', 'e2e00000-0000-4000-8000-000000000002', 'Atleta Outra Dois',  2, 'Central');

-- -----------------------------------------------------------------------------
-- Eventos (tipo 'treino' ou 'jogo', como na app)
-- -----------------------------------------------------------------------------

insert into public.events (id, team_id, tipo, data, hora, local, oponente, descricao) values
  -- E2E Teste: 3 treinos passados, 1 jogo passado, 2 treinos e 1 jogo futuros
  ('e2e00000-0000-4000-8000-0000000000e1', 'e2e00000-0000-4000-8000-000000000001', 'treino', current_date - 14, '18:30', 'Pavilhão E2E', null, 'Treino E2E'),
  ('e2e00000-0000-4000-8000-0000000000e2', 'e2e00000-0000-4000-8000-000000000001', 'treino', current_date - 7,  '18:30', 'Pavilhão E2E', null, 'Treino E2E'),
  ('e2e00000-0000-4000-8000-0000000000e3', 'e2e00000-0000-4000-8000-000000000001', 'treino', current_date - 2,  '18:30', 'Pavilhão E2E', null, 'Treino E2E (sem presenças marcadas)'),
  ('e2e00000-0000-4000-8000-0000000000e4', 'e2e00000-0000-4000-8000-000000000001', 'jogo',   current_date - 5,  '11:00', 'Pavilhão Adversário E2E', 'Adversário E2E', 'Jogo E2E'),
  ('e2e00000-0000-4000-8000-0000000000e5', 'e2e00000-0000-4000-8000-000000000001', 'treino', current_date + 2,  '18:30', 'Pavilhão E2E', null, 'Treino E2E'),
  ('e2e00000-0000-4000-8000-0000000000e6', 'e2e00000-0000-4000-8000-000000000001', 'treino', current_date + 7,  '18:30', 'Pavilhão E2E', null, 'Treino E2E'),
  ('e2e00000-0000-4000-8000-0000000000e7', 'e2e00000-0000-4000-8000-000000000001', 'jogo',   current_date + 9,  '15:00', 'Pavilhão E2E', 'Adversário E2E', 'Jogo E2E em casa'),
  -- E2E Outra Equipa: 1 treino futuro
  ('e2e00000-0000-4000-8000-0000000000f1', 'e2e00000-0000-4000-8000-000000000002', 'treino', current_date + 3,  '17:00', 'Pavilhão E2E', null, 'Treino E2E outra equipa');

-- -----------------------------------------------------------------------------
-- Presenças nos dois primeiros treinos (estados usados pela app hoje:
-- confirmado / ausente)
-- -----------------------------------------------------------------------------

insert into public.attendances (event_id, athlete_id, status)
select e.event_id, a.id,
       case when (a.numero + e.n) % 4 = 0 then 'ausente' else 'confirmado' end
from (values ('e2e00000-0000-4000-8000-0000000000e1'::uuid, 1),
             ('e2e00000-0000-4000-8000-0000000000e2'::uuid, 2)) as e(event_id, n)
cross join public.athletes a
where a.team_id = 'e2e00000-0000-4000-8000-000000000001';

-- -----------------------------------------------------------------------------
-- Utilizadores de teste (só se já existirem)
-- -----------------------------------------------------------------------------

update public.users u
set role  = v.role,
    ativo = v.ativo
from (values ('e2e_admin@lvc.local',       'super_admin', true),
             ('e2e_coordenador@lvc.local', 'coordenador', true),
             ('e2e_treinador@lvc.local',   'treinador',   true),
             ('e2e_jogador@lvc.local',     'treinador',   false)) as v(email, role, ativo)
where lower(u.email) = v.email;

insert into public.team_coaches (team_id, user_id)
select v.team_id::uuid, u.id
from (values ('e2e00000-0000-4000-8000-000000000001', 'e2e_treinador@lvc.local'),
             ('e2e00000-0000-4000-8000-000000000001', 'e2e_coordenador@lvc.local'),
             ('e2e00000-0000-4000-8000-000000000003', 'e2e_treinador@lvc.local')) as v(team_id, email)
join public.users u on lower(u.email) = v.email;

commit;
