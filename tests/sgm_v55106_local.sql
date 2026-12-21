-- Execute na raiz do projeto, somente em PostgreSQL local. Tudo é revertido ao final.
\set ON_ERROR_STOP on
BEGIN;
DO $fixture$
DECLARE g uuid := gen_random_uuid(); c uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'junior_martins@ufg.br') ON CONFLICT DO NOTHING;
  SELECT id INTO g FROM auth.users WHERE email='junior_martins@ufg.br';
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true) ON CONFLICT (user_id) DO UPDATE SET role='gestor', active=true;
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog,territory_catalog)
  VALUES (c,'v549-base-integral-2026-11-09',3,'{}','[{"site":"Fazenda Tomé Pinto"}]','[]',
    '{"localities":[{"id":"L1","site":"Campus Samambaia","city":"Goiânia - GO","team":"Equipe 2"},{"id":"LF","site":"Fazenda Tomé Pinto","city":"Jaraguá - GO"}],"buildings":[{"id":"B1","name":"ICB 2","locality_id":"L1","block_id":"K1"}],"blocks":[{"id":"K1","number":1,"name":"Bloco 1","team":"Equipe 2"}]}');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance) VALUES
   (c,'F1',0,current_date,'{"id":"F1"}','{}','{"situacao":"UNIDADE_IDENTIFICADA","localidade_id":"LF","building":"Fazenda Tomé Pinto","team":"Sem equipe"}',true),
   (c,'F2',1,current_date,'{"id":"F2"}','{}','{"situacao":"REVISAR_LOCAL","building":"Sala X","team":"Sem equipe"}',true),
   (c,'F3',2,current_date,'{"id":"F3"}','{}','{"situacao":"REVISAR_LOCAL","building":"Sala Y","team":"Sem equipe"}',true);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.g',g::text,true);
END $fixture$;
\i supabase/migrations/20261221150000_sgm_v55106_equipe_localidade.sql
SET LOCAL ROLE authenticated;
DO $t$
DECLARE c uuid := current_setting('qa.c'); r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'),'role','authenticated')::text,true);
  r := public.sgm_corrigir_local_os(c,'F2','LF',null,'Galpão');
  IF r->>'team' <> 'Equipe 1' THEN RAISE EXCEPTION 'Corrigir local na Fazenda: %', r; END IF;
  r := public.sgm_corrigir_local_os(c,'F3','L1','B1',null);
  IF r->>'team' <> 'Equipe 2' THEN RAISE EXCEPTION 'Corrigir local pelo bloco: %', r; END IF;
END $t$;
RESET ROLE;
DO $a$
DECLARE c uuid := current_setting('qa.c');
BEGIN
  IF (SELECT reconciled_location->>'team' FROM public.sgm_orders WHERE campaign_id=c AND os_id='F1') <> 'Equipe 1' THEN RAISE EXCEPTION 'F1 sem equipe'; END IF;
  IF (SELECT l->>'team' FROM public.sgm_campaigns, jsonb_array_elements(territory_catalog->'localities') l WHERE id=c AND l->>'id'='LF') <> 'Equipe 1' THEN RAISE EXCEPTION 'Catálogo'; END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=c AND action IN ('equipe_localidade','atribuir_equipe_localidade')) <> 2 THEN RAISE EXCEPTION 'Auditoria'; END IF;
  RAISE NOTICE 'OK: V55.106 equipe pela localidade';
END $a$;
ROLLBACK;
