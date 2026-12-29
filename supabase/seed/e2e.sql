-- =============================================================================
-- Seed de testes E2E (só para o LVC-dev; nunca em produção)
-- =============================================================================
-- Cria (desde a tarefa 2.2, as equipas pertencem a uma época):
--   * a equipa "E2E Teste" (época atual, ativa, com 2 treinadores), com 8
--     atletas fictícias, treinos e jogos à volta da data de hoje, e algumas
--     presenças nos eventos passados (incluindo um treino há 45 dias, fora do
--     período "Mês Atual" do relatório e dentro do "Trimestre");
--   * a equipa "E2E Outra Equipa" (época atual, ativa, sem treinadores: aparece
--     em teams_alertas), com 2 atletas, 1 treino passado com presenças e 1
--     treino futuro, para testar que um treinador não vê equipas que não são
--     suas e que o relatório filtra pela equipa; (desde a 4.1) tem também uma
--     série de treinos seg/qua (4 treinos gerados: um é uma exceção e,
--     desde a 4.3, outro está cancelado);
--   * (desde a 2.3) as atletas são pessoas com inscrições (athlete_teams):
--     "Atleta Teste Saída" saiu de E2E Teste há 10 dias (aparece nos treinos
--     anteriores e não nos futuros; o treinador vê o nome, mas não os contactos
--     do EE) e "Atleta Dupla" está inscrita nas duas equipas (A7). A "Atleta
--     Dupla" só tem presença no treino da Outra Equipa (não pode aparecer no
--     relatório de E2E Teste);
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
-- Desde a tarefa 3.2, o seed cria ele próprio o perfil e2e_treinador2
-- ("E2E Treinador Dois"): treinador ativo, sem password (não faz login) e sem
-- equipa. É a 3.ª conta elegível, para os testes de fumo tentarem juntar um
-- 3.º treinador a uma equipa.
-- As contas criadas no painel do Auth chegam como treinador inativo (ver o
-- handle_new_user); voltar a correr este seed depois de as criar.
-- (o login usa <username>@lvc.local, em minúsculas)
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- Limpeza (ordem inversa das FK; events e attendances não têm cascade)
-- -----------------------------------------------------------------------------

-- Séries de treinos (desde a 4.1): apagar a série tira os treinos futuros sem
-- presenças; os outros ficam soltos e saem com os eventos, abaixo.
delete from public.training_series
where team_id in ('e2e00000-0000-4000-8000-000000000001',
                  'e2e00000-0000-4000-8000-000000000002');

delete from public.attendances
where event_id in (select id from public.events
                   where team_id in ('e2e00000-0000-4000-8000-000000000001',
                                     'e2e00000-0000-4000-8000-000000000002'));

delete from public.events
where team_id in ('e2e00000-0000-4000-8000-000000000001',
                  'e2e00000-0000-4000-8000-000000000002');

-- As atletas já não saem com a equipa (são pessoas): apagam-se pelos UUID
-- fixos. As inscrições e os contactos saem por cascade.
delete from public.athletes
where id in ('e2e00000-0000-4000-8000-0000000000a1', 'e2e00000-0000-4000-8000-0000000000a2',
             'e2e00000-0000-4000-8000-0000000000a3', 'e2e00000-0000-4000-8000-0000000000a4',
             'e2e00000-0000-4000-8000-0000000000a5', 'e2e00000-0000-4000-8000-0000000000a6',
             'e2e00000-0000-4000-8000-0000000000a7', 'e2e00000-0000-4000-8000-0000000000a8',
             'e2e00000-0000-4000-8000-0000000000a9', 'e2e00000-0000-4000-8000-0000000000b1',
             'e2e00000-0000-4000-8000-0000000000b2', 'e2e00000-0000-4000-8000-0000000000c1');

-- Contas criadas pelos testes de fumo da gestão de utilizadores (desde a 2.5):
-- usernames e2e_tmp_<timestamp>. A Edge Function não apaga contas, por isso
-- ficam (desativadas) até o seed voltar a correr. O _ vai escapado para não
-- ser curinga do LIKE. A linha de public.users sai por cascade.
delete from auth.users
where email like 'e2e\_tmp\_%@lvc.local' escape '\';

-- Perfil e2e_treinador2 (3.2), pelo UUID fixo; public.users sai por cascade
delete from auth.users
where id = 'e2e00000-0000-4000-8000-000000000c02'
   or email = 'e2e_treinador2@lvc.local';

-- team_coaches e athlete_teams saem por cascade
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

insert into public.athletes (id, nome) values
  ('e2e00000-0000-4000-8000-0000000000a1', 'Atleta Teste Um'),
  ('e2e00000-0000-4000-8000-0000000000a2', 'Atleta Teste Dois'),
  ('e2e00000-0000-4000-8000-0000000000a3', 'Atleta Teste Três'),
  ('e2e00000-0000-4000-8000-0000000000a4', 'Atleta Teste Quatro'),
  ('e2e00000-0000-4000-8000-0000000000a5', 'Atleta Teste Cinco'),
  ('e2e00000-0000-4000-8000-0000000000a6', 'Atleta Teste Seis'),
  ('e2e00000-0000-4000-8000-0000000000a7', 'Atleta Teste Sete'),
  ('e2e00000-0000-4000-8000-0000000000a8', 'Atleta Teste Oito'),
  ('e2e00000-0000-4000-8000-0000000000a9', 'Atleta Teste Saída'),
  ('e2e00000-0000-4000-8000-0000000000b1', 'Atleta Outra Um'),
  ('e2e00000-0000-4000-8000-0000000000b2', 'Atleta Outra Dois'),
  ('e2e00000-0000-4000-8000-0000000000c1', 'Atleta Dupla');

-- Inscrições: entrada no início da época (ou há 60 dias, se a época começou há
-- menos tempo, para os eventos passados do seed caberem sempre na inscrição).
insert into public.athlete_teams (athlete_id, team_id, numero, posicoes, entrada_em, saida_em)
select v.athlete_id::uuid, v.team_id::uuid, v.numero, v.posicoes::text[],
       least((select data_inicio from public.epocas where atual), current_date - 60),
       current_date + v.saida
from (values
  ('e2e00000-0000-4000-8000-0000000000a1', 'e2e00000-0000-4000-8000-000000000001', 1,  '{distribuidora}',  null::int),
  ('e2e00000-0000-4000-8000-0000000000a2', 'e2e00000-0000-4000-8000-000000000001', 2,  '{oposta}',         null),
  ('e2e00000-0000-4000-8000-0000000000a3', 'e2e00000-0000-4000-8000-000000000001', 3,  '{central}',        null),
  ('e2e00000-0000-4000-8000-0000000000a4', 'e2e00000-0000-4000-8000-000000000001', 4,  '{central}',        null),
  ('e2e00000-0000-4000-8000-0000000000a5', 'e2e00000-0000-4000-8000-000000000001', 5,  '{zona_4}',         null),
  ('e2e00000-0000-4000-8000-0000000000a6', 'e2e00000-0000-4000-8000-000000000001', 6,  '{zona_4}',         null),
  ('e2e00000-0000-4000-8000-0000000000a7', 'e2e00000-0000-4000-8000-000000000001', 7,  '{libero}',         null),
  ('e2e00000-0000-4000-8000-0000000000a8', 'e2e00000-0000-4000-8000-000000000001', 8,  '{zona_4}',         null),
  ('e2e00000-0000-4000-8000-0000000000a9', 'e2e00000-0000-4000-8000-000000000001', 9,  '{oposta}',         -10),
  ('e2e00000-0000-4000-8000-0000000000c1', 'e2e00000-0000-4000-8000-000000000001', 10, '{central,zona_4}', null),
  ('e2e00000-0000-4000-8000-0000000000b1', 'e2e00000-0000-4000-8000-000000000002', 1,  '{distribuidora}',  null),
  ('e2e00000-0000-4000-8000-0000000000b2', 'e2e00000-0000-4000-8000-000000000002', 2,  '{central}',        null),
  ('e2e00000-0000-4000-8000-0000000000c1', 'e2e00000-0000-4000-8000-000000000002', 3,  '{central}',        null)
) as v(athlete_id, team_id, numero, posicoes, saida);

-- Contactos do EE (fictícios): uma atleta em vigor e a que saiu.
insert into public.athlete_contacts (athlete_id, ee_nome, ee_telefone, ee_email) values
  ('e2e00000-0000-4000-8000-0000000000a1', 'EE Teste Um',    '900000001', 'ee.um@example.invalid'),
  ('e2e00000-0000-4000-8000-0000000000a9', 'EE Teste Saída', '900000009', null);

-- -----------------------------------------------------------------------------
-- Eventos (tipo 'treino' ou 'jogo', como na app)
-- -----------------------------------------------------------------------------

insert into public.events (id, team_id, tipo, data, hora, local, oponente, descricao) values
  -- E2E Teste: 4 treinos passados, 1 jogo passado, 2 treinos e 1 jogo futuros
  ('e2e00000-0000-4000-8000-0000000000e8', 'e2e00000-0000-4000-8000-000000000001', 'treino', current_date - 45, '18:30', 'Pavilhão E2E', null, 'Treino E2E (fora do mês)'),
  ('e2e00000-0000-4000-8000-0000000000e1', 'e2e00000-0000-4000-8000-000000000001', 'treino', current_date - 14, '18:30', 'Pavilhão E2E', null, 'Treino E2E'),
  ('e2e00000-0000-4000-8000-0000000000e2', 'e2e00000-0000-4000-8000-000000000001', 'treino', current_date - 7,  '18:30', 'Pavilhão E2E', null, 'Treino E2E'),
  ('e2e00000-0000-4000-8000-0000000000e3', 'e2e00000-0000-4000-8000-000000000001', 'treino', current_date - 2,  '18:30', 'Pavilhão E2E', null, 'Treino E2E (sem presenças marcadas)'),
  ('e2e00000-0000-4000-8000-0000000000e4', 'e2e00000-0000-4000-8000-000000000001', 'jogo',   current_date - 5,  '11:00', 'Pavilhão Adversário E2E', 'Adversário E2E', 'Jogo E2E'),
  ('e2e00000-0000-4000-8000-0000000000e5', 'e2e00000-0000-4000-8000-000000000001', 'treino', current_date + 2,  '18:30', 'Pavilhão E2E', null, 'Treino E2E'),
  ('e2e00000-0000-4000-8000-0000000000e6', 'e2e00000-0000-4000-8000-000000000001', 'treino', current_date + 7,  '18:30', 'Pavilhão E2E', null, 'Treino E2E'),
  ('e2e00000-0000-4000-8000-0000000000e7', 'e2e00000-0000-4000-8000-000000000001', 'jogo',   current_date + 9,  '15:00', 'Pavilhão E2E', 'Adversário E2E', 'Jogo E2E em casa'),
  -- E2E Outra Equipa: 1 treino passado e 1 futuro
  ('e2e00000-0000-4000-8000-0000000000f0', 'e2e00000-0000-4000-8000-000000000002', 'treino', current_date - 4,  '17:00', 'Pavilhão E2E', null, 'Treino E2E outra equipa (passado)'),
  ('e2e00000-0000-4000-8000-0000000000f1', 'e2e00000-0000-4000-8000-000000000002', 'treino', current_date + 3,  '17:00', 'Pavilhão E2E', null, 'Treino E2E outra equipa');

-- -----------------------------------------------------------------------------
-- Série de treinos (desde a 4.1): seg/qua 19:15–20:45 na E2E Outra Equipa, de
-- dia do seed + 20 a + 33. São sempre 4 treinos (14 dias seguidos têm 2
-- segundas e 2 quartas), porque a série não salta pausas
-- (saltar_pausas = false): o número não depende dos feriados. O seed corre
-- como postgres, e o trigger gera os treinos sem verificar permissões. Nas
-- últimas 3 semanas da época atual a série não cabe e o seed falha: nessa
-- altura, a época atual tem de ser a seguinte.
-- O 1.º treino passa para as 20:00 (exceção: alterado = true) e o último está
-- cancelado, com motivo (4.3).
-- -----------------------------------------------------------------------------

insert into public.training_series
  (id, team_id, dias_semana, hora_inicio, hora_fim, local, data_inicio, data_fim, saltar_pausas)
values
  ('e2e00000-0000-4000-8000-0000000000d1', 'e2e00000-0000-4000-8000-000000000002',
   '{1,3}', '19:15', '20:45', 'Pavilhão Série E2E', current_date + 20, current_date + 33, false);

update public.events set hora_inicio = '20:00', hora_fim = '21:30'
where id = (select id from public.events
            where series_id = 'e2e00000-0000-4000-8000-0000000000d1'
            order by data limit 1);

update public.events set estado = 'cancelado', motivo_cancelamento = 'Pavilhão ocupado (E2E)'
where id = (select id from public.events
            where series_id = 'e2e00000-0000-4000-8000-0000000000d1'
            order by data desc limit 1);

-- -----------------------------------------------------------------------------
-- Presenças nos dois primeiros treinos (estado e motivo, desde a 5.1; status e
-- justification_id são preenchidos pelo trigger)
-- -----------------------------------------------------------------------------

-- Só as 8 atletas originais (nº 1 a 8), para o relatório continuar a dar 12/4.
insert into public.attendances (event_id, athlete_id, estado)
select e.event_id, at.athlete_id,
       case when (at.numero + e.n) % 4 = 0 then 'falta' else 'presente' end
from (values ('e2e00000-0000-4000-8000-0000000000e1'::uuid, 1),
             ('e2e00000-0000-4000-8000-0000000000e2'::uuid, 2)) as e(event_id, n)
cross join public.athlete_teams at
where at.team_id = 'e2e00000-0000-4000-8000-000000000001'
  and at.numero between 1 and 8;

-- Treino e8 (há 45 dias, fora do "Mês Atual"): nº 1 e 2 presentes, 3 com
-- atraso, 4 com saída antecipada (contam como presença, A3), 5 a 7 faltaram, 8
-- com falta justificada (doença). No "Trimestre", E2E Teste dá 16/7/1 (67%).
insert into public.attendances (event_id, athlete_id, estado, motivo)
select 'e2e00000-0000-4000-8000-0000000000e8', at.athlete_id,
       case when at.numero <= 2 then 'presente'
            when at.numero = 3 then 'atraso'
            when at.numero = 4 then 'saida_antecipada'
            when at.numero <= 7 then 'falta'
            else 'falta_justificada' end,
       case when at.numero = 8 then 'doenca' end
from public.athlete_teams at
where at.team_id = 'e2e00000-0000-4000-8000-000000000001'
  and at.numero between 1 and 8;

-- Treino f0 da Outra Equipa: Outra Um e Atleta Dupla presentes, Outra Dois
-- faltou (2/1/0, 67%).
insert into public.attendances (event_id, athlete_id, estado) values
  ('e2e00000-0000-4000-8000-0000000000f0', 'e2e00000-0000-4000-8000-0000000000b1', 'presente'),
  ('e2e00000-0000-4000-8000-0000000000f0', 'e2e00000-0000-4000-8000-0000000000b2', 'falta'),
  ('e2e00000-0000-4000-8000-0000000000f0', 'e2e00000-0000-4000-8000-0000000000c1', 'presente');

-- Registo de alterações (5.1): sai o das equipas do seed (incluindo as linhas
-- que este ficheiro acabou de gerar) e o das equipas temporárias dos testes, que
-- já não existem.
delete from public.attendance_log l
where l.team_id in ('e2e00000-0000-4000-8000-000000000001',
                    'e2e00000-0000-4000-8000-000000000002')
   or not exists (select 1 from public.teams t where t.id = l.team_id);

-- -----------------------------------------------------------------------------
-- Utilizadores de teste (só se já existirem)
-- -----------------------------------------------------------------------------

-- e2e_treinador2: criado aqui, sem password. O handle_new_user cria o perfil
-- (treinador ativo) a partir do raw_app_meta_data.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, aud, role)
values ('e2e00000-0000-4000-8000-000000000c02', 'e2e_treinador2@lvc.local',
        '{"role":"treinador","nome":"E2E Treinador Dois"}', '{}', 'authenticated', 'authenticated');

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
