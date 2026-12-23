-- Reversão da migração 20261221100000_gestao_atletas (tarefa 3.4).
-- Não mexe em dados: as atletas criadas pela função ficam.
-- Depois disto, apagar uma atleta volta a apagar as presenças dela (cascade).

begin;

drop trigger if exists athletes_impedir_apagar_com_presencas on public.athletes;
drop function if exists public.athletes_impedir_apagar_com_presencas();
drop function if exists public.criar_atleta_inscrita(text, uuid, smallint, integer, text[], date, text, text, text);

commit;
