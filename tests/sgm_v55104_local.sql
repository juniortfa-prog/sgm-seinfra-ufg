-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.104: "Não consegui" esvazia e cancela a OT; Banco de OS com observação;
-- Nova OS: OT abertas do mesmo prédio/oficina e destino (OT ou Banco de OS com "OS nova").
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $fixture$
DECLARE g uuid := gen_random_uuid(); col uuid := gen_random_uuid(); enc uuid := gen_random_uuid();
  c uuid := gen_random_uuid(); ot uuid := gen_random_uuid(); ot2 uuid := gen_random_uuid(); r uuid := gen_random_uuid();
  hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; code text := 'qa-v55104-' || gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.v55104@ufg.br'),(col,'col.v55104@ufg.br'),(enc,'enc.v55104@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(col,'colaborador',true),(enc,'encarregado',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog) VALUES (c,code,4,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance) VALUES
   (c,'N1',0,hoje-5,'{"id":"N1","team":"Equipe 2","office":"Hidráulica","building":"CEU 5"}','{}','{"team":"Equipe 2","building":"CEU 5"}',true),
   (c,'N2',1,hoje-5,'{"id":"N2","team":"Equipe 2","office":"Hidráulica","building":"CEU 5"}','{}','{"team":"Equipe 2","building":"CEU 5"}',true),
   (c,'N3',2,hoje,'{"id":"N3","team":"Equipe 2","office":"Hidráulica","building":"CEU 5"}','{}','{"team":"Equipe 2","building":"CEU 5"}',false),
   (c,'N4',3,hoje,'{"id":"N4","team":"Equipe 2","office":"Hidráulica","building":"CEU 5"}','{}','{"team":"Equipe 2","building":"CEU 5"}',false);
  INSERT INTO public.sgm_order_registrations(campaign_id,os_id,seq,registered_by) VALUES (c,'N3',1,g),(c,'N4',2,g);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by) VALUES
   (ot,c,'Equipe 2','Hidráulica','CEU 5','OT de hoje','programada',g),(ot2,c,'Equipe 2','Hidráulica','CEU 5','OT aberta 2','programada',g);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by) VALUES (c,'N1',ot,g),(c,'N2',ot2,g);
  INSERT INTO public.sgm_routes(id,campaign_id,planned_for,team,office,review,created_by) VALUES (r,c,hoje,'Equipe 2','Hidráulica','rascunho',g);
  INSERT INTO public.sgm_route_items(campaign_id,work_order_id,route_id,sequence,placed_by) VALUES (c,ot,r,1,g);
  UPDATE public.sgm_routes SET review='aprovado',approved_by=g,approved_at=now(),revision=2 WHERE campaign_id=c;
  INSERT INTO public.sgm_operational_scopes(campaign_id,user_id,team,office,valid_from,assigned_by) VALUES (c,col,'Equipe 2','Hidráulica',hoje-1,g),(c,enc,'Equipe 2','Hidráulica',hoje-1,g);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.code',code,true),set_config('qa.g',g::text,true),set_config('qa.col',col::text,true),
    set_config('qa.enc',enc::text,true),set_config('qa.ot',ot::text,true),set_config('qa.ot2',ot2::text,true);
END $fixture$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE c uuid := current_setting('qa.c'); code text := current_setting('qa.code'); ot uuid := current_setting('qa.ot'); ot2 uuid := current_setting('qa.ot2');
  hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; r jsonb; b jsonb;
BEGIN
  -- Não consegui: a única OS sai da OT, que é cancelada; a OS vai ao Banco de OS com o motivo.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.col'),'role','authenticated')::text,true);
  r := public.sgm_campo_relatar(code,ot,'N1','nao_executada','Sala trancada');
  IF NOT (r->>'devolvida_ao_banco')::boolean OR NOT (r->>'ot_cancelada')::boolean THEN RAISE EXCEPTION 'Não consegui: %', r; END IF;
  -- Banco de OS mostra a observação.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'),'role','authenticated')::text,true);
  b := public.sgm_consultar_banco_os(c);
  SELECT e INTO r FROM jsonb_array_elements(b->'items') e WHERE e->>'os_id'='N1';
  IF r->>'work_order_id' IS NOT NULL OR r->>'observacao_origem' <> 'nao_consegui' OR r->>'observacao' NOT LIKE 'Não consegui: Sala trancada%' THEN RAISE EXCEPTION 'Banco N1: %', r; END IF;
  -- Nova OS: só a OT aberta 2 serve (a OT de hoje foi cancelada).
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.enc'),'role','authenticated')::text,true);
  r := public.sgm_os_nova_ots(c,'N3');
  IF jsonb_array_length(r) <> 1 OR r->0->>'work_order_id' <> ot2::text OR (r->0->>'os_count')::int <> 1 THEN RAISE EXCEPTION 'OT para OS nova: %', r; END IF;
  r := public.sgm_os_nova_destino(c,'N3',ot2,null);
  IF r->>'destino' <> 'ot' THEN RAISE EXCEPTION 'Destino OT: %', r; END IF;
  BEGIN PERFORM public.sgm_os_nova_destino(c,'N3',null,null); RAISE EXCEPTION 'OS vinculada foi ao banco';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN PERFORM public.sgm_os_nova_destino(c,'N1',null,null); RAISE EXCEPTION 'OS antiga aceita como nova';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_os_nova_destino(c,'N4',null,hoje-1); RAISE EXCEPTION 'Dia passado aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.sgm_os_nova_destino(c,'N4',null,hoje+3);
  IF r->>'destino' <> 'banco' THEN RAISE EXCEPTION 'Destino banco: %', r; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'),'role','authenticated')::text,true);
  b := public.sgm_consultar_banco_os(c);
  SELECT e INTO r FROM jsonb_array_elements(b->'items') e WHERE e->>'os_id'='N4';
  IF r->>'observacao_origem' <> 'os_nova' OR r->>'planejar_para' <> (hoje+3)::text OR r->>'observacao' NOT LIKE 'OS nova · planejar para %' THEN RAISE EXCEPTION 'Banco N4: %', r; END IF;
  SELECT e INTO r FROM jsonb_array_elements(b->'items') e WHERE e->>'os_id'='N3';
  IF r->>'work_order_id' <> ot2::text THEN RAISE EXCEPTION 'N3 fora da OT: %', r; END IF;
  -- Colaborador não usa a Nova OS.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.col'),'role','authenticated')::text,true);
  BEGIN PERFORM public.sgm_os_nova_ots(c,'N4'); RAISE EXCEPTION 'Colaborador listou OT da OS nova';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $t$;
RESET ROLE;
DO $audit$
DECLARE c uuid := current_setting('qa.c');
BEGIN
  IF (SELECT state FROM public.sgm_work_orders WHERE campaign_id=c AND id=current_setting('qa.ot')::uuid) <> 'cancelada' THEN RAISE EXCEPTION 'OT vazia não cancelada'; END IF;
  IF EXISTS (SELECT 1 FROM public.sgm_routes WHERE campaign_id=c) AND sgm_internal.approval_required(c) = false THEN RAISE EXCEPTION 'Roteiro vazio ficou'; END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=c AND action IN ('desvincular_os','desfazer_ot','vincular_os_nova','os_nova_banco')) <> 4 THEN RAISE EXCEPTION 'Auditoria V55.104'; END IF;
  IF has_table_privilege('authenticated','public.sgm_os_observacoes','SELECT') THEN RAISE EXCEPTION 'Tabela de observações aberta'; END IF;
  RAISE NOTICE 'OK: V55.104 (Não consegui, Banco de OS com observação, Nova OS)';
END $audit$;
ROLLBACK;
