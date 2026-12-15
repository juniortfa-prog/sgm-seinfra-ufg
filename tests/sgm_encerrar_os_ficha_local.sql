-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.53/V55.84: encerrar OS pela ficha (gestor/supervisor), inclusive OS em OT aberta
-- (sai da OT; OT vazia é cancelada; OT com outras OS continua), lista e reabertura.
\set ON_ERROR_STOP on
BEGIN;
DO $fixture$
DECLARE g uuid := gen_random_uuid(); e uuid := gen_random_uuid(); c uuid := gen_random_uuid(); ot uuid := gen_random_uuid(); ot2 uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.enc@ufg.br'),(e,'e.enc@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(e,'encarregado',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog)
    VALUES (c,'qa-encerrar-'||gen_random_uuid(),5,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance)
    VALUES (c,'E-1',0,current_date-30,'{"id":"E-1"}','{}','{}',true),(c,'E-2',1,current_date-30,'{"id":"E-2"}','{}','{}',true),
           (c,'E-3',2,current_date-30,'{"id":"E-3"}','{}','{}',true),(c,'E-4',3,current_date-30,'{"id":"E-4"}','{}','{}',true),(c,'E-5',4,current_date-30,'{"id":"E-5"}','{}','{}',true);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by) VALUES (ot,c,'Equipe 1','Elétrica','CA','OT x','programada',g);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by) VALUES (ot2,c,'Equipe 1','Elétrica','CA','OT y','programada',g);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by) VALUES (c,'E-2',ot,g),(c,'E-3',ot2,g),(c,'E-4',ot2,g),(c,'E-5',ot2,g);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.g',g::text,true),set_config('qa.e',e::text,true),set_config('qa.ot',ot::text,true),set_config('qa.ot2',ot2::text,true);
END $fixture$;
SET LOCAL ROLE authenticated;
DO $t$ DECLARE c uuid := current_setting('qa.c'); r jsonb; hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.e'))::text,true);
  -- V55.88: encarregado (e qualquer perfil ativo) também encerra.
  r := public.sgm_encerrar_os_ficha(c,'E-4','sem_execucao','Duplicada da 1000',hoje);
  IF jsonb_array_length(public.sgm_listar_os_encerradas(c)) <> 1 THEN RAISE EXCEPTION 'Lista apos encarregado'; END IF;
  BEGIN PERFORM public.sgm_reabrir_os_ficha(c,'E-4','Encerrada por engano'); RAISE EXCEPTION 'Encarregado reabriu';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  BEGIN PERFORM public.sgm_encerrar_os_ficha(c,'E-1','sem_execucao','x',hoje); RAISE EXCEPTION 'Motivo curto aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- V55.84: OS em OT aberta pode ser encerrada; a OT que fica vazia é cancelada.
  r := public.sgm_encerrar_os_ficha(c,'E-2','executada','Feita pela equipe fora do roteiro',hoje);
  IF jsonb_array_length(r->'ots') <> 1 OR (r->'ots'->0->>'cancelada')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'OT vazia nao cancelada: %', r; END IF;
  r := public.sgm_encerrar_os_ficha(c,'E-3','sem_execucao','Duplicada da 2000',hoje);
  -- A OT y ainda tem a E-5, então continua.
  IF (r->'ots'->0->>'cancelada')::boolean IS NOT FALSE THEN RAISE EXCEPTION 'OT com outra OS cancelada: %', r; END IF;
  BEGIN PERFORM public.sgm_encerrar_os_ficha(c,'E-1','sem_execucao','Duplicada da 1000',hoje+1); RAISE EXCEPTION 'Data futura aceita';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.sgm_encerrar_os_ficha(c,'E-1','sem_execucao','Dados confusos, nao sera feita',hoje);
  BEGIN PERFORM public.sgm_encerrar_os_ficha(c,'E-1','executada','Outra vez aqui',hoje); RAISE EXCEPTION 'Encerrou duas vezes';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  r := public.sgm_listar_os_encerradas(c);
  IF jsonb_array_length(r) <> 4 THEN RAISE EXCEPTION 'Lista: %', r; END IF;
  PERFORM public.sgm_reabrir_os_ficha(c,'E-1','Encerrada por engano');
  IF jsonb_array_length(public.sgm_listar_os_encerradas(c)) <> 3 THEN RAISE EXCEPTION 'Nao reabriu'; END IF;
  BEGIN PERFORM 1 FROM public.sgm_os_encerramentos LIMIT 1; RAISE EXCEPTION 'Tabela aberta';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $t$;
RESET ROLE;
DO $a$ BEGIN
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=current_setting('qa.c')::uuid AND action IN ('encerrar_os_ficha','reabrir_os_ficha')) <> 5 THEN RAISE EXCEPTION 'Auditoria'; END IF;
  IF (SELECT state FROM public.sgm_work_orders WHERE id=current_setting('qa.ot')::uuid) <> 'cancelada' THEN RAISE EXCEPTION 'OT x nao cancelada'; END IF;
  IF (SELECT state FROM public.sgm_work_orders WHERE id=current_setting('qa.ot2')::uuid) <> 'programada' THEN RAISE EXCEPTION 'OT y mudou de estado'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sgm_work_order_orders WHERE os_id='E-5' AND work_order_id=current_setting('qa.ot2')::uuid) THEN RAISE EXCEPTION 'E-5 saiu da OT'; END IF;
  IF EXISTS (SELECT 1 FROM public.sgm_work_order_orders WHERE os_id IN ('E-2','E-3') AND campaign_id=current_setting('qa.c')::uuid) THEN RAISE EXCEPTION 'Vinculo ficou'; END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=current_setting('qa.c')::uuid AND action='desvincular_os') <> 3 THEN RAISE EXCEPTION 'Auditoria vinculo'; END IF;
  IF (SELECT encerrado_por FROM public.sgm_os_encerramentos WHERE os_id='E-4' AND campaign_id=current_setting('qa.c')::uuid) <> current_setting('qa.e')::uuid THEN RAISE EXCEPTION 'Autor do encerramento'; END IF;
END $a$;
ROLLBACK;
\echo 'OK: encerrar OS pela ficha (V55.53 + V55.84 + V55.88)'
