-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.97: concluir só as OS escolhidas da OT e devolver as outras ao Banco de OS.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $fixture$
DECLARE
  g uuid := gen_random_uuid(); enc uuid := gen_random_uuid(); acp uuid := gen_random_uuid();
  c uuid := gen_random_uuid(); ot uuid := gen_random_uuid(); ot2 uuid := gen_random_uuid(); r uuid := gen_random_uuid();
  hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.osot@ufg.br'),(enc,'enc.osot@ufg.br'),(acp,'acp.osot@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(enc,'encarregado',true),(acp,'acompanhamento',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog) VALUES (c,'qa-osot-'||gen_random_uuid(),5,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance)
    SELECT c,os_id,ord-1,hoje-10,jsonb_build_object('id',os_id),'{}','{}',true FROM unnest(ARRAY['A1','A2','A3','B1','B2']) WITH ORDINALITY AS os(os_id,ord);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by) VALUES
    (ot,c,'Equipe 2','Hidráulica','CEU 5','OT de amanhã','programada',g),(ot2,c,'Equipe 1','Elétrica','Letras','OT 2','programada',g);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by) VALUES (c,'A1',ot,g),(c,'A2',ot,g),(c,'A3',ot,g),(c,'B1',ot2,g),(c,'B2',ot2,g);
  INSERT INTO public.sgm_routes(id,campaign_id,planned_for,team,office,review,created_by) VALUES (r,c,hoje+1,'Equipe 2','Hidráulica','rascunho',g);
  INSERT INTO public.sgm_route_items(campaign_id,work_order_id,route_id,sequence,placed_by) VALUES (c,ot,r,1,g);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.enc',enc::text,true),set_config('qa.acp',acp::text,true),
    set_config('qa.ot',ot::text,true),set_config('qa.ot2',ot2::text,true);
END $fixture$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE c uuid := current_setting('qa.c'); ot uuid := current_setting('qa.ot'); ot2 uuid := current_setting('qa.ot2');
  hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.acp'),'role','authenticated')::text,true);
  BEGIN PERFORM public.sgm_concluir_os_da_ot(c, ot, ARRAY['A1'], hoje, null, true); RAISE EXCEPTION 'Acompanhamento concluiu';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.enc'),'role','authenticated')::text,true);
  BEGIN PERFORM public.sgm_concluir_os_da_ot(c, ot, ARRAY['B1'], hoje, null, true); RAISE EXCEPTION 'OS de outra OT aceita';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN PERFORM public.sgm_concluir_os_da_ot(c, ot, ARRAY[]::text[], hoje, null, true); RAISE EXCEPTION 'Lista vazia aceita';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- OT de amanhã, roteiro não aprovado: conclui A1 e A2, devolve A3 -> OT concluída.
  r := public.sgm_concluir_os_da_ot(c, ot, ARRAY['A1','A2'], hoje, 'Equipe CEU', true);
  IF (r->>'concluidas')::int <> 2 OR (r->>'devolvidas')::int <> 1 OR r->>'ot_state' <> 'concluida' THEN RAISE EXCEPTION 'OT 1: %', r; END IF;
  -- Sem devolver: conclui B1, B2 continua na OT, que segue aberta.
  r := public.sgm_concluir_os_da_ot(c, ot2, ARRAY['B1'], hoje, null, false);
  IF (r->>'concluidas')::int <> 1 OR (r->>'devolvidas')::int <> 0 OR r->>'ot_state' = 'concluida' THEN RAISE EXCEPTION 'OT 2: %', r; END IF;
  IF sgm_internal.conclusao_livre() THEN RAISE EXCEPTION 'Liberação ficou ligada'; END IF;
END $t$;
RESET ROLE;
DO $audit$
DECLARE c uuid := current_setting('qa.c');
BEGIN
  IF EXISTS (SELECT 1 FROM public.sgm_work_order_orders WHERE campaign_id=c AND os_id='A3') THEN RAISE EXCEPTION 'A3 não voltou ao banco'; END IF;
  IF EXISTS (SELECT 1 FROM public.sgm_order_progress WHERE campaign_id=c AND os_id='A3' AND state='concluida') THEN RAISE EXCEPTION 'A3 concluída'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sgm_work_order_orders WHERE campaign_id=c AND os_id='B2') THEN RAISE EXCEPTION 'B2 saiu da OT'; END IF;
  IF (SELECT count(*) FROM public.sgm_order_progress WHERE campaign_id=c AND state='concluida') <> 3 THEN RAISE EXCEPTION 'Contagem de concluídas'; END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=c AND action='desvincular_os') <> 1 THEN RAISE EXCEPTION 'Auditoria da devolução'; END IF;
  RAISE NOTICE 'OK: concluir OS escolhidas da OT (V55.97)';
END $audit$;
ROLLBACK;
