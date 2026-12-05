-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.21: baixa com a data real em roteiro aprovado futuro, só com liberação
-- antecipada; nunca antes da liberação, nunca no futuro; sem liberação, regra antiga.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $fixture$
DECLARE
  g uuid := gen_random_uuid(); c uuid := gen_random_uuid(); ot uuid := gen_random_uuid(); r uuid := gen_random_uuid();
  d1 date := current_date + 3; st date := current_date + 3;
BEGIN
  WHILE extract(isodow FROM d1) > 5 LOOP d1 := d1 + 1; END LOOP;
  WHILE extract(isodow FROM st) > 5 LOOP st := st + 1; END LOOP;
  INSERT INTO auth.users(id) VALUES (g);
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog)
    VALUES (c,'qa-antecipada-'||c,3,'{}','[]','[]');
  INSERT INTO public.sgm_campaign_settings(campaign_id,service_start,start_confirmed) VALUES (c,st,true);
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,
      prepared_classification,reconciled_location,in_v549_24m_balance)
    SELECT c,os_id,ord-1,current_date-10,jsonb_build_object('id',os_id),'{}','{}',false
    FROM unnest(ARRAY['E1','E2','E3']) WITH ORDINALITY AS os(os_id,ord);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by)
    VALUES (ot,c,'Equipe 1','Hidráulica','CA D','OT antecipada','programada',g);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by)
    VALUES (c,'E1',ot,g),(c,'E2',ot,g),(c,'E3',ot,g);
  INSERT INTO public.sgm_routes(id,campaign_id,planned_for,team,office,review,created_by)
    VALUES (r,c,d1,'Equipe 1','Hidráulica','rascunho',g);
  INSERT INTO public.sgm_route_items(campaign_id,work_order_id,route_id,sequence,placed_by) VALUES (c,ot,r,1,g);
  UPDATE public.sgm_routes SET review='aprovado',approved_by=g,approved_at=now(),revision=2 WHERE id=r;
  PERFORM set_config('qa.c',c::text,true),set_config('qa.g',g::text,true),set_config('qa.ot',ot::text,true),
    set_config('qa.rev',(SELECT revision FROM public.sgm_work_orders WHERE id=ot)::text,true);
END $fixture$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE c uuid := current_setting('qa.c'); ot uuid := current_setting('qa.ot'); r jsonb; rev bigint;
  lote jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  rev := current_setting('qa.rev')::bigint;
  -- Sem liberação: roteiro futuro não aceita baixa (regra anterior).
  BEGIN PERFORM public.sgm_registrar_lote_os(c,ot,'[{"os_id":"E1","os_revision":0}]',current_date,'concluida',null,null,'Equipe',rev,gen_random_uuid());
    RAISE EXCEPTION 'Aceitou baixa antecipada sem liberação';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $checks$;

RESET ROLE;
UPDATE public.sgm_campaign_settings SET early_execution_from = current_date - 2 WHERE campaign_id = current_setting('qa.c')::uuid;
SET LOCAL ROLE authenticated;

DO $checks2$
DECLARE c uuid := current_setting('qa.c'); ot uuid := current_setting('qa.ot'); r jsonb; rev bigint;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  rev := current_setting('qa.rev')::bigint;
  BEGIN PERFORM public.sgm_registrar_lote_os(c,ot,'[{"os_id":"E1","os_revision":0}]',current_date-5,'concluida',null,null,'Equipe',rev,gen_random_uuid());
    RAISE EXCEPTION 'Aceitou data anterior à liberação';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.sgm_registrar_lote_os(c,ot,'[{"os_id":"E1","os_revision":0}]',current_date+1,'concluida',null,null,'Equipe',rev,gen_random_uuid());
    RAISE EXCEPTION 'Aceitou data futura';
  EXCEPTION WHEN check_violation THEN NULL; END;
  r := public.sgm_registrar_lote_os(c,ot,'[{"os_id":"E1","os_revision":0},{"os_id":"E2","os_revision":0}]',current_date-1,'concluida',null,null,'Encanador A',rev,gen_random_uuid());
  IF r->>'changed' <> 'true' OR r->>'count' <> '2' THEN RAISE EXCEPTION 'Lote antecipado: %', r; END IF;
  r := public.sgm_registrar_lote_os(c,ot,'[{"os_id":"E3","os_revision":0}]',current_date-2,'nao_executada','Sem acesso ao banheiro',null,'Encanador A',(r->>'ot_revision')::bigint,gen_random_uuid());
  IF r->>'changed' <> 'true' THEN RAISE EXCEPTION 'Impedimento antecipado: %', r; END IF;
END $checks2$;

RESET ROLE;
DO $audit$
DECLARE c uuid := current_setting('qa.c');
BEGIN
  IF (SELECT count(*) FROM public.sgm_execution_entries WHERE campaign_id=c AND work_day < (SELECT planned_for FROM public.sgm_routes WHERE campaign_id=c)) <> 3 THEN
    RAISE EXCEPTION 'Datas reais não gravadas';
  END IF;
  IF (SELECT state FROM public.sgm_order_progress WHERE campaign_id=c AND os_id='E1') <> 'concluida' THEN
    RAISE EXCEPTION 'OS E1 não concluída';
  END IF;
  IF has_function_privilege('anon','sgm_internal.earliest_work_day(uuid,date)','EXECUTE') THEN
    RAISE EXCEPTION 'Função interna exposta a anon';
  END IF;
  RAISE NOTICE 'sgm_execucao_antecipada_local: todas as verificações passaram';
END $audit$;
ROLLBACK;
