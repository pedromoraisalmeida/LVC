-- =============================================================================
-- Motivos de justificação de faltas
-- =============================================================================
-- A tabela `justifications` estava vazia (nem a migração base nem o seed a
-- preenchiam, e a app não tem política de INSERT), por isso o dropdown
-- "Escolher motivo..." do ecrã de presenças aparecia sem opções.
--
-- Idempotente: só insere os motivos que ainda não existem. A comparação ignora
-- maiúsculas e espaços nas pontas, para não duplicar um motivo que já tenha
-- sido criado à mão com outra grafia. Pode correr-se várias vezes, e também em
-- produção (onde as migrações ainda não são aplicadas pela CLI).
-- =============================================================================

begin;

-- Impede que duas execuções em simultâneo insiram o mesmo motivo duas vezes
-- (a tabela não tem UNIQUE em `tipo`). Não bloqueia leituras.
lock table public.justifications in share row exclusive mode;

insert into public.justifications (tipo)
select m.tipo
from (values
  ('Doença'),
  ('Lesão'),
  ('Escola/Exames'),
  ('Compromisso familiar'),
  ('Transporte'),
  ('Outro')
) as m(tipo)
where not exists (
  select 1
  from public.justifications j
  where lower(btrim(j.tipo)) = lower(m.tipo)
);

commit;
