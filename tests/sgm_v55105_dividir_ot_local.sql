-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $fixture$
DECLARE g uuid := gen_random_uuid(); enc uuid := gen_random_uuid(); c uuid := gen_random_uuid(); ot uuid := gen_random_uuid(); r uuid := gen_random_uuid();
  hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.v55105@ufg.br'),(enc,'enc.v55105@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(enc,'encarregado',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog) VALUES (c,'qa-v55105-'||gen_random_uuid(),6,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance)
  SELECT c,'R'||i,i,hoje-5,jsonb_build_object('id','R'||i,'team','Equipe 2','office','Refrigeração'),'{}','{}',true FROM generate_series(1,6) i;
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by,revision) VALUES (ot,c,'Equipe 2','Refrigeração','CA Aroeira','Refrigeração · CA Aroeira','programada',g,3);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by) SELECT c,'R'||i,ot,g FROM generate_series(1,6) i;
  INSERT INTO public.sgm_routes(id,campaign_id,planned_for,team,office,review,created_by) VALUES (r,c,hoje+3,'Equipe 2','Refrigeração','rascunho',g);
  INSERT INTO public.sgm_route_items(campaign_id,work_order_id,route_id,sequence,placed_by) VALUES (c,ot,r,1,g);
  INSERT INTO public.sgm_order_progress(campaign_id,os_id,state,closed_by,closed_at,updated_by) VALUES (c,'R6','concluida',g,now(),g);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.g',g::text,true),set_config('qa.enc',enc::text,true),set_config('qa.ot',ot::text,true);
END $fixture$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE c uuid := current_setting('qa.c'); ot uuid := current_setting('qa.ot'); r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.enc'),'role','authenticated')::text,true);
  BEGIN PERFORM public.sgm_dividir_ot(c,ot,3,'[["R3"]]'); RAISE EXCEPTION 'Encarregado dividiu';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'),'role','authenticated')::text,true);
  BEGIN PERFORM public.sgm_dividir_ot(c,ot,2,'[["R3"]]'); RAISE EXCEPTION 'Revisão velha aceita';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN PERFORM public.sgm_dividir_ot(c,ot,3,'[["R6"]]'); RAISE EXCEPTION 'OS concluída mudou de OT';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
  BEGIN PERFORM public.sgm_dividir_ot(c,ot,3,'[["R3"],["R3"]]'); RAISE EXCEPTION 'OS repetida aceita';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_dividir_ot(c,ot,3,'[["R1","R2","R3"],["R4","R5","R6"]]'); RAISE EXCEPTION 'OT esvaziada';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_dividir_ot(c,ot,3,'[["X9"]]'); RAISE EXCEPTION 'OS alheia aceita';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.sgm_dividir_ot(c,ot,3,'[["R3","R4"],["R5"]]');
  IF (r->>'ficaram')::int <> 3 OR jsonb_array_length(r->'novas') <> 2 THEN RAISE EXCEPTION 'Divisão: %', r; END IF;
  PERFORM set_config('qa.novas',r->>'novas',true);
END $t$;
RESET ROLE;
DO $audit$
DECLARE c uuid := current_setting('qa.c'); ot uuid := current_setting('qa.ot'); n jsonb := current_setting('qa.novas')::jsonb;
BEGIN
  IF (SELECT array_agg(os_id ORDER BY os_id) FROM public.sgm_work_order_orders WHERE campaign_id=c AND work_order_id=ot) <> ARRAY['R1','R2','R6'] THEN RAISE EXCEPTION 'Original'; END IF;
  IF (SELECT array_agg(os_id ORDER BY os_id) FROM public.sgm_work_order_orders WHERE campaign_id=c AND work_order_id=(n->>0)::uuid) <> ARRAY['R3','R4'] THEN RAISE EXCEPTION 'Lote 1'; END IF;
  IF (SELECT count(*) FROM public.sgm_work_orders WHERE campaign_id=c AND id IN ((n->>0)::uuid,(n->>1)::uuid) AND state='rascunho' AND office='Refrigeração' AND location_label='CA Aroeira') <> 2 THEN RAISE EXCEPTION 'Novas OT'; END IF;
  IF EXISTS (SELECT 1 FROM public.sgm_route_items WHERE campaign_id=c AND work_order_id IN ((n->>0)::uuid,(n->>1)::uuid)) THEN RAISE EXCEPTION 'Nova OT já com data'; END IF;
  IF (SELECT revision FROM public.sgm_work_orders WHERE id=ot) <> 4 THEN RAISE EXCEPTION 'Revisão'; END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=c AND action='dividir_ot') <> 1
     OR (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=c AND action='criar_ot') <> 2 THEN RAISE EXCEPTION 'Auditoria'; END IF;
  RAISE NOTICE 'OK: dividir OT (V55.105)';
END $audit$;
ROLLBACK;
