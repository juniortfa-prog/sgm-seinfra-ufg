-- Execute somente em PostgreSQL local. Tudo é revertido ao final.
\set ON_ERROR_STOP on
BEGIN;
DO $f$
DECLARE s uuid := gen_random_uuid(); e uuid := gen_random_uuid(); c uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (s,'sup.v55108@ufg.br'),(e,'enc.v55108@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (s,'supervisor',true),(e,'encarregado',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog) VALUES (c,'qa-v55108-'||gen_random_uuid(),2,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance) VALUES
   (c,'S1',0,current_date,'{"id":"S1","team":"Equipe 1","office":"Refrigeração"}','{}','{}',true),
   (c,'S2',1,current_date,'{"id":"S2","team":"Equipe 1","office":"Refrigeração"}','{}','{}',true);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.s',s::text,true),set_config('qa.e',e::text,true);
END $f$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE c uuid := current_setting('qa.c'); r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.e'),'role','authenticated')::text,true);
  BEGIN PERFORM public.sgm_gerar_ots_lote(c,'[{"team":"Equipe 1","office":"Refrigeração","location_label":"DASS","title":"Refrigeração · DASS","os_ids":["S1"]}]'); RAISE EXCEPTION 'Encarregado gerou OT';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.s'),'role','authenticated')::text,true);
  r := public.sgm_gerar_ots_lote(c,'[{"team":"Equipe 1","office":"Refrigeração","location_label":"DASS","title":"Refrigeração · DASS","os_ids":["S1","S2"]}]');
  IF (r->>'created')::int <> 1 THEN RAISE EXCEPTION 'Supervisor não gerou OT: %', r; END IF;
  RAISE NOTICE 'OK: V55.108 supervisor gera OT';
END $t$;
ROLLBACK;
