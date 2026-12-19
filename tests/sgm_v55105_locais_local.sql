-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $fixture$
DECLARE g uuid := gen_random_uuid(); enc uuid := gen_random_uuid(); c uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.loc105@ufg.br'),(enc,'enc.loc105@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(enc,'encarregado',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog,territory_catalog)
  VALUES (c,'qa-loc105-'||gen_random_uuid(),5,'{}','[{"site":"Campus Samambaia","team":"Equipe 2"}]','[]',
    '{"localities":[{"id":"L1","site":"Campus Samambaia","city":"Goiânia - GO"}],"buildings":[{"id":"B1","name":"Centro de Aulas Aroeira","locality_id":"L1","block_id":null}],"blocks":[]}');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance) VALUES
   (c,'A1',0,current_date,'{"id":"A1"}','{}','{"situacao":"REVISAR_LOCAL","localidade_id":"L1","building":"centro de aulas AROEIRA"}',true),
   (c,'A2',1,current_date,'{"id":"A2"}','{}','{"situacao":"REVISAR_LOCAL","localidade_id":"L1","building":"Almoxarifado"}',true),
   (c,'A3',2,current_date,'{"id":"A3"}','{}','{"situacao":"REVISAR_LOCAL","building":"Bloco X"}',true),
   (c,'A4',3,current_date,'{"id":"A4"}','{}','{"situacao":"CATALOGO_CONFIRMADO","localidade_id":"L1","edificio_id_catalogo":"B1"}',true),
   (c,'A5',4,current_date,'{"id":"A5"}','{}','{"situacao":"REVISAR_LOCAL","localidade_id":"L1"}',true);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.g',g::text,true),set_config('qa.enc',enc::text,true);
END $fixture$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE c uuid := current_setting('qa.c'); r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.enc'),'role','authenticated')::text,true);
  BEGIN PERFORM public.sgm_aceitar_locais_sugeridos(c,'[{"os_id":"A1","texto":"x"}]'); RAISE EXCEPTION 'Encarregado aceitou';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'),'role','authenticated')::text,true);
  r := public.sgm_aceitar_locais_sugeridos(c,'[{"os_id":"A1","texto":"Centro de aulas Aroeira"},{"os_id":"A2","texto":"Almoxarifado"},{"os_id":"A3","texto":"Bloco X"},{"os_id":"A4","texto":"Centro de Aulas Aroeira"},{"os_id":"A5","texto":"Prédio a definir"},{"os_id":"ZZ","texto":"Nada"}]');
  IF (r->>'aceitas')::int <> 2 OR (r->>'catalogo')::int <> 1 OR (r->>'ignoradas')::int <> 4 THEN RAISE EXCEPTION 'Resultado: %', r; END IF;
END $t$;
RESET ROLE;
DO $audit$
DECLARE c uuid := current_setting('qa.c');
BEGIN
  IF (SELECT reconciled_location->>'situacao' FROM public.sgm_orders WHERE campaign_id=c AND os_id='A1') <> 'CATALOGO_CONFIRMADO'
     OR (SELECT reconciled_location->>'edificio_id_catalogo' FROM public.sgm_orders WHERE campaign_id=c AND os_id='A1') <> 'B1' THEN RAISE EXCEPTION 'A1'; END IF;
  IF (SELECT reconciled_location->>'situacao' FROM public.sgm_orders WHERE campaign_id=c AND os_id='A2') <> 'UNIDADE_IDENTIFICADA'
     OR (SELECT reconciled_location->>'team' FROM public.sgm_orders WHERE campaign_id=c AND os_id='A2') <> 'Equipe 2' THEN RAISE EXCEPTION 'A2'; END IF;
  IF (SELECT reconciled_location->>'situacao' FROM public.sgm_orders WHERE campaign_id=c AND os_id='A3') <> 'REVISAR_LOCAL' THEN RAISE EXCEPTION 'A3 sem campus mudou'; END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=c AND action='aceitar_local_sugerido' AND before_state IS NOT NULL) <> 2 THEN RAISE EXCEPTION 'Auditoria'; END IF;
  RAISE NOTICE 'OK: aceitar locais sugeridos (V55.105)';
END $audit$;
ROLLBACK;
