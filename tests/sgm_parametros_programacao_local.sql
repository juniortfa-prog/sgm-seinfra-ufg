-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre: data de início (leitura por perfil, alteração só do gestor, dia útil,
-- revisão otimista, auditoria), os_ids na programação e OT sem roteiro por escopo.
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
  ot_rota uuid := gen_random_uuid();
  ot_livre uuid := gen_random_uuid();
  ot_concluida uuid := gen_random_uuid();
  rota uuid := gen_random_uuid();
  dia date := current_date + 1;
BEGIN
  WHILE extract(isodow FROM dia) > 5 LOOP dia := dia + 1; END LOOP;
  INSERT INTO auth.users(id) VALUES (gestor),(supervisora),(supervisor_fora),(encarregado);
  INSERT INTO public.sgm_profiles(user_id,role,active) VALUES
    (gestor,'gestor',true),(supervisora,'supervisor',true),
    (supervisor_fora,'supervisor',true),(encarregado,'encarregado',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog)
    VALUES (campanha,'qa-parametros-'||campanha,4,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,
      prepared_classification,reconciled_location,in_v549_24m_balance)
    SELECT campanha,os_id,ord-1,current_date,jsonb_build_object('id',os_id),'{}','{}',false
    FROM unnest(ARRAY['QA-P1','QA-P2','QA-P3','QA-P4']) WITH ORDINALITY AS os(os_id,ord);
  INSERT INTO public.sgm_operational_scopes(campaign_id,user_id,team,office,valid_from,assigned_by) VALUES
    (campanha,supervisora,'Equipe 1','Eletrica',current_date,gestor),
    (campanha,encarregado,'Equipe 1','Eletrica',current_date,gestor),
    (campanha,supervisor_fora,'Equipe 2','Hidraulica',current_date,gestor);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by) VALUES
    (ot_rota,campanha,'Equipe 1','Eletrica','Prédio A','OT no roteiro','programada',gestor),
    (ot_livre,campanha,'Equipe 1','Eletrica','Prédio B','OT sem roteiro','rascunho',gestor),
    (ot_concluida,campanha,'Equipe 1','Eletrica','Prédio C','OT concluída','concluida',gestor);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by) VALUES
    (campanha,'QA-P2',ot_rota,gestor),(campanha,'QA-P1',ot_rota,gestor),
    (campanha,'QA-P3',ot_livre,gestor),(campanha,'QA-P4',ot_concluida,gestor);
  INSERT INTO public.sgm_routes(id,campaign_id,planned_for,team,office,review,created_by) VALUES
    (rota,campanha,dia,'Equipe 1','Eletrica','rascunho',gestor);
  INSERT INTO public.sgm_route_items(campaign_id,work_order_id,route_id,sequence,placed_by) VALUES
    (campanha,ot_rota,rota,1,gestor);
  PERFORM set_config('qa.campanha',campanha::text,true),
    set_config('qa.gestor',gestor::text,true),set_config('qa.supervisora',supervisora::text,true),
    set_config('qa.supervisor_fora',supervisor_fora::text,true),
    set_config('qa.encarregado',encarregado::text,true),
    set_config('qa.ot_livre',ot_livre::text,true),set_config('qa.dia',dia::text,true);
END;
$fixture$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE
  campanha uuid := current_setting('qa.campanha');
  dia date := current_setting('qa.dia');
  r jsonb;
  quem text;
BEGIN
  -- Sem sessão: recusado.
  PERFORM set_config('request.jwt.claims','',true);
  BEGIN
    PERFORM public.sgm_consultar_parametros(campanha);
    RAISE EXCEPTION 'Leitura sem sessão aceita';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Campanha nova: sem data definida (revisão 0); gestor pode editar.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.gestor'))::text,true);
  r := public.sgm_consultar_parametros(campanha);
  IF r->>'revision' <> '0' OR r->'service_start' <> 'null'::jsonb OR r->>'can_edit' <> 'true' THEN
    RAISE EXCEPTION 'Leitura inicial inesperada: %', r;
  END IF;

  -- Validações: sábado, fora do intervalo, revisão errada.
  BEGIN
    PERFORM public.sgm_definir_inicio_servico(campanha,DATE '2026-12-05',true,0);
    RAISE EXCEPTION 'Aceitou sábado';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.sgm_definir_inicio_servico(campanha,DATE '2031-01-06',true,0);
    RAISE EXCEPTION 'Aceitou data fora do intervalo';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.sgm_definir_inicio_servico(campanha,DATE '2026-12-07',true,5);
    RAISE EXCEPTION 'Aceitou revisão inexistente';
  EXCEPTION WHEN serialization_failure THEN NULL; END;

  -- Primeira definição, repetição neutra, alteração com revisão.
  r := public.sgm_definir_inicio_servico(campanha,DATE '2026-12-07',true,0);
  IF r->>'revision' <> '1' OR r->>'changed' <> 'true' THEN RAISE EXCEPTION 'Definição: %', r; END IF;
  r := public.sgm_definir_inicio_servico(campanha,DATE '2026-12-07',true,1);
  IF r->>'revision' <> '1' OR r->>'changed' <> 'false' THEN RAISE EXCEPTION 'Repetição: %', r; END IF;
  BEGIN
    PERFORM public.sgm_definir_inicio_servico(campanha,DATE '2026-12-08',true,0);
    RAISE EXCEPTION 'Aceitou revisão desatualizada';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  r := public.sgm_definir_inicio_servico(campanha,DATE '2026-12-14',false,1);
  IF r->>'revision' <> '2' OR r->>'service_start' <> '2026-12-14' OR r->>'start_confirmed' <> 'false' THEN
    RAISE EXCEPTION 'Alteração: %', r;
  END IF;

  -- Outros perfis leem, mas não alteram.
  FOREACH quem IN ARRAY ARRAY['qa.supervisora','qa.encarregado'] LOOP
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting(quem))::text,true);
    r := public.sgm_consultar_parametros(campanha);
    IF r->>'service_start' <> '2026-12-14' OR r->>'can_edit' <> 'false' THEN
      RAISE EXCEPTION 'Leitura por % inesperada: %', quem, r;
    END IF;
    BEGIN
      PERFORM public.sgm_definir_inicio_servico(campanha,DATE '2026-12-07',true,2);
      RAISE EXCEPTION 'Alteração indevida por %', quem;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;

  -- Programação devolve o vínculo oficial OT -> OS, ordenado.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.gestor'))::text,true);
  r := public.sgm_consultar_programacao(campanha,dia,dia);
  IF r#>'{routes,0,items,0,os_ids}' <> '["QA-P1","QA-P2"]'::jsonb
     OR r#>>'{routes,0,items,0,os_count}' <> '2' THEN
    RAISE EXCEPTION 'os_ids ausente ou divergente: %', r;
  END IF;

  -- OT sem roteiro: gestor e escopo veem a OT livre; concluída e roteirizada ficam fora.
  FOREACH quem IN ARRAY ARRAY['qa.gestor','qa.supervisora','qa.encarregado'] LOOP
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting(quem))::text,true);
    r := public.sgm_consultar_ot_sem_roteiro(campanha);
    IF r->>'count' <> '1' OR r#>>'{items,0,work_order_id}' <> current_setting('qa.ot_livre')
       OR r#>'{items,0,os_ids}' <> '["QA-P3"]'::jsonb THEN
      RAISE EXCEPTION 'OT sem roteiro para % inesperada: %', quem, r;
    END IF;
  END LOOP;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.supervisor_fora'))::text,true);
  r := public.sgm_consultar_ot_sem_roteiro(campanha);
  IF r->>'count' <> '0' THEN RAISE EXCEPTION 'Supervisor fora do escopo viu OT: %', r; END IF;
END;
$checks$;

RESET ROLE;
DO $audit$
DECLARE
  campanha uuid := current_setting('qa.campanha');
BEGIN
  IF (SELECT count(*) FROM public.sgm_operational_events
       WHERE campaign_id=campanha AND entity_kind='AGENDA'
         AND action='definir_inicio_servico') <> 2 THEN
    RAISE EXCEPTION 'Auditoria da data de início deveria ter 2 eventos';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sgm_operational_events
       WHERE campaign_id=campanha AND action='definir_inicio_servico'
         AND before_state->>'service_start'='2026-12-07'
         AND after_state->>'service_start'='2026-12-14') THEN
    RAISE EXCEPTION 'Auditoria sem valor anterior e posterior';
  END IF;
  IF has_table_privilege('authenticated','public.sgm_campaign_settings','SELECT')
     OR has_table_privilege('anon','public.sgm_campaign_settings','SELECT')
     OR has_function_privilege('anon','public.sgm_consultar_parametros(uuid)','EXECUTE')
     OR has_function_privilege('anon','public.sgm_definir_inicio_servico(uuid,date,boolean,bigint)','EXECUTE')
     OR has_function_privilege('anon','public.sgm_consultar_ot_sem_roteiro(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Parâmetro ou RPC exposto indevidamente';
  END IF;
  RAISE NOTICE 'sgm_parametros_programacao_local: todas as verificações passaram';
END;
$audit$;
ROLLBACK;
