-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.34: cadastro de OS nova (perfis, escopo do encarregado, validações,
-- numeração SGM-AAAA-NNNN, posição após a base histórica, hierarquia, auditoria
-- e uso da OS nova numa OT pelo fluxo normal).
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $fixture$
DECLARE
  g uuid := gen_random_uuid(); sup uuid := gen_random_uuid(); enc uuid := gen_random_uuid();
  sec uuid := gen_random_uuid(); col uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.os@ufg.br'),(sup,'s.os@ufg.br'),(enc,'e.os@ufg.br'),(sec,'sec.os@ufg.br'),(col,'c.os@gmail.com');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(sup,'supervisor',true),(enc,'encarregado',true),(sec,'secretaria_os',true),(col,'colaborador',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog,territory_catalog)
    VALUES (c,'qa-cadastro-'||gen_random_uuid(),2,'{}','[]','[]',
      '{"localities":[{"id":"loc-1","name":"Campus I","site":"Campus I - Colemar","city":"Goiânia - GO","team":"Equipe 1"},
                      {"id":"loc-2","name":"Campus II","site":"Campus II - Samambaia","city":"Goiânia - GO","team":"Equipe 2"}],
        "blocks":[{"id":"b-1","number":1,"name":"Bloco 1","team":"Equipe 2"}],
        "buildings":[{"id":"10","name":"Centro de Aulas D","locality_id":"loc-2","block_id":"b-1"},
                     {"id":"11","name":"Reitoria","locality_id":"loc-1","block_id":null}]}');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance)
    VALUES (c,'M-1',0,hoje-400,'{"id":"M-1"}','{}','{}',true),(c,'M-2',1,hoje-300,'{"id":"M-2"}','{}','{}',true);
  INSERT INTO public.sgm_operational_scopes(campaign_id,user_id,team,office,valid_from,assigned_by)
    VALUES (c,enc,'Equipe 2','Hidráulica',hoje-1,g);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.g',g::text,true),set_config('qa.sup',sup::text,true),
    set_config('qa.enc',enc::text,true),set_config('qa.sec',sec::text,true),set_config('qa.col',col::text,true);
END $fixture$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE c uuid := current_setting('qa.c'); r jsonb; n int; hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  ano text := to_char(hoje,'YYYY'); ok jsonb;
BEGIN
  ok := jsonb_build_object('building_id','10','office','Hidráulica','requester','Coordenação do CA D',
    'local','Sanitário masculino, 1º andar','description','Vaso sanitário entupido, sem uso','opened_on',hoje);

  -- Colaborador não cadastra; base direta também não é gravável.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.col'))::text,true);
  BEGIN PERFORM public.sgm_cadastrar_os(c, ok); RAISE EXCEPTION 'Colaborador cadastrou';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Secretaria: cadastra (primeira OS, edificação estratégica => H1).
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.sec'))::text,true);
  BEGIN INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance)
    VALUES (c,'X',9,hoje,'{"id":"X"}','{}','{}',false); RAISE EXCEPTION 'INSERT direto aceito';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  r := public.sgm_cadastrar_os(c, ok);
  IF r->>'os_id' <> 'SGM-'||ano||'-0001' OR r->>'team' <> 'Equipe 2' OR r->>'hierarchy' <> 'H1'
     OR r->>'site' <> 'Campus II - Samambaia' THEN RAISE EXCEPTION 'Cadastro 1: %', r; END IF;

  -- Validações.
  BEGIN PERFORM public.sgm_cadastrar_os(c, ok || '{"office":"Óptica"}'); RAISE EXCEPTION 'Oficina inválida aceita';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_cadastrar_os(c, ok || '{"description":"curta"}'); RAISE EXCEPTION 'Descrição curta aceita';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_cadastrar_os(c, ok || '{"building_id":"999"}'); RAISE EXCEPTION 'Edificação inexistente aceita';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_cadastrar_os(c, ok || jsonb_build_object('opened_on',hoje+1)); RAISE EXCEPTION 'Data futura aceita';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_cadastrar_os(c, ok || '{"emergency":"Qualquer coisa"}'); RAISE EXCEPTION 'Emergência inválida aceita';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_cadastrar_os(c, ok || '{"requester":""}'); RAISE EXCEPTION 'Sem solicitante aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  -- Encarregado: dentro do escopo (Equipe 2 · Hidráulica) sim; fora (Reitoria = Equipe 1) não.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.enc'))::text,true);
  r := public.sgm_cadastrar_os(c, ok || '{"local":""}');
  IF r->>'os_id' <> 'SGM-'||ano||'-0002' THEN RAISE EXCEPTION 'Cadastro encarregado: %', r; END IF;
  BEGIN PERFORM public.sgm_cadastrar_os(c, ok || '{"building_id":"11"}'); RAISE EXCEPTION 'Encarregado fora do escopo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Supervisor: qualquer equipe; emergência fora de edificação estratégica => H2, prioridade Alta.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.sup'))::text,true);
  r := public.sgm_cadastrar_os(c, ok || '{"building_id":"11","office":"Elétrica","emergency":"Energia elétrica / risco elétrico"}');
  IF r->>'os_id' <> 'SGM-'||ano||'-0003' OR r->>'team' <> 'Equipe 1' OR r->>'hierarchy' <> 'H2' THEN RAISE EXCEPTION 'Cadastro supervisor: %', r; END IF;

  -- A OS nova é lida como as demais, depois da base histórica, com os três objetos completos.
  SELECT count(*) INTO n FROM public.sgm_orders WHERE campaign_id=c AND source_position >= 2 AND NOT in_v549_24m_balance;
  IF n <> 3 THEN RAISE EXCEPTION 'OS novas lidas: %', n; END IF;
  SELECT count(*) INTO n FROM public.sgm_orders WHERE campaign_id=c AND os_id='SGM-'||ano||'-0003'
     AND source_position=4 AND original_os->>'div'='Predial' AND original_os->>'priority'='Alta'
     AND original_os->>'local'='Sanitário masculino, 1º andar' AND (original_os->>'sgmNova')::boolean
     AND prepared_classification->>'emergencyLabel'='Energia elétrica / risco elétrico'
     AND reconciled_location->>'situacao'='CATALOGO_CONFIRMADO' AND reconciled_location->>'localidade_id'='loc-1';
  IF n <> 1 THEN RAISE EXCEPTION 'Objetos da OS nova incompletos'; END IF;
  SELECT count(*) INTO n FROM public.sgm_orders WHERE campaign_id=c AND os_id='SGM-'||ano||'-0002' AND original_os->>'local'='Centro de Aulas D';
  IF n <> 1 THEN RAISE EXCEPTION 'Local vazio deveria usar a edificação'; END IF;

  -- Lista de OS cadastradas (mais recente primeiro) e bloqueio do colaborador.
  r := public.sgm_listar_os_cadastradas(c);
  IF jsonb_array_length(r) <> 3 OR r->0->>'os_id' <> 'SGM-'||ano||'-0003' OR r->2->>'registered_by' <> 'sec.os' THEN
    RAISE EXCEPTION 'Lista: %', r; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.col'))::text,true);
  BEGIN PERFORM public.sgm_listar_os_cadastradas(c); RAISE EXCEPTION 'Colaborador listou';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $checks$;

RESET ROLE;
DO $audit$
DECLARE c uuid := current_setting('qa.c'); n int; ot uuid; ano text := to_char((now() AT TIME ZONE 'America/Sao_Paulo')::date,'YYYY');
BEGIN
  SELECT count(*) INTO n FROM public.sgm_operational_events WHERE campaign_id=c AND action='cadastrar_os';
  IF n <> 3 THEN RAISE EXCEPTION 'Auditoria: %', n; END IF;
  SELECT count(*) INTO n FROM public.sgm_order_registrations WHERE campaign_id=c;
  IF n <> 3 THEN RAISE EXCEPTION 'Registros: %', n; END IF;
  -- A OS nova pode ser vinculada a uma OT normalmente (FK em sgm_orders).
  INSERT INTO public.sgm_work_orders(campaign_id,team,office,location_label,title,state,created_by)
    VALUES (c,'Equipe 2','Hidráulica','Centro de Aulas D','OT com OS nova','rascunho',current_setting('qa.g')::uuid) RETURNING id INTO ot;
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by)
    VALUES (c,'SGM-'||ano||'-0001',ot,current_setting('qa.g')::uuid);
END $audit$;

ROLLBACK;
\echo 'OK: cadastro de OS nova (V55.34)'
