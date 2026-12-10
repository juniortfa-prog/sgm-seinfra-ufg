-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.53: encerrar OS pela ficha (gestor/supervisor), bloqueio de OS em OT aberta, lista e reabertura.
\set ON_ERROR_STOP on
BEGIN;
DO $fixture$
DECLARE g uuid := gen_random_uuid(); e uuid := gen_random_uuid(); c uuid := gen_random_uuid(); ot uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.enc@ufg.br'),(e,'e.enc@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(e,'encarregado',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog)
    VALUES (c,'qa-encerrar-'||gen_random_uuid(),2,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance)
    VALUES (c,'E-1',0,current_date-30,'{"id":"E-1"}','{}','{}',true),(c,'E-2',1,current_date-30,'{"id":"E-2"}','{}','{}',true);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by) VALUES (ot,c,'Equipe 1','Elétrica','CA','OT x','programada',g);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by) VALUES (c,'E-2',ot,g);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.g',g::text,true),set_config('qa.e',e::text,true);
END $fixture$;
SET LOCAL ROLE authenticated;
DO $t$ DECLARE c uuid := current_setting('qa.c'); r jsonb; hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.e'))::text,true);
  BEGIN PERFORM public.sgm_encerrar_os_ficha(c,'E-1','sem_execucao','Duplicada da 1000',hoje); RAISE EXCEPTION 'Encarregado encerrou';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF jsonb_array_length(public.sgm_listar_os_encerradas(c)) <> 0 THEN RAISE EXCEPTION 'Lista nao vazia'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  BEGIN PERFORM public.sgm_encerrar_os_ficha(c,'E-1','sem_execucao','x',hoje); RAISE EXCEPTION 'Motivo curto aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_encerrar_os_ficha(c,'E-2','sem_execucao','Duplicada da 1000',hoje); RAISE EXCEPTION 'OS em OT aberta encerrada';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.sgm_encerrar_os_ficha(c,'E-1','sem_execucao','Duplicada da 1000',hoje+1); RAISE EXCEPTION 'Data futura aceita';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.sgm_encerrar_os_ficha(c,'E-1','sem_execucao','Dados confusos, nao sera feita',hoje);
  BEGIN PERFORM public.sgm_encerrar_os_ficha(c,'E-1','executada','Outra vez aqui',hoje); RAISE EXCEPTION 'Encerrou duas vezes';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  r := public.sgm_listar_os_encerradas(c);
  IF jsonb_array_length(r) <> 1 OR r->0->>'tipo' <> 'sem_execucao' THEN RAISE EXCEPTION 'Lista: %', r; END IF;
  PERFORM public.sgm_reabrir_os_ficha(c,'E-1','Encerrada por engano');
  IF jsonb_array_length(public.sgm_listar_os_encerradas(c)) <> 0 THEN RAISE EXCEPTION 'Nao reabriu'; END IF;
  BEGIN PERFORM 1 FROM public.sgm_os_encerramentos LIMIT 1; RAISE EXCEPTION 'Tabela aberta';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $t$;
RESET ROLE;
DO $a$ BEGIN
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=current_setting('qa.c')::uuid AND action IN ('encerrar_os_ficha','reabrir_os_ficha')) <> 2 THEN RAISE EXCEPTION 'Auditoria'; END IF;
END $a$;
ROLLBACK;
\echo 'OK: encerrar OS pela ficha (V55.53)'
