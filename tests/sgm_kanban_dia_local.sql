-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre: mover OT para dia com/sem roteiro, roteiro aprovado no destino,
-- fim de semana, data passada, perfis/escopos e reabertura auditada.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';

DO $fixture$
DECLARE
  gestor uuid := gen_random_uuid();
  supervisora uuid := gen_random_uuid();
  supervisor_fora uuid := gen_random_uuid();
  encarregado uuid := gen_random_uuid();
  campanha uuid := gen_random_uuid();
  ot1 uuid := gen_random_uuid();
  ot2 uuid := gen_random_uuid();
  r1 uuid := gen_random_uuid();
  r2 uuid := gen_random_uuid();
  dias date[] := '{}';
  d date := current_date + 1;
  sabado date;
BEGIN
  -- Próximos 4 dias úteis a partir de amanhã e o próximo sábado.
  WHILE coalesce(array_length(dias,1),0) < 4 LOOP
    IF extract(isodow FROM d) < 6 THEN dias := dias || d; END IF;
    d := d + 1;
  END LOOP;
  sabado := current_date + ((6 - extract(isodow FROM current_date)::int + 7) % 7);
  IF sabado <= current_date THEN sabado := sabado + 7; END IF;

  INSERT INTO auth.users(id) VALUES (gestor),(supervisora),(supervisor_fora),(encarregado);
  INSERT INTO public.sgm_profiles(user_id,role,active) VALUES
    (gestor,'gestor',true),(supervisora,'supervisor',true),
    (supervisor_fora,'supervisor',true),(encarregado,'encarregado',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog)
    VALUES (campanha,'qa-kanban-dia-'||campanha,2,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,
      prepared_classification,reconciled_location,in_v549_24m_balance)
    SELECT campanha,os_id,ord-1,current_date,jsonb_build_object('id',os_id),'{}','{}',false
    FROM unnest(ARRAY['QA-K1','QA-K2']) WITH ORDINALITY AS os(os_id,ord);
  INSERT INTO public.sgm_operational_scopes(campaign_id,user_id,team,office,valid_from,assigned_by) VALUES
    (campanha,supervisora,'Equipe 1','Eletrica',current_date,gestor),
    (campanha,encarregado,'Equipe 1','Eletrica',current_date,gestor),
    (campanha,supervisor_fora,'Equipe 2','Hidraulica',current_date,gestor);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by) VALUES
    (ot1,campanha,'Equipe 1','Eletrica','Prédio fictício A','OT fictícia 1','programada',gestor),
    (ot2,campanha,'Equipe 1','Eletrica','Prédio fictício B','OT fictícia 2','programada',gestor);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by) VALUES
    (campanha,'QA-K1',ot1,gestor),(campanha,'QA-K2',ot2,gestor);
  -- r1: dia 1 em rascunho com OT1. r2: dia 2 APROVADO com OT2.
  INSERT INTO public.sgm_routes(id,campaign_id,planned_for,team,office,review,created_by) VALUES
    (r1,campanha,dias[1],'Equipe 1','Eletrica','rascunho',gestor),
    (r2,campanha,dias[2],'Equipe 1','Eletrica','rascunho',gestor);
  INSERT INTO public.sgm_route_items(campaign_id,work_order_id,route_id,sequence,placed_by) VALUES
    (campanha,ot1,r1,1,gestor),(campanha,ot2,r2,1,gestor);
  UPDATE public.sgm_routes SET review='aprovado',approved_at=now(),approved_by=gestor,revision=2
    WHERE id=r2;
  PERFORM set_config('qa.campanha',campanha::text,true),
    set_config('qa.gestor',gestor::text,true),set_config('qa.supervisora',supervisora::text,true),
    set_config('qa.supervisor_fora',supervisor_fora::text,true),
    set_config('qa.encarregado',encarregado::text,true),
    set_config('qa.ot1',ot1::text,true),set_config('qa.r2',r2::text,true),
    set_config('qa.d1',dias[1]::text,true),set_config('qa.d2',dias[2]::text,true),
    set_config('qa.d3',dias[3]::text,true),set_config('qa.d4',dias[4]::text,true),
    set_config('qa.sabado',sabado::text,true);
END;
$fixture$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE
  campanha uuid := current_setting('qa.campanha');
  ot1 uuid := current_setting('qa.ot1');
  r2 uuid := current_setting('qa.r2');
  d2 date := current_setting('qa.d2');
  d3 date := current_setting('qa.d3');
  d4 date := current_setting('qa.d4');
  sabado date := current_setting('qa.sabado');
  resultado jsonb;
  quem text;
BEGIN
  -- Encarregado não cria roteiro em dia vazio.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.encarregado'))::text,true);
  BEGIN
    PERFORM public.sgm_mover_ot_para_dia(campanha,ot1,d4,1);
    RAISE EXCEPTION 'Encarregado criou roteiro';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Gestor: dia sem roteiro => cria roteiro e posiciona a OT.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.gestor'))::text,true);
  resultado := public.sgm_mover_ot_para_dia(campanha,ot1,d3,1);
  IF resultado->>'changed' IS DISTINCT FROM 'true' OR resultado->>'route_created' IS DISTINCT FROM 'true'
     OR resultado->>'revision' IS DISTINCT FROM '2' OR resultado->>'planned_for' IS DISTINCT FROM d3::text THEN
    RAISE EXCEPTION 'Movimento para dia vazio inesperado: %', resultado;
  END IF;
  IF (SELECT count(*) FROM public.sgm_routes r JOIN public.sgm_route_items i
        ON i.campaign_id=r.campaign_id AND i.route_id=r.id
      WHERE r.campaign_id=campanha AND r.planned_for=d3 AND i.work_order_id=ot1) <> 1 THEN
    RAISE EXCEPTION 'OT não ficou no roteiro do dia criado';
  END IF;

  -- Revisão antiga é recusada; mesmo dia com revisão atual não duplica.
  BEGIN
    PERFORM public.sgm_mover_ot_para_dia(campanha,ot1,d4,1);
    RAISE EXCEPTION 'Revisão antiga aceita';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  resultado := public.sgm_mover_ot_para_dia(campanha,ot1,d3,2);
  IF resultado->>'changed' IS DISTINCT FROM 'false' OR resultado->>'route_created' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'Mesmo dia deveria ser neutro: %', resultado;
  END IF;

  -- Destino com roteiro aprovado, fim de semana e data passada são recusados.
  BEGIN
    PERFORM public.sgm_mover_ot_para_dia(campanha,ot1,d2,2);
    RAISE EXCEPTION 'Entrou em roteiro aprovado';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.sgm_mover_ot_para_dia(campanha,ot1,sabado,2);
    RAISE EXCEPTION 'Aceitou fim de semana';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.sgm_mover_ot_para_dia(campanha,ot1,current_date-7,2);
    RAISE EXCEPTION 'Aceitou data passada';
  EXCEPTION WHEN check_violation OR invalid_parameter_value THEN NULL; END;

  -- Reabertura: encarregado e supervisor fora do escopo não podem.
  FOREACH quem IN ARRAY ARRAY['qa.encarregado','qa.supervisor_fora'] LOOP
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting(quem))::text,true);
    BEGIN
      PERFORM public.sgm_reabrir_roteiro(campanha,r2,2,'Ajuste de programação fictício');
      RAISE EXCEPTION 'Reabertura indevida por %', quem;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;

  -- Supervisora no escopo: justificativa curta, revisão antiga, sucesso, repetição.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.supervisora'))::text,true);
  BEGIN
    PERFORM public.sgm_reabrir_roteiro(campanha,r2,2,'curta');
    RAISE EXCEPTION 'Aceitou justificativa curta';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.sgm_reabrir_roteiro(campanha,r2,1,'Ajuste de programação fictício');
    RAISE EXCEPTION 'Aceitou revisão antiga do roteiro';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  resultado := public.sgm_reabrir_roteiro(campanha,r2,2,'Ajuste de programação fictício');
  IF resultado->>'review' IS DISTINCT FROM 'revisar' OR resultado->>'revision' IS DISTINCT FROM '3' THEN
    RAISE EXCEPTION 'Reabertura inesperada: %', resultado;
  END IF;
  BEGIN
    PERFORM public.sgm_reabrir_roteiro(campanha,r2,3,'Ajuste de programação fictício');
    RAISE EXCEPTION 'Reabriu roteiro que não estava aprovado';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- Depois de reaberto, a OT pode entrar no roteiro do dia 2.
  resultado := public.sgm_mover_ot_para_dia(campanha,ot1,d2,2);
  IF resultado->>'changed' IS DISTINCT FROM 'true' OR resultado->>'route_id' IS DISTINCT FROM r2::text
     OR resultado->>'route_created' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'Movimento para roteiro reaberto inesperado: %', resultado;
  END IF;
END;
$checks$;

RESET ROLE;
DO $audit$
DECLARE
  campanha uuid := current_setting('qa.campanha');
  r2 text := current_setting('qa.r2');
BEGIN
  IF (SELECT count(*) FROM public.sgm_operational_events
      WHERE campaign_id=campanha AND entity_kind='ROTEIRO' AND entity_key=r2
        AND action='reabrir_roteiro'
        AND before_state->>'review'='aprovado' AND before_state->>'approved_by' IS NOT NULL
        AND after_state->>'reason'='Ajuste de programação fictício') <> 1 THEN
    RAISE EXCEPTION 'Auditoria da reabertura ausente ou incompleta';
  END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events
      WHERE campaign_id=campanha AND action='criar_roteiro') <> 1 THEN
    RAISE EXCEPTION 'Criação automática do roteiro sem auditoria';
  END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events
      WHERE campaign_id=campanha AND entity_kind='AGENDA' AND action='mover_ot') <> 2 THEN
    RAISE EXCEPTION 'Movimentações sem auditoria';
  END IF;
  -- Funções internas não ficam expostas; anon não executa as RPCs.
  IF has_function_privilege('anon','public.sgm_mover_ot_para_dia(uuid,uuid,date,bigint)','EXECUTE')
     OR has_function_privilege('anon','public.sgm_reabrir_roteiro(uuid,uuid,bigint,text)','EXECUTE') THEN
    RAISE EXCEPTION 'RPC exposta a anon';
  END IF;
  RAISE NOTICE 'sgm_kanban_dia_local: todas as verificações passaram';
END;
$audit$;
ROLLBACK;
