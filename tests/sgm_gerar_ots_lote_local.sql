-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre: lote atômico de OT (somente gestor), posicionamento por dia com
-- criação de roteiro, OS repetida, OS já vinculada, OS concluída e data inválida.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';

DO $fixture$
DECLARE
  gestor uuid := gen_random_uuid();
  supervisora uuid := gen_random_uuid();
  campanha uuid := gen_random_uuid();
  d1 date := current_date + 1;
  d2 date;
BEGIN
  WHILE extract(isodow FROM d1) > 5 LOOP d1 := d1 + 1; END LOOP;
  d2 := d1 + 1; WHILE extract(isodow FROM d2) > 5 LOOP d2 := d2 + 1; END LOOP;
  INSERT INTO auth.users(id) VALUES (gestor),(supervisora);
  INSERT INTO public.sgm_profiles(user_id,role,active) VALUES (gestor,'gestor',true),(supervisora,'supervisor',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog)
    VALUES (campanha,'qa-lote-'||campanha,6,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,
      prepared_classification,reconciled_location,in_v549_24m_balance)
    SELECT campanha,os_id,ord-1,current_date,jsonb_build_object('id',os_id),'{}','{}',false
    FROM unnest(ARRAY['L1','L2','L3','L4','L5','L6']) WITH ORDINALITY AS os(os_id,ord);
  INSERT INTO public.sgm_operational_scopes(campaign_id,user_id,team,office,valid_from,assigned_by) VALUES
    (campanha,supervisora,'Equipe 1','Elétrica',current_date,gestor);
  INSERT INTO public.sgm_order_progress(campaign_id,os_id,state,closed_by,closed_at,updated_by)
    VALUES (campanha,'L6','concluida',gestor,now(),gestor);
  PERFORM set_config('qa.campanha',campanha::text,true),set_config('qa.gestor',gestor::text,true),
    set_config('qa.supervisora',supervisora::text,true),
    set_config('qa.d1',d1::text,true),set_config('qa.d2',d2::text,true);
END;
$fixture$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE
  campanha uuid := current_setting('qa.campanha');
  d1 date := current_setting('qa.d1');
  d2 date := current_setting('qa.d2');
  r jsonb;
  lote jsonb;
BEGIN
  lote := jsonb_build_array(
    jsonb_build_object('team','Equipe 1','office','Elétrica','location_label','Prédio A',
      'title','Elétrica · Prédio A','os_ids',jsonb_build_array('L1','L2'),'planned_for',d1),
    jsonb_build_object('team','Equipe 1','office','Elétrica','location_label','Prédio B',
      'title','Elétrica · Prédio B','os_ids',jsonb_build_array('L3'),'planned_for',d1),
    jsonb_build_object('team','Equipe 2','office','Hidráulica','location_label','Prédio C',
      'title','Hidráulica · Prédio C','os_ids',jsonb_build_array('L4')));

  -- Supervisor não gera OT.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.supervisora'))::text,true);
  BEGIN
    PERFORM public.sgm_gerar_ots_lote(campanha,lote);
    RAISE EXCEPTION 'Supervisor gerou OT';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.gestor'))::text,true);
  -- Lote vazio e OS repetida no lote.
  BEGIN
    PERFORM public.sgm_gerar_ots_lote(campanha,'[]'::jsonb);
    RAISE EXCEPTION 'Aceitou lote vazio';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.sgm_gerar_ots_lote(campanha, lote || jsonb_build_array(
      jsonb_build_object('team','Equipe 1','office','Elétrica','location_label','X','title','X','os_ids',jsonb_build_array('L1'))));
    RAISE EXCEPTION 'Aceitou OS repetida no lote';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- OS concluída derruba o lote inteiro (nada fica gravado).
  BEGIN
    PERFORM public.sgm_gerar_ots_lote(campanha, lote || jsonb_build_array(
      jsonb_build_object('team','Equipe 1','office','Elétrica','location_label','Y','title','Y','os_ids',jsonb_build_array('L6'))));
    RAISE EXCEPTION 'Aceitou OS concluída';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (public.sgm_consultar_ot_sem_roteiro(campanha)->>'count') <> '0' THEN
    RAISE EXCEPTION 'Lote recusado deixou OT gravada';
  END IF;
  -- Data no passado derruba o lote.
  BEGIN
    PERFORM public.sgm_gerar_ots_lote(campanha, jsonb_build_array(
      jsonb_build_object('team','Equipe 1','office','Elétrica','location_label','Z','title','Z',
        'os_ids',jsonb_build_array('L5'),'planned_for',current_date-3)));
    RAISE EXCEPTION 'Aceitou data passada';
  EXCEPTION WHEN check_violation OR invalid_parameter_value THEN NULL; END;

  -- Lote válido: 3 OT, 2 posicionadas no mesmo roteiro criado em d1, 1 sem dia.
  r := public.sgm_gerar_ots_lote(campanha,lote);
  IF r->>'created' <> '3' OR r->>'placed' <> '2' THEN RAISE EXCEPTION 'Lote inesperado: %', r; END IF;
  r := public.sgm_consultar_programacao(campanha,d1,d1);
  IF r->>'route_count' <> '1' OR r->>'item_count' <> '2'
     OR r#>'{routes,0,items,0,os_ids}' <> '["L1","L2"]'::jsonb
     OR r#>>'{routes,0,items,0,state}' <> 'programada' THEN
    RAISE EXCEPTION 'Programação após o lote: %', r;
  END IF;
  r := public.sgm_consultar_ot_sem_roteiro(campanha);
  IF r->>'count' <> '1' OR r#>'{items,0,os_ids}' <> '["L4"]'::jsonb THEN
    RAISE EXCEPTION 'OT sem roteiro após o lote: %', r;
  END IF;
  -- Reenviar o mesmo lote é recusado (OS já vinculadas).
  BEGIN
    PERFORM public.sgm_gerar_ots_lote(campanha,lote);
    RAISE EXCEPTION 'Duplicou OT';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  -- A OT sem dia pode ser posicionada depois pelo Kanban.
  r := public.sgm_mover_ot_para_dia(campanha,(public.sgm_consultar_ot_sem_roteiro(campanha)#>>'{items,0,work_order_id}')::uuid,d2,1);
  IF r->>'route_created' <> 'true' THEN RAISE EXCEPTION 'Posicionar OT sem dia: %', r; END IF;
END;
$checks$;

RESET ROLE;
DO $audit$
DECLARE campanha uuid := current_setting('qa.campanha');
BEGIN
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=campanha AND action='criar_ot') <> 3 THEN
    RAISE EXCEPTION 'Auditoria de criação de OT incompleta';
  END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=campanha AND action='posicionar_ot') <> 3 THEN
    RAISE EXCEPTION 'Auditoria de posicionamento incompleta';
  END IF;
  IF has_function_privilege('anon','public.sgm_gerar_ots_lote(uuid,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'RPC exposta a anon';
  END IF;
  RAISE NOTICE 'sgm_gerar_ots_lote_local: todas as verificações passaram';
END;
$audit$;
ROLLBACK;
