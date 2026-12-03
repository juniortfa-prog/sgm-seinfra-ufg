-- Execute somente em PostgreSQL local, como postgres. Tudo e revertido ao final.
-- Confere que objeto NOVO no schema public nasce fechado para anon/authenticated.
\set ON_ERROR_STOP on
BEGIN;
CREATE TABLE public.qa_privilegio_padrao(id int);
CREATE SEQUENCE public.qa_privilegio_padrao_seq;
CREATE FUNCTION public.qa_privilegio_padrao_fn() RETURNS int LANGUAGE sql AS 'SELECT 1';
DO $checks$
DECLARE papel text;
BEGIN
  FOREACH papel IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF has_table_privilege(papel,'public.qa_privilegio_padrao','SELECT,INSERT,UPDATE,DELETE') THEN
      RAISE EXCEPTION 'Tabela nova aberta para %', papel;
    END IF;
    IF has_sequence_privilege(papel,'public.qa_privilegio_padrao_seq','USAGE,SELECT,UPDATE') THEN
      RAISE EXCEPTION 'Sequencia nova aberta para %', papel;
    END IF;
    IF has_function_privilege(papel,'public.qa_privilegio_padrao_fn()','EXECUTE') THEN
      RAISE EXCEPTION 'Funcao nova executavel por %', papel;
    END IF;
  END LOOP;
  -- As RPCs do SGM continuam liberadas somente para authenticated.
  IF NOT has_function_privilege('authenticated','public.sgm_mover_ot_para_dia(uuid,uuid,date,bigint)','EXECUTE')
     OR has_function_privilege('anon','public.sgm_mover_ot_para_dia(uuid,uuid,date,bigint)','EXECUTE') THEN
    RAISE EXCEPTION 'Permissao inesperada na RPC de movimentacao';
  END IF;
  RAISE NOTICE 'sgm_privilegios_padrao_local: objetos novos nascem fechados';
END;
$checks$;
ROLLBACK;
