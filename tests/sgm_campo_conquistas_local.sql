-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.91: cartão de concluídas na tela de campo (só contagens; colaborador vê a sua equipe/oficina).
\set ON_ERROR_STOP on
BEGIN;
DO $fixture$
DECLARE g uuid := gen_random_uuid(); k uuid := gen_random_uuid(); x uuid := gen_random_uuid(); c uuid := gen_random_uuid(); code text := 'qa-conq-'||gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.conq@ufg.br'),(k,'colab.conq@ufg.br'),(x,'semperfil.conq@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(k,'colaborador',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog) VALUES (c,code,5,'{}','[]','[]');
  INSERT INTO public.sgm_operational_scopes(campaign_id,user_id,team,office,assigned_by) VALUES (c,k,'Equipe 1','Elétrica',g);
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance) VALUES
   (c,'C-1',0,current_date-30,'{"id":"C-1","team":"Equipe 1","office":"Elétrica"}','{}','{}',true),
   (c,'C-2',1,current_date-30,'{"id":"C-2","team":"Equipe 1","office":"Hidráulica"}','{}','{}',true),
   (c,'C-3',2,current_date-30,'{"id":"C-3","team":"Equipe 2","office":"Elétrica"}','{}','{}',true),
   (c,'C-4',3,current_date-30,'{"id":"C-4","team":"Equipe 1","office":"Elétrica"}','{}','{}',true),
   (c,'C-5',4,current_date-900,'{"id":"C-5","team":"Equipe 1","office":"Elétrica"}','{}','{}',false);
  INSERT INTO public.sgm_os_encerramentos(campaign_id,os_id,tipo,motivo,dia,encerrado_por) VALUES
   (c,'C-1','executada','Feita hoje',current_date,g),
   (c,'C-2','executada','Feita semana passada',date_trunc('week',current_date)::date-3,g),
   (c,'C-3','sem_execucao','Duplicada',current_date,g),
   (c,'C-5','executada','Fora da base',current_date,g);
  PERFORM set_config('qa.code',code,true),set_config('qa.g',g::text,true),set_config('qa.k',k::text,true),set_config('qa.x',x::text,true);
END $fixture$;
SET LOCAL ROLE authenticated;
DO $t$ DECLARE code text := current_setting('qa.code'); p jsonb; BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.x'))::text,true);
  BEGIN PERFORM public.sgm_campo_conquistas(code); RAISE EXCEPTION 'Sem perfil viu as conquistas';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.k'))::text,true);
  p := public.sgm_campo_conquistas(code);
  IF (p->>'concluidas')::int <> 3 OR (p->>'total')::int <> 4 THEN RAISE EXCEPTION 'Totais: %', p; END IF;
  IF (p->>'semana_atual')::int <> 2 OR (p->>'semana_passada')::int <> 1 THEN RAISE EXCEPTION 'Semanas: %', p; END IF;
  IF jsonb_array_length(p->'escopos') <> 1 OR (p->'escopos'->0->>'concluidas')::int <> 1 OR (p->'escopos'->0->>'equipe_concluidas')::int <> 2 THEN RAISE EXCEPTION 'Escopo: %', p; END IF;
  IF p::text ~ '(Feita|Duplicada|motivo|conq@)' THEN RAISE EXCEPTION 'Vazou detalhe: %', p; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  p := public.sgm_campo_conquistas(code);
  IF (p->>'concluidas')::int <> 3 OR jsonb_array_length(p->'escopos') <> 0 THEN RAISE EXCEPTION 'Gestor: %', p; END IF;
  RAISE NOTICE 'OK: conquistas da tela de campo (V55.91)';
END $t$;
ROLLBACK;
