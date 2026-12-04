-- =============================================================================
-- Reversão de 20261206100000_atletas_inscricoes.sql
-- =============================================================================
-- Fica fora de supabase/migrations/ para a CLI não a correr. Usa a cópia em
-- migracao_2_3 (por isso só funciona antes da migração de limpeza que a apaga).
-- Correr ANTES da reversão da 2.2.
--
-- athletes volta a ter uma linha por atleta e equipa (team_id, numero, posicao,
-- ativo):
--   * a inscrição principal de cada atleta fica com o id dela: a equipa que
--     tinha antes da migração, se ainda lá estiver inscrita; senão, a inscrição
--     mais antiga;
--   * cada inscrição extra (atleta em 2 equipas, A7) dá uma linha nova com o
--     mesmo nome, e as presenças nos eventos dessa equipa passam para ela;
--   * ativo = sem saida_em; posicao = o texto da cópia (se a equipa for a
--     mesma), senão a 1.ª posição da lista, senão 'N/A';
--   * número em falta ou repetido na equipa: o primeiro livre a partir de 900;
--   * atletas sem nenhuma inscrição são apagadas (com as presenças).
-- Os contactos do EE (athlete_contacts) e o ano de nascimento perdem-se: o
-- modelo antigo não os tem.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Linhas do modelo antigo, calculadas a partir das inscrições
-- -----------------------------------------------------------------------------

create temporary table _linhas on commit drop as
select at.athlete_id,
       at.team_id,
       a.nome,
       at.numero,
       at.posicoes,
       at.saida_em,
       at.criado_em,
       b.id is not null as da_copia,
       b.posicao        as posicao_copia,
       row_number() over (partition by at.athlete_id
                          order by (b.id is not null) desc, at.entrada_em, at.criado_em, at.team_id) = 1 as principal
from public.athlete_teams at
join public.athletes a on a.id = at.athlete_id
left join migracao_2_3.athletes b on b.id = at.athlete_id and b.team_id = at.team_id;

alter table _linhas add column novo_id uuid, add column numero_final integer;
update _linhas set novo_id = case when principal then athlete_id else gen_random_uuid() end;

-- Números: mantém-se o primeiro de cada (equipa, número), preferindo as linhas
-- sem saída; os restantes e os vazios recebem o primeiro livre a partir de 900.
update _linhas l set numero_final = l.numero
from (select novo_id,
             row_number() over (partition by team_id, numero
                                order by (saida_em is null) desc, criado_em) as ordem
      from _linhas where numero is not null) r
where r.novo_id = l.novo_id and r.ordem = 1;

do $$
declare
  r record;
  v_num integer;
begin
  for r in select novo_id, team_id from _linhas where numero_final is null order by team_id, nome loop
    v_num := 900;
    while exists (select 1 from _linhas where team_id = r.team_id and numero_final = v_num) loop
      v_num := v_num + 1;
    end loop;
    update _linhas set numero_final = v_num where novo_id = r.novo_id;
  end loop;
end $$;

do $$
declare v_n int;
begin
  select count(*) into v_n from public.athletes a
  where not exists (select 1 from public.athlete_teams at where at.athlete_id = a.id);
  if v_n > 0 then
    raise notice '% atletas sem inscrição são apagadas (o modelo antigo exige equipa).', v_n;
  end if;
  select count(*) into v_n from public.athlete_contacts;
  if v_n > 0 then
    raise notice 'Perdem-se os contactos do EE de % atletas (athlete_contacts).', v_n;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Objetos da 2.3
-- -----------------------------------------------------------------------------

drop view public.v_historico_atleta;
drop table public.athlete_contacts;

drop policy athletes_select on public.athletes;
drop policy athletes_insert on public.athletes;
drop policy athletes_update on public.athletes;
drop policy athletes_delete on public.athletes;
drop trigger athletes_carimbar_autoria on public.athletes;

-- -----------------------------------------------------------------------------
-- 3. athletes: estrutura antiga
-- -----------------------------------------------------------------------------

delete from public.athletes a
where not exists (select 1 from _linhas l where l.athlete_id = a.id);

alter table public.athletes
  add column team_id uuid,
  add column numero  integer,
  add column posicao varchar(50),
  add column ativo   boolean default true;

update public.athletes a
set team_id = l.team_id,
    numero  = l.numero_final,
    posicao = coalesce(case when l.da_copia then l.posicao_copia end,
                       (select initcap(replace(l.posicoes[1], '_', ' '))), 'N/A'),
    ativo   = l.saida_em is null
from _linhas l
where l.principal and l.athlete_id = a.id;

insert into public.athletes (id, team_id, nome, numero, posicao, ativo, criado_em)
select l.novo_id, l.team_id, l.nome, l.numero_final,
       coalesce(initcap(replace(l.posicoes[1], '_', ' ')), 'N/A'),
       l.saida_em is null, l.criado_em
from _linhas l
where not l.principal;

-- Presenças das inscrições extra passam para a linha nova.
update public.attendances att
set athlete_id = l.novo_id
from _linhas l
join public.events e on e.team_id = l.team_id
where not l.principal
  and att.athlete_id = l.athlete_id
  and att.event_id = e.id;

drop table public.athlete_teams;

alter table public.athletes
  alter column team_id set not null,
  alter column numero  set not null,
  alter column posicao set not null,
  add constraint athletes_team_id_fkey foreign key (team_id)
    references public.teams (id) on delete cascade,
  add constraint athletes_team_id_numero_key unique (team_id, numero),
  drop column ano_nascimento,
  drop column anonimizada_em,
  drop column criado_por,
  drop column atualizado_por;

alter table public.athletes
  alter column criado_em     drop not null,
  alter column criado_em     type timestamp using criado_em at time zone 'UTC',
  alter column criado_em     set default now(),
  alter column atualizado_em type timestamp using atualizado_em at time zone 'UTC',
  alter column atualizado_em set default now();

create index idx_athletes_numero  on public.athletes (numero);
create index idx_athletes_team_id on public.athletes (team_id);

-- -----------------------------------------------------------------------------
-- 4. Funções, políticas e privilégios antigos
-- -----------------------------------------------------------------------------

drop function public.athlete_teams_validar();
drop function public.can_edit_athlete(uuid);
drop function public.can_see_athlete(uuid);
drop function public.atleta_criada_sem_inscricao(uuid);
drop function public.atleta_tem_inscricao(uuid);

create policy "Ler athletes" on public.athletes
  for select to authenticated
  using (true);

create policy "Gerenciar athletes" on public.athletes
  for all to public
  using (exists (select 1 from public.users
                 where users.id = auth.uid() and users.role = 'super_admin'));

revoke all on public.athletes from anon, authenticated;
grant select, insert, update, delete, references, trigger on public.athletes to authenticated;

drop schema migracao_2_3 cascade;

commit;
