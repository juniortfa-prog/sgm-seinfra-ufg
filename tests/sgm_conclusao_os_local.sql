-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';

DO $fixture$
DECLARE
  actor uuid := gen_random_uuid();
  secretaria uuid := gen_random_uuid();
  campanha uuid := gen_random_uuid();
  ot uuid := gen_random_uuid();
  roteiro uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id) VALUES (actor),(secretaria);
  INSERT INTO public.sgm_profiles(user_id,role,active)
    VALUES (actor,'encarregado',true),(secretaria,'secretaria_os',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog)
    VALUES (campanha,'qa-conclusao-'||campanha,4,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,
      prepared_classification,reconciled_location,in_v549_24m_balance)
    SELECT campanha,os_id,ord-1,current_date,jsonb_build_object('id',os_id),'{}','{}',false
    FROM unnest(ARRAY['QA-1','QA-2','QA-3','QA-Z']) WITH ORDINALITY AS os(os_id,ord);
  INSERT INTO public.sgm_operational_scopes(campaign_id,user_id,team,office,valid_from,assigned_by)
    VALUES (campanha,actor,'Equipe 1','Eletrica',current_date,actor);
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
    set_config('qa.actor',actor::text,true),set_config('qa.secretaria',secretaria::text,true);
END;
$fixture$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE
  campanha uuid := current_setting('qa.campanha');
  ot uuid := current_setting('qa.ot');
  chave uuid := gen_random_uuid();
  itens jsonb := '[{"os_id":"QA-2","os_revision":1},{"os_id":"QA-3","os_revision":0}]';
  resultado jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.actor'))::text,true);
  PERFORM public.sgm_registrar_atendimento(campanha,ot,'QA-1',current_date,
    'concluida',NULL,NULL,NULL,1,gen_random_uuid());
  resultado := public.sgm_encerrar_os(campanha,ot,'QA-1',NULL,2,1,gen_random_uuid());
  IF resultado->>'closed' IS DISTINCT FROM 'true' OR resultado->>'ot_state' IS DISTINCT FROM 'em_execucao' THEN
    RAISE EXCEPTION 'Conclusão individual sem justificativa falhou';
  END IF;
  BEGIN
    PERFORM public.sgm_registrar_lote_os(campanha,ot,'[{"os_id":"QA-2","os_revision":0}]',
      current_date,'nao_executada','  ',NULL,NULL,3,gen_random_uuid());
    RAISE EXCEPTION 'Impedimento sem motivo foi aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  PERFORM public.sgm_registrar_lote_os(campanha,ot,'[{"os_id":"QA-2","os_revision":0}]',
    current_date,'nao_executada','Sem acesso à sala fictícia',NULL,NULL,3,gen_random_uuid());
  BEGIN
    PERFORM public.sgm_registrar_lote_os(campanha,ot,
      '[{"os_id":"QA-2","os_revision":1},{"os_id":"QA-Z","os_revision":0}]',
      current_date,'concluida',NULL,NULL,NULL,4,gen_random_uuid());
    RAISE EXCEPTION 'OS sem vínculo foi aceita';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    PERFORM public.sgm_registrar_lote_os(campanha,ot,
      '[{"os_id":"QA-2","os_revision":0},{"os_id":"QA-3","os_revision":0}]',
      current_date,'concluida',NULL,NULL,NULL,4,gen_random_uuid());
    RAISE EXCEPTION 'Revisão desatualizada foi aceita';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  resultado := public.sgm_registrar_lote_os(campanha,ot,itens,current_date,
    'concluida',NULL,2.5,'Frente fictícia',4,chave);
  IF resultado->>'changed' IS DISTINCT FROM 'true' OR resultado->>'count' IS DISTINCT FROM '2'
      OR resultado->>'ot_revision' IS DISTINCT FROM '8' THEN
    RAISE EXCEPTION 'Lote inválido ou reversão incompleta';
  END IF;
  resultado := public.sgm_registrar_lote_os(campanha,ot,itens,current_date,
    'concluida',NULL,2.5,'Frente fictícia',4,chave);
  IF resultado->>'changed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Lote duplicado'; END IF;
  BEGIN
    PERFORM public.sgm_registrar_lote_os(campanha,ot,itens,current_date,
      'concluida','Conteúdo divergente',2.5,'Frente fictícia',4,chave);
    RAISE EXCEPTION 'Chave repetida aceitou conteúdo divergente';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.secretaria'))::text,true);
  BEGIN
    PERFORM public.sgm_registrar_lote_os(campanha,ot,itens,current_date,
      'concluida',NULL,2.5,'Frente fictícia',4,chave);
    RAISE EXCEPTION 'Secretaria executou operação de campo';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$checks$;
RESET ROLE;

DO $audit$
DECLARE
  campanha uuid := current_setting('qa.campanha');
BEGIN
  IF (SELECT count(*) FROM public.sgm_order_progress WHERE campaign_id=campanha
      AND state='concluida' AND note IS NULL AND closed_by=current_setting('qa.actor')::uuid)<>3
     OR (SELECT count(*) FROM public.sgm_work_orders WHERE campaign_id=campanha
      AND state='concluida' AND revision=8)<>1
     OR (SELECT count(*) FROM public.sgm_execution_entries WHERE campaign_id=campanha)<>4
     OR (SELECT count(*) FROM public.sgm_execution_entries WHERE campaign_id=campanha
      AND labor_hours=2.5 AND responsible_label='Frente fictícia')<>2
     OR (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=campanha
      AND action='encerrar_os')<>3
     OR (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=campanha
      AND action='registrar_lote_os')<>2 THEN
    RAISE EXCEPTION 'Persistência, metadados ou auditoria inconsistentes';
  END IF;
  RAISE NOTICE 'OK: conclusão individual, lote atômico, impedimento, revisão, escopo e auditoria';
END;
$audit$;
ROLLBACK;
