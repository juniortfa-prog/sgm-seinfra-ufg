-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.96: Finalizar OT liberado — qualquer perfil (menos Acompanhamento) conclui OT aberta,
-- antes do dia, sem roteiro aprovado e fora do escopo; a liberação não vaza para outras chamadas.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $fixture$
DECLARE
  g uuid := gen_random_uuid(); col uuid := gen_random_uuid(); acp uuid := gen_random_uuid();
  c uuid := gen_random_uuid(); ot uuid := gen_random_uuid(); ot2 uuid := gen_random_uuid(); r uuid := gen_random_uuid();
  hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; code text := 'qa-livre-' || gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.livre@ufg.br'),(col,'col.livre@ufg.br'),(acp,'acp.livre@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(col,'colaborador',true),(acp,'acompanhamento',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog) VALUES (c,code,3,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance)
    SELECT c,os_id,ord-1,hoje-10,jsonb_build_object('id',os_id),'{}','{}',true FROM unnest(ARRAY['L1','L2','L3']) WITH ORDINALITY AS os(os_id,ord);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by) VALUES
    (ot,c,'Equipe 2','Hidráulica','CEU 5','OT de amanhã','programada',g),
    (ot2,c,'Equipe 1','Elétrica','Letras','OT sem roteiro','rascunho',g);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by) VALUES (c,'L1',ot,g),(c,'L2',ot,g),(c,'L3',ot2,g);
  INSERT INTO public.sgm_routes(id,campaign_id,planned_for,team,office,review,created_by) VALUES (r,c,hoje+1,'Equipe 2','Hidráulica','rascunho',g);
  INSERT INTO public.sgm_route_items(campaign_id,work_order_id,route_id,sequence,placed_by) VALUES (c,ot,r,1,g);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.col',col::text,true),set_config('qa.acp',acp::text,true),
    set_config('qa.ot',ot::text,true),set_config('qa.ot2',ot2::text,true);
END $fixture$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE c uuid := current_setting('qa.c'); ot uuid := current_setting('qa.ot'); ot2 uuid := current_setting('qa.ot2');
  hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.acp'),'role','authenticated')::text,true);
  BEGIN PERFORM public.sgm_concluir_ots(c, ARRAY[ot], hoje, null, null); RAISE EXCEPTION 'Acompanhamento concluiu OT';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.col'),'role','authenticated')::text,true);
  r := public.sgm_concluir_ots(c, ARRAY[ot, ot2], hoje, 'Equipe de campo', null);
  IF (r->>'ots')::int <> 2 OR (r->>'os')::int <> 3 OR (r->>'puladas')::int <> 0 THEN RAISE EXCEPTION 'Lote livre: %', r; END IF;
  IF sgm_internal.conclusao_livre() THEN RAISE EXCEPTION 'Liberação ficou ligada depois do lote'; END IF;
  r := public.sgm_concluir_ots(c, ARRAY[ot], hoje, null, null);
  IF (r->>'ots')::int <> 0 OR (r->>'puladas')::int <> 1 THEN RAISE EXCEPTION 'OT concluída duas vezes: %', r; END IF;
END $t$;
RESET ROLE;
DO $audit$
DECLARE c uuid := current_setting('qa.c');
BEGIN
  IF (SELECT count(*) FROM public.sgm_order_progress WHERE campaign_id=c AND state='concluida') <> 3 THEN RAISE EXCEPTION 'OS não concluídas'; END IF;
  IF (SELECT count(*) FROM public.sgm_work_orders WHERE campaign_id=c AND state='concluida') <> 2 THEN RAISE EXCEPTION 'OT não concluídas'; END IF;
  IF EXISTS (SELECT 1 FROM public.sgm_execution_entries WHERE campaign_id=c AND recorded_by <> current_setting('qa.col')::uuid) THEN RAISE EXCEPTION 'Autor errado'; END IF;
  RAISE NOTICE 'OK: Finalizar OT liberado (V55.96)';
END $audit$;
ROLLBACK;
