-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';

DO $fixture$
DECLARE
  actor uuid := gen_random_uuid();
  secretaria uuid := gen_random_uuid();
  supervisora uuid := gen_random_uuid();
  campanha uuid := gen_random_uuid();
  ot uuid := gen_random_uuid();
  roteiro uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id) VALUES (actor),(secretaria),(supervisora);
  INSERT INTO public.sgm_profiles(user_id,role,active)
    VALUES (actor,'encarregado',true),(secretaria,'secretaria_os',true),(supervisora,'supervisor',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog)
    VALUES (campanha,'qa-institucional-'||campanha,4,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,
      prepared_classification,reconciled_location,in_v549_24m_balance)
    SELECT campanha,os_id,ord-1,current_date,jsonb_build_object('id',os_id),'{}','{}',false
    FROM unnest(ARRAY['QA-1','QA-2','QA-3','QA-Z']) WITH ORDINALITY AS os(os_id,ord);
  INSERT INTO public.sgm_operational_scopes(campaign_id,user_id,team,office,valid_from,assigned_by)
    VALUES (campanha,actor,'Equipe 1','Eletrica',current_date,actor),
           (campanha,supervisora,'Equipe 1','Eletrica',current_date,actor),
           (campanha,secretaria,'Equipe 1','Eletrica',current_date,actor);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by)
    VALUES (ot,campanha,'Equipe 1','Eletrica','Sala fictícia','OT fictícia','programada',actor);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by)
    SELECT campanha,os_id,ot,actor FROM unnest(ARRAY['QA-1','QA-2','QA-3']) AS os_id;
  INSERT INTO public.sgm_routes(id,campaign_id,planned_for,team,office,review,created_by)
    VALUES (roteiro,campanha,current_date,'Equipe 1','Eletrica','rascunho',actor);
  INSERT INTO public.sgm_route_items(campaign_id,work_order_id,route_id,sequence,placed_by)
    VALUES (campanha,ot,roteiro,1,actor);
  UPDATE public.sgm_routes SET review='aprovado',approved_at=now(),approved_by=actor,revision=2
    WHERE id=roteiro;
  PERFORM set_config('qa.campanha',campanha::text,true),set_config('qa.ot',ot::text,true),
    set_config('qa.actor',actor::text,true),set_config('qa.secretaria',secretaria::text,true),
    set_config('qa.supervisora',supervisora::text,true);
END;
$fixture$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE
  campanha uuid := current_setting('qa.campanha');
  ot uuid := current_setting('qa.ot');
  chave_conferir uuid := gen_random_uuid();
  chave_finalizar uuid := gen_random_uuid();
  resultado jsonb;
  item jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.supervisora'))::text,true);
  BEGIN
    PERFORM public.sgm_transicionar_ot(campanha,ot,'conferir_ot','Supervisora fictícia',NULL,1,gen_random_uuid());
    RAISE EXCEPTION 'Conferência aceitou OS abertas';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.actor'))::text,true);
  PERFORM public.sgm_registrar_lote_os(campanha,ot,'[{"os_id":"QA-1","os_revision":0}]',
    current_date,'nao_executada','Impedimento fictício',NULL,NULL,1,gen_random_uuid());
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.secretaria'))::text,true);
  BEGIN
    PERFORM public.sgm_transicionar_ot(campanha,ot,'finalizar_ot','Secretária fictícia','BAIXA-QA',2,gen_random_uuid());
    RAISE EXCEPTION 'Finalização aceitou OS aberta e impedida';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.actor'))::text,true);
  PERFORM public.sgm_registrar_lote_os(campanha,ot,
    '[{"os_id":"QA-1","os_revision":1},{"os_id":"QA-2","os_revision":0},{"os_id":"QA-3","os_revision":0}]',
    current_date,'concluida',NULL,NULL,NULL,2,gen_random_uuid());
  BEGIN
    PERFORM public.sgm_transicionar_ot(campanha,ot,'conferir_ot','Encarregado fictício',NULL,8,gen_random_uuid());
    RAISE EXCEPTION 'Encarregado conferiu';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.secretaria'))::text,true);
  BEGIN
    PERFORM public.sgm_transicionar_ot(campanha,ot,'finalizar_ot','Secretária fictícia','BAIXA-QA',8,gen_random_uuid());
    RAISE EXCEPTION 'Finalização sem conferência';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.supervisora'))::text,true);
  resultado := public.sgm_transicionar_ot(campanha,ot,'conferir_ot','Supervisora fictícia',NULL,8,chave_conferir);
  IF resultado->>'revision' IS DISTINCT FROM '9' THEN RAISE EXCEPTION 'Revisão da conferência'; END IF;
  resultado := public.sgm_transicionar_ot(campanha,ot,'conferir_ot','Supervisora fictícia',NULL,8,chave_conferir);
  IF resultado->>'changed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Conferência duplicada'; END IF;
  BEGIN
    PERFORM public.sgm_transicionar_ot(campanha,ot,'finalizar_ot','Supervisora fictícia','BAIXA-QA',9,gen_random_uuid());
    RAISE EXCEPTION 'Supervisor finalizou';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.secretaria'))::text,true);
  item := public.sgm_consultar_programacao(campanha,current_date,current_date)#>'{routes,0,items,0}';
  IF item->>'checked_label' IS DISTINCT FROM 'Supervisora fictícia' OR item->>'finalized_at' IS NOT NULL THEN
    RAISE EXCEPTION 'OT não entrou na fila original';
  END IF;
  BEGIN
    PERFORM public.sgm_transicionar_ot(campanha,ot,'finalizar_ot','Secretária fictícia','BAIXA-QA',8,gen_random_uuid());
    RAISE EXCEPTION 'Revisão antiga aceita';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  resultado := public.sgm_transicionar_ot(campanha,ot,'finalizar_ot','Secretária fictícia','BAIXA-QA',9,chave_finalizar);
  IF resultado->>'revision' IS DISTINCT FROM '10' THEN RAISE EXCEPTION 'Revisão da finalização'; END IF;
  resultado := public.sgm_transicionar_ot(campanha,ot,'finalizar_ot','Secretária fictícia','BAIXA-QA',9,chave_finalizar);
  IF resultado->>'changed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Finalização duplicada'; END IF;
  item := public.sgm_consultar_programacao(campanha,current_date,current_date)#>'{routes,0,items,0}';
  IF item->>'final_reference' IS DISTINCT FROM 'BAIXA-QA' OR item->>'finalized_at' IS NULL THEN
    RAISE EXCEPTION 'Finalização não apareceu na programação';
  END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.supervisora'))::text,true);
  BEGIN
    PERFORM public.sgm_transicionar_ot(campanha,ot,'desfazer_conferencia_ot',NULL,NULL,10,gen_random_uuid());
    RAISE EXCEPTION 'Conferência desfeita com finalização válida';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.secretaria'))::text,true);
  PERFORM public.sgm_transicionar_ot(campanha,ot,'desfazer_finalizacao_ot',NULL,NULL,10,gen_random_uuid());
  item := public.sgm_consultar_programacao(campanha,current_date,current_date)#>'{routes,0,items,0}';
  IF item->>'checked_at' IS NULL OR item->>'finalized_at' IS NOT NULL THEN
    RAISE EXCEPTION 'Desfazer finalização não devolveu OT à fila';
  END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.supervisora'))::text,true);
  PERFORM public.sgm_transicionar_ot(campanha,ot,'desfazer_conferencia_ot',NULL,NULL,11,gen_random_uuid());
END;
$checks$;
RESET ROLE;

UPDATE public.sgm_operational_scopes SET active=false
 WHERE campaign_id=current_setting('qa.campanha')::uuid
   AND user_id=current_setting('qa.supervisora')::uuid;
SET LOCAL ROLE authenticated;
DO $scope$
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.supervisora'))::text,true);
  BEGIN
    PERFORM public.sgm_transicionar_ot(current_setting('qa.campanha')::uuid,
      current_setting('qa.ot')::uuid,'conferir_ot','Supervisora fictícia',NULL,12,gen_random_uuid());
    RAISE EXCEPTION 'Conferência ocorreu fora do escopo vigente';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END;
$scope$;
RESET ROLE;

DO $audit$
DECLARE
  campanha uuid := current_setting('qa.campanha');
BEGIN
  IF has_function_privilege('anon','public.sgm_transicionar_ot(uuid,uuid,text,text,text,bigint,uuid)','EXECUTE')
     OR has_table_privilege('authenticated','public.sgm_work_orders','UPDATE')
     OR (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=campanha
       AND action='conferir_ot' AND actor_user_id=current_setting('qa.supervisora')::uuid)<>1
     OR (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=campanha
       AND action='finalizar_ot' AND actor_user_id=current_setting('qa.secretaria')::uuid
       AND after_state->>'final_reference'='BAIXA-QA')<>1
     OR (SELECT count(*) FROM public.sgm_order_progress WHERE campaign_id=campanha AND state='concluida')<>3
     OR (SELECT count(*) FROM public.sgm_route_items WHERE campaign_id=campanha)<>1 THEN
    RAISE EXCEPTION 'Permissões, auditoria ou vínculos divergentes';
  END IF;
  RAISE NOTICE 'OK: conferência, fila, finalização, desfazimento, privilégios e auditoria';
END;
$audit$;
ROLLBACK;

