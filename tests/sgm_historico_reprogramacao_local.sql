\set ON_ERROR_STOP on
BEGIN;
DO $qa$
DECLARE
  ator uuid:=gen_random_uuid();
  campanha uuid:=gen_random_uuid();
  ot uuid:=gen_random_uuid();
  orig uuid:=gen_random_uuid();
  destino uuid:=gen_random_uuid();
  dia date:=sgm_internal.today_br();
  resposta jsonb;
BEGIN
  INSERT INTO auth.users(id) VALUES(ator);
  INSERT INTO public.sgm_profiles(user_id,role,active) VALUES(ator,'gestor',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog)
    VALUES(campanha,'qa-historico-'||campanha,1,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,
    prepared_classification,reconciled_location,in_v549_24m_balance)
    VALUES(campanha,'QA-HIST',0,dia-6,'{"id":"QA-HIST"}','{}','{}',false);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by)
    VALUES(ot,campanha,'Equipe 1','Eletrica','Prédio fictício','OT fictícia','programada',ator);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by)
    VALUES(campanha,'QA-HIST',ot,ator);
  INSERT INTO public.sgm_routes(id,campaign_id,planned_for,team,office,review,created_by)
    VALUES(orig,campanha,dia-3,'Equipe 1','Eletrica','rascunho',ator),
          (destino,campanha,dia+2,'Equipe 1','Eletrica','rascunho',ator);
  INSERT INTO public.sgm_route_items(campaign_id,work_order_id,route_id,sequence,placed_by)
    VALUES(campanha,ot,destino,1,ator);
  INSERT INTO public.sgm_operational_events(campaign_id,entity_kind,entity_key,action,before_state,after_state,actor_user_id)
    VALUES(campanha,'AGENDA',ot::text,'posicionar_ot','{}',jsonb_build_object('route_id',orig),ator),
          (campanha,'AGENDA',ot::text,'mover_ot',jsonb_build_object('route_id',orig),
            jsonb_build_object('route_id',destino),ator),
          (campanha,'AGENDA',ot::text,'mover_ot',jsonb_build_object('route_id',destino),
            jsonb_build_object('route_id',destino),ator);
  DELETE FROM public.sgm_routes WHERE campaign_id=campanha AND id=orig;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ator)::text,true);
  SET LOCAL ROLE authenticated;
  resposta:=public.sgm_consultar_banco_os(campanha)#>'{items,0}';
  RESET ROLE;
  IF resposta->>'planned_for' IS DISTINCT FROM (dia+2)::text
     OR resposta->>'days_late' IS DISTINCT FROM '0'
     OR resposta#>>'{schedule_history,original_planned_for}' IS DISTINCT FROM (dia-3)::text
     OR resposta#>>'{schedule_history,reschedule_count}' IS DISTINCT FROM '1'
     OR resposta#>>'{schedule_history,changes,0,days_late_at_change}' IS DISTINCT FROM '3'
     OR resposta#>>'{schedule_history,changes,0,to}' IS DISTINCT FROM (dia+2)::text
     OR resposta#>>'{schedule_history,incomplete}' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'Histórico divergente: %',resposta;
  END IF;
  IF sgm_internal.agenda_history(campanha,gen_random_uuid())->>'incomplete' IS DISTINCT FROM 'true'
     OR has_function_privilege('anon','public.sgm_consultar_banco_os(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','sgm_internal.agenda_history(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Histórico ausente ou privilégios incorretos';
  END IF;
END;
$qa$;
ROLLBACK;
