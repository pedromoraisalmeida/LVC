-- Reversão da migração 20261229100000_presencas_registo (tarefa 5.1).
--
-- Volta à estrutura anterior de attendances. Nenhuma presença se perde: status
-- e justification_id estiveram sempre atualizados, também nas marcações feitas
-- depois da migração. O que muda:
--   * atraso e saida_antecipada voltam a ser só 'confirmado';
--   * as repetidas que a migração juntou não voltam a separar-se;
--   * o autor das marcações deixa de existir na tabela.
-- A tabela tal como estava (attendances_5_1) e o registo de alterações
-- (attendance_log) ficam no esquema das cópias, que passa a chamar-se
-- migracao_5_1_revertida_<data e hora>, para a migração poder ser reaplicada.
--
-- Correr depois de repor o código anterior à 5.1 (o novo lê estado e motivo) e
-- antes da reversão da 4.3.

begin;

lock table public.attendances in access exclusive mode;

create table migracao_5_1.attendances_5_1 as select * from public.attendances;
create table migracao_5_1.attendance_log  as select * from public.attendance_log;

drop trigger attendances_registar          on public.attendances;
drop trigger attendances_validar_inscricao on public.attendances;
drop trigger attendances_carimbar_update   on public.attendances;
drop trigger attendances_carimbar_insert   on public.attendances;
drop trigger attendances_sincronizar       on public.attendances;
drop function public.attendances_registar();
drop function public.attendances_validar_inscricao();
drop function public.attendances_sincronizar();
drop table public.attendance_log;

-- O código anterior lê e escreve marcado_em e confirmado_em; o da 5.1 não.
update public.attendances
set marcado_em    = criado_em at time zone 'UTC',
    confirmado_em = coalesce(atualizado_em, criado_em) at time zone 'UTC';

alter table public.attendances
  drop constraint attendances_pkey,
  drop constraint attendances_id_key,
  add constraint attendances_pkey primary key (id),
  alter column athlete_id drop not null,
  drop constraint attendances_user_id_fkey,
  add constraint attendances_user_id_fkey foreign key (user_id) references public.users (id),
  drop column estado,
  drop column motivo,
  drop column criado_em,
  drop column criado_por,
  drop column atualizado_por,
  alter column atualizado_em type timestamp using atualizado_em at time zone 'UTC';

alter table public.attendances alter column atualizado_em set default now();

revoke all on public.attendances from anon, authenticated;
grant select, insert, update, delete, references, trigger on public.attendances to authenticated;

do $$
begin
  execute format('alter schema migracao_5_1 rename to %I',
                 'migracao_5_1_revertida_' || to_char(now(), 'YYYYMMDDHH24MISS'));
end $$;

commit;
