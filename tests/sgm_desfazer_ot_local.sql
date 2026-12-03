-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre: desfazer OT (somente gestor), motivo, revisão, roteiro aprovado,
-- OT com atendimento, remoção do roteiro vazio, liberação das OS e auditoria.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';

DO $fixture$
DECLARE
  gestor uuid := gen_random_uuid(); supervisora uuid := gen_random_uuid();
  campanha uuid := gen_random_uuid();
  ot1 uuid := gen_random_uuid(); ot2 uuid := gen_random_uuid(); ot3 uuid := gen_random_uuid();
  ot4 uuid := gen_random_uuid(); ot5 uuid := gen_random_uuid();
  r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); r3 uuid := gen_random_uuid();
  d1 date := current_date + 1; d2 date; d3 date;
BEGIN
  WHILE extract(isodow FROM d1) > 5 LOOP d1 := d1 + 1; END LOOP;
  d2 := d1 + 1; WHILE extract(isodow FROM d2) > 5 LOOP d2 := d2 + 1; END LOOP;
  d3 := d2 + 1; WHILE extract(isodow FROM d3) > 5 LOOP d3 := d3 + 1; END LOOP;
  INSERT INTO auth.users(id) VALUES (gestor),(supervisora);
  INSERT INTO public.sgm_profiles VALUES (gestor,'gestor',true),(supervisora,'supervisor',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog)
    VALUES (campanha,'qa-desfazer-'||campanha,6,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,
      prepared_classification,reconciled_location,in_v549_24m_balance)
    SELECT campanha,os_id,ord-1,current_date,jsonb_build_object('id',os_id),'{}','{}',false
    FROM unnest(ARRAY['D1','D2','D3','D4','D5','D6']) WITH ORDINALITY AS os(os_id,ord);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by) VALUES
    (ot1,campanha,'Equipe 1','Elétrica','A','OT 1','programada',gestor),
    (ot2,campanha,'Equipe 1','Elétrica','B','OT 2','programada',gestor),
    (ot3,campanha,'Equipe 1','Elétrica','C','OT 3','programada',gestor),
    (ot4,campanha,'Equipe 1','Elétrica','D','OT 4','programada',gestor),
    (ot5,campanha,'Equipe 1','Elétrica','E','OT 5','rascunho',gestor);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by) VALUES
    (campanha,'D1',ot1,gestor),(campanha,'D2',ot1,gestor),(campanha,'D3',ot2,gestor),
    (campanha,'D4',ot3,gestor),(campanha,'D5',ot4,gestor),(campanha,'D6',ot5,gestor);
  INSERT INTO public.sgm_routes(id,campaign_id,planned_for,team,office,review,created_by) VALUES
    (r1,campanha,d1,'Equipe 1','Elétrica','rascunho',gestor),
    (r2,campanha,d2,'Equipe 1','Elétrica','rascunho',gestor),
    (r3,campanha,d3,'Equipe 1','Elétrica','rascunho',gestor);
  INSERT INTO public.sgm_route_items(campaign_id,work_order_id,route_id,sequence,placed_by) VALUES
    (campanha,ot1,r1,1,gestor),(campanha,ot2,r1,2,gestor),(campanha,ot3,r2,1,gestor),(campanha,ot4,r3,1,gestor);
  UPDATE public.sgm_routes SET review='aprovado',approved_by=gestor,approved_at=now(),revision=2 WHERE id=r2;
  INSERT INTO public.sgm_execution_entries(campaign_id,work_order_id,os_id,work_day,outcome,recorded_by)
    VALUES (campanha,ot4,'D5',d3,'visita',gestor);
  PERFORM set_config('qa.c',campanha::text,true),set_config('qa.g',gestor::text,true),
    set_config('qa.s',supervisora::text,true),set_config('qa.ot1',ot1::text,true),
    set_config('qa.ot2',ot2::text,true),set_config('qa.ot3',ot3::text,true),
    set_config('qa.ot4',ot4::text,true),set_config('qa.ot5',ot5::text,true),
    set_config('qa.r1',r1::text,true),set_config('qa.d1',d1::text,true);
END;
$fixture$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE
  c uuid := current_setting('qa.c');
  it jsonb := jsonb_build_array(jsonb_build_object('work_order_id',current_setting('qa.ot1'),'revision',1),
                                jsonb_build_object('work_order_id',current_setting('qa.ot2'),'revision',1));
  motivo text := 'Agrupamento conferido e refeito';
  r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.s'))::text,true);
  BEGIN PERFORM public.sgm_desfazer_ots(c,it,motivo); RAISE EXCEPTION 'Supervisor desfez OT';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  BEGIN PERFORM public.sgm_desfazer_ots(c,it,'curto'); RAISE EXCEPTION 'Aceitou motivo curto';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_desfazer_ots(c,jsonb_build_array(jsonb_build_object('work_order_id',current_setting('qa.ot1'),'revision',9)),motivo);
    RAISE EXCEPTION 'Aceitou revisão errada';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN PERFORM public.sgm_desfazer_ots(c,jsonb_build_array(jsonb_build_object('work_order_id',current_setting('qa.ot3'),'revision',1)),motivo);
    RAISE EXCEPTION 'Desfez OT de roteiro aprovado';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.sgm_desfazer_ots(c,jsonb_build_array(jsonb_build_object('work_order_id',current_setting('qa.ot4'),'revision',1)),motivo);
    RAISE EXCEPTION 'Desfez OT com atendimento';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- Pedido misto falha inteiro: OT1 continua no roteiro.
  BEGIN PERFORM public.sgm_desfazer_ots(c, it || jsonb_build_array(jsonb_build_object('work_order_id',current_setting('qa.ot3'),'revision',1)),motivo);
    RAISE EXCEPTION 'Pedido misto aceito';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF public.sgm_consultar_programacao(c,current_setting('qa.d1')::date,current_setting('qa.d1')::date)->>'item_count' <> '2' THEN
    RAISE EXCEPTION 'Pedido recusado alterou o roteiro';
  END IF;

  -- Sucesso: OT1 e OT2 (todo o roteiro r1) + OT5 (sem roteiro).
  r := public.sgm_desfazer_ots(c, it || jsonb_build_array(jsonb_build_object('work_order_id',current_setting('qa.ot5'),'revision',1)), motivo);
  IF r->>'cancelled' <> '3' THEN RAISE EXCEPTION 'Desfazer inesperado: %', r; END IF;
  IF public.sgm_consultar_programacao(c,current_setting('qa.d1')::date,current_setting('qa.d1')::date)->>'route_count' <> '0' THEN
    RAISE EXCEPTION 'Roteiro vazio não foi removido';
  END IF;
  IF public.sgm_consultar_ot_sem_roteiro(c)->>'count' <> '0' THEN RAISE EXCEPTION 'OT cancelada ainda aparece a programar'; END IF;
  -- As OS liberadas podem formar nova OT.
  r := public.sgm_gerar_ots_lote(c, jsonb_build_array(jsonb_build_object('team','Equipe 1','office','Elétrica',
        'location_label','A','title','Elétrica · A','os_ids',jsonb_build_array('D1','D2','D3','D6'))));
  IF r->>'created' <> '1' THEN RAISE EXCEPTION 'OS não foram liberadas: %', r; END IF;
END;
$checks$;

RESET ROLE;
DO $audit$
DECLARE c uuid := current_setting('qa.c');
BEGIN
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=c AND action='desfazer_ot'
        AND after_state->>'reason'='Agrupamento conferido e refeito' AND before_state ? 'os_ids') <> 3 THEN
    RAISE EXCEPTION 'Auditoria do desfazer incompleta';
  END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=c AND action='remover_roteiro_vazio') <> 1 THEN
    RAISE EXCEPTION 'Auditoria do roteiro removido ausente';
  END IF;
  IF (SELECT count(*) FROM public.sgm_work_orders WHERE campaign_id=c AND state='cancelada') <> 3 THEN
    RAISE EXCEPTION 'OT canceladas deveriam ser preservadas';
  END IF;
  IF has_function_privilege('anon','public.sgm_desfazer_ots(uuid,jsonb,text)','EXECUTE') THEN
    RAISE EXCEPTION 'RPC exposta a anon';
  END IF;
  RAISE NOTICE 'sgm_desfazer_ot_local: todas as verificações passaram';
END;
$audit$;
ROLLBACK;
