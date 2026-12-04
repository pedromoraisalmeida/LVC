-- =============================================================================
-- Seed de testes E2E (só para o LVC-dev; nunca em produção)
-- =============================================================================
-- Cria:
--   * a equipa "E2E Teste", com 8 atletas fictícias, treinos e jogos à volta da
--     data de hoje, e algumas presenças nos eventos passados;
--   * a equipa "E2E Outra Equipa", com 2 atletas e 1 treino, para testar que um
--     treinador não vê equipas que não são suas.
--
-- Pode ser reaplicado: apaga primeiro tudo o que criou (pelos UUID fixos
-- abaixo) e volta a criar. As datas são relativas a current_date, por isso há
-- sempre eventos passados e futuros.
--
-- Utilizadores de teste (opcional): se já existirem no Auth contas com estes
-- usernames, o seed define os papéis (users.role, desde a tarefa 2.1), ativa-as
-- e associa-as às equipas. Se não existirem, essa parte não faz nada.
--   e2e_admin        -> super_admin
--   e2e_coordenador  -> coordenador (global); também coordena "E2E Teste"
--   e2e_treinador    -> treinador de "E2E Teste"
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

-- athletes e user_teams saem por cascade
delete from public.teams
where id in ('e2e00000-0000-4000-8000-000000000001',
             'e2e00000-0000-4000-8000-000000000002');

-- -----------------------------------------------------------------------------
-- Equipas
-- -----------------------------------------------------------------------------

insert into public.teams (id, name, escalao, descricao, ativo) values
  ('e2e00000-0000-4000-8000-000000000001', 'E2E Teste',        'Juvenis',
   'Equipa fictícia para testes automáticos. Não usar.', true),
  ('e2e00000-0000-4000-8000-000000000002', 'E2E Outra Equipa', 'Iniciados',
   'Equipa fictícia para testes de visibilidade. Não usar.', true);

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

insert into public.user_teams (user_id, team_id, role)
select u.id, 'e2e00000-0000-4000-8000-000000000001', v.role
from (values ('e2e_coordenador@lvc.local', 'coordenador'),
             ('e2e_treinador@lvc.local',   'treinador')) as v(email, role)
join public.users u on lower(u.email) = v.email;

commit;
