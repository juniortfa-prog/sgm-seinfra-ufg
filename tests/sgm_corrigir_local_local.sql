-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.51: "Corrigir local / edifício" grava no banco (gestor/supervisor), preserva o texto original.
\set ON_ERROR_STOP on
BEGIN;
DO $fixture$
DECLARE g uuid := gen_random_uuid(); e uuid := gen_random_uuid(); c uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.local@ufg.br'),(e,'e.local@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(e,'encarregado',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog,territory_catalog)
    VALUES (c,'qa-local-'||gen_random_uuid(),1,'{}','[{"site":"Campus II - Samambaia","city":"Goiânia - GO","team":"Equipe 2"}]','[]',
      '{"localities":[{"id":"LOC-02","name":"Campus II - Samambaia","site":"Campus II - Samambaia"},{"id":"LOC-16","name":"Local a definir","site":"Local da OS — campus a definir"}],
        "blocks":[{"id":"b02"}],"buildings":[{"id":"77","name":"Centro de Aulas D","block_id":"b02","locality_id":"LOC-02"}]}');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance)
    VALUES (c,'L-1',0,current_date-5,'{"id":"L-1","local":"Sala da Direção"}','{}',
      '{"situacao":"REVISAR_LOCAL","localidade_id":"LOC-16","building":"Sala da Direção","team":"Sem equipe","edificio_id_catalogo":null,"area_id":null,"edificio_na_fonte":"Sala da Direção"}',true);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.g',g::text,true),set_config('qa.e',e::text,true);
END $fixture$;
SET LOCAL ROLE authenticated;
DO $t$ DECLARE c uuid := current_setting('qa.c'); r jsonb; BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.e'))::text,true);
  BEGIN PERFORM public.sgm_corrigir_local_os(c,'L-1','LOC-02',null,null); RAISE EXCEPTION 'Encarregado corrigiu';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  BEGIN PERFORM public.sgm_corrigir_local_os(c,'L-1','LOC-99',null,null); RAISE EXCEPTION 'Campus invalido aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_corrigir_local_os(c,'L-1','LOC-16','77',null); RAISE EXCEPTION 'Edificio de outro campus aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.sgm_corrigir_local_os(c,'L-1','LOC-02',null,null);
  IF r->>'team' <> 'Equipe 2' OR (r->>'confirmado')::boolean THEN RAISE EXCEPTION 'So campus: %', r; END IF;
  r := public.sgm_corrigir_local_os(c,'L-1','LOC-02','77',null);
  IF r->>'building' <> 'Centro de Aulas D' OR NOT (r->>'confirmado')::boolean THEN RAISE EXCEPTION 'Com edificio: %', r; END IF;
END $t$;
RESET ROLE;
DO $a$ DECLARE c uuid := current_setting('qa.c'); l jsonb; BEGIN
  SELECT reconciled_location INTO l FROM public.sgm_orders WHERE campaign_id=c AND os_id='L-1';
  IF l->>'situacao' <> 'CATALOGO_CONFIRMADO' OR l->>'edificio_id_catalogo' <> '77' OR l->>'area_id' <> 'b02' OR l->>'edificio_na_fonte' <> 'Sala da Direção' THEN RAISE EXCEPTION 'Localizacao: %', l; END IF;
  IF (SELECT original_os->>'local' FROM public.sgm_orders WHERE campaign_id=c AND os_id='L-1') <> 'Sala da Direção' THEN RAISE EXCEPTION 'Original alterado'; END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=c AND action='corrigir_local_os') <> 2 THEN RAISE EXCEPTION 'Auditoria'; END IF;
END $a$;
ROLLBACK;
\echo 'OK: corrigir local da OS (V55.51)'
