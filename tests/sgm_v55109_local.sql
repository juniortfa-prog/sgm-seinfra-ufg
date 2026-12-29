-- Execute somente em PostgreSQL local. Tudo é revertido ao final.
\set ON_ERROR_STOP on
BEGIN;
DO $f$
DECLARE e uuid := gen_random_uuid(); g uuid := gen_random_uuid(); c uuid := gen_random_uuid(); d date;
BEGIN
  INSERT INTO auth.users(id,email) VALUES (e,'enc.v55109@ufg.br'),(g,'g.v55109@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (e,'encarregado',true),(g,'gestor',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog) VALUES (c,'qa-v55109-'||gen_random_uuid(),3,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance) VALUES
   (c,'E1',0,current_date,'{"id":"E1"}','{"tipo_de_oficina":"Refrigeração"}','{"team":"Equipe 1"}',true),
   (c,'E2',1,current_date,'{"id":"E2"}','{"tipo_de_oficina":"Refrigeração"}','{"team":"Equipe 1"}',true),
   (c,'E3',2,current_date,'{"id":"E3"}','{"tipo_de_oficina":"Elétrica"}','{"team":"Equipe 2"}',true);
  INSERT INTO public.sgm_operational_scopes(campaign_id,user_id,team,office,valid_from,assigned_by) VALUES (c,e,'Equipe 1','Refrigeração',current_date-1,g);
  d := current_date + 1; WHILE extract(isodow FROM d) IN (6,7) LOOP d := d + 1; END LOOP;
  PERFORM set_config('qa.c',c::text,true),set_config('qa.e',e::text,true),set_config('qa.d',d::text,true);
END $f$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE c uuid := current_setting('qa.c'); d text := current_setting('qa.d'); r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.e'),'role','authenticated')::text,true);
  BEGIN PERFORM public.sgm_gerar_ots_lote(c,jsonb_build_array(jsonb_build_object('team','Equipe 2','office','Elétrica','location_label','X','title','Elétrica · X','os_ids',jsonb_build_array('E3'))));
    RAISE EXCEPTION 'Fora do escopo aceito';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  r := public.sgm_gerar_ots_lote(c,jsonb_build_array(jsonb_build_object('team','Equipe 1','office','Refrigeração','location_label','DASS','title','Refrigeração · DASS','os_ids',jsonb_build_array('E1','E2'),'planned_for',d)));
  IF (r->>'created')::int <> 1 OR (r->>'placed')::int <> 1 THEN RAISE EXCEPTION 'Encarregado não programou: %', r; END IF;
  RAISE NOTICE 'OK: V55.109 encarregado gera e programa OT no seu escopo';
END $t$;
ROLLBACK;
