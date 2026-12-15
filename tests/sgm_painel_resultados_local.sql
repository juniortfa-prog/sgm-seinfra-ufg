-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.89: perfil Acompanhamento (pedido, aprovação sem escopo), painel agregado só leitura, Acompanhamento não encerra OS.
\set ON_ERROR_STOP on
BEGIN;
DO $fixture$
DECLARE g uuid := gen_random_uuid(); r uuid := gen_random_uuid(); x uuid := gen_random_uuid(); c uuid := gen_random_uuid(); code text := 'qa-painel-'||gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.painel@ufg.br'),(r,'acompanhamento.painel@ufg.br'),(x,'pessoal.painel@gmail.com');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog) VALUES (c,code,4,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance) VALUES
   (c,'P-1',0,current_date-30,'{"id":"P-1","team":"Equipe 1","office":"Elétrica","site":"Campus I","building":"CA A"}','{}','{}',true),
   (c,'P-2',1,current_date-30,'{"id":"P-2","team":"Equipe 1","office":"Elétrica","site":"Campus I","building":"CA A"}','{}','{}',true),
   (c,'P-3',2,current_date-30,'{"id":"P-3","team":"Equipe 2","office":"Hidráulica","site":"Campus II","building":"ICB"}','{}','{}',true),
   (c,'P-4',3,current_date-900,'{"id":"P-4","team":"Equipe 2","office":"Hidráulica","site":"Campus II","building":"ICB"}','{}','{}',false);
  INSERT INTO public.sgm_os_encerramentos(campaign_id,os_id,tipo,motivo,dia,encerrado_por) VALUES (c,'P-1','executada','Feita fora',current_date,g),(c,'P-3','sem_execucao','Duplicada',current_date,g);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.code',code,true),set_config('qa.g',g::text,true),set_config('qa.r',r::text,true),set_config('qa.x',x::text,true);
END $fixture$;
SET LOCAL ROLE authenticated;
DO $t$ DECLARE c uuid := current_setting('qa.c'); code text := current_setting('qa.code'); p jsonb; req uuid; BEGIN
  -- e-mail pessoal não pede Acompanhamento
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.x'))::text,true);
  BEGIN PERFORM public.sgm_solicitar_acesso('Pessoa Externa','acompanhamento',NULL,'{}',NULL); RAISE EXCEPTION 'E-mail pessoal pediu acompanhamento';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- sem perfil, não vê o painel
  BEGIN PERFORM public.sgm_painel_resultados(code); RAISE EXCEPTION 'Sem perfil viu o painel';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- acompanhamento pede e o gestor aprova sem escopo
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.r'))::text,true);
  PERFORM public.sgm_solicitar_acesso('Pro-Acompanhamento Teste','acompanhamento',NULL,'{}','Acompanhar OS');
END $t$;
RESET ROLE;
SELECT set_config('qa.req',(SELECT id::text FROM public.sgm_access_requests WHERE user_id=current_setting('qa.r')::uuid),true) \gset
SET LOCAL ROLE authenticated;
DO $t2$ DECLARE c uuid := current_setting('qa.c'); code text := current_setting('qa.code'); p jsonb; req uuid := current_setting('qa.req'); BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  BEGIN PERFORM public.sgm_decidir_acesso(c,req,'aprovar','acompanhamento','[{"team":"Equipe 1","office":"Elétrica"}]',NULL); RAISE EXCEPTION 'Acompanhamento recebeu escopo';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM public.sgm_decidir_acesso(c,req,'aprovar','acompanhamento','[]',NULL);
  -- acompanhamento vê o painel (só a base operacional: 3 OS)
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.r'))::text,true);
  p := public.sgm_painel_resultados(code);
  IF (p->>'total')::int <> 3 OR (p->>'concluidas')::int <> 1 OR (p->>'canceladas')::int <> 1 OR (p->>'pendentes')::int <> 1 THEN RAISE EXCEPTION 'Totais: %', p; END IF;
  IF jsonb_array_length(p->'por_equipe') <> 2 OR jsonb_array_length(p->'semanas') <> 12 THEN RAISE EXCEPTION 'Agrupamentos: %', p; END IF;
  IF (p->'semanas'->11->>'concluidas')::int <> 2 THEN RAISE EXCEPTION 'Semana atual: %', p->'semanas'; END IF;
  IF p::text ~ 'Feita fora|Duplicada' THEN RAISE EXCEPTION 'Painel expôs motivo'; END IF;
  -- acompanhamento não encerra OS
  BEGIN PERFORM public.sgm_encerrar_os_ficha(c,'P-2','executada','Tentativa do acompanhamento',current_date); RAISE EXCEPTION 'Acompanhamento encerrou';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- gestor também vê
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  p := public.sgm_painel_resultados(code);
END $t2$;
RESET ROLE;
DO $a$ BEGIN
  IF (SELECT role FROM public.sgm_profiles WHERE user_id=current_setting('qa.r')::uuid) <> 'acompanhamento' THEN RAISE EXCEPTION 'Perfil'; END IF;
  IF (SELECT count(*) FROM public.sgm_operational_scopes WHERE user_id=current_setting('qa.r')::uuid) <> 0 THEN RAISE EXCEPTION 'Escopo'; END IF;
  IF (SELECT count(*) FROM public.sgm_access_events WHERE action='painel_resultados' AND actor_user_id=current_setting('qa.r')::uuid) <> 1 THEN RAISE EXCEPTION 'Auditoria do painel'; END IF;
END $a$;
ROLLBACK;
\echo 'OK: painel de resultados (V55.89)'
