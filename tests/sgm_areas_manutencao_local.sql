-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.40: áreas de manutenção (pré-cadastro, lista, cadastro e alteração de prédio,
-- revisão otimista, fora da ronda, auditoria) e OS nova em prédio novo (AE-n),
-- com a equipe achada pela localidade quando o catálogo não informa.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $fixture$
DECLARE
  g uuid := gen_random_uuid(); sup uuid := gen_random_uuid(); enc uuid := gen_random_uuid();
  col uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.area@ufg.br'),(sup,'s.area@ufg.br'),(enc,'e.area@ufg.br'),(col,'c.area@gmail.com');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(sup,'supervisor',true),(enc,'encarregado',true),(col,'colaborador',true);
  -- Catálogo como o real: localidades e blocos SEM equipe.
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog,territory_catalog)
    VALUES (c,'qa-areas-'||gen_random_uuid(),3,'{}','[]','[]',
      '{"localities":[{"id":"LOC-01","name":"Campus I - Colemar","site":"Campus I - Colemar"},
                      {"id":"LOC-02","name":"Campus II - Samambaia","site":"Campus II - Samambaia"}],
        "blocks":[{"id":"plano-2026-b05","number":5,"name":"Bloco 06"}],
        "buildings":[{"id":"124","name":"Centro de Genética Humana (ICB)","locality_id":"LOC-02","block_id":"plano-2026-b05"}]}');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance)
    VALUES (c,'M-1',0,hoje-400,'{"id":"M-1","site":"Campus II - Samambaia","team":"Equipe 2"}','{}','{}',true),
           (c,'M-2',1,hoje-300,'{"id":"M-2","site":"Campus II - Samambaia","team":"Equipe 2"}','{}','{}',true),
           (c,'M-3',2,hoje-300,'{"id":"M-3","site":"Campus I - Colemar","team":"Equipe 1"}','{}','{}',true);
  INSERT INTO public.sgm_operational_scopes(campaign_id,user_id,team,office,valid_from,assigned_by)
    VALUES (c,enc,'Equipe 1','Elétrica',hoje-1,g);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.g',g::text,true),set_config('qa.sup',sup::text,true),
    set_config('qa.enc',enc::text,true),set_config('qa.col',col::text,true);
END $fixture$;

-- Pré-cadastro da migration.
DO $carga$
BEGIN
  IF (SELECT count(*) FROM public.sgm_areas_manutencao) <> 10 THEN RAISE EXCEPTION 'Áreas: esperado 10'; END IF;
  IF (SELECT count(*) FROM public.sgm_area_edificacoes WHERE nome_origem IS NOT NULL) <> 241 THEN RAISE EXCEPTION 'Pré-cadastro: esperado 241'; END IF;
  IF (SELECT count(*) FROM public.sgm_area_edificacoes WHERE nome_origem IS NOT NULL AND catalog_building_id IS NOT NULL) <> 204 THEN RAISE EXCEPTION 'Pré-cadastro: esperado 204 com catálogo'; END IF;
  IF (SELECT area_id FROM public.sgm_area_edificacoes WHERE catalog_building_id = '154') <> '07'
     OR (SELECT area_id FROM public.sgm_area_edificacoes WHERE catalog_building_id = '190') <> '08' THEN RAISE EXCEPTION 'Administração trocada'; END IF;
  IF (SELECT area_id FROM public.sgm_area_edificacoes WHERE catalog_building_id = 'FCT') <> '10' THEN RAISE EXCEPTION 'FCT fora da Área 10'; END IF;
END $carga$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE c uuid := current_setting('qa.c'); r jsonb; l jsonb; novo jsonb; e jsonb; hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  base jsonb;
BEGIN
  -- Tabelas fechadas para o navegador.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  BEGIN PERFORM 1 FROM public.sgm_area_edificacoes LIMIT 1; RAISE EXCEPTION 'SELECT direto aceito';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Só o gestor lista e altera.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.sup'))::text,true);
  BEGIN PERFORM public.sgm_area_listar(); RAISE EXCEPTION 'Supervisor listou áreas';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.sgm_area_salvar_edificacao('{"nome":"Prédio X","area_id":"03"}'); RAISE EXCEPTION 'Supervisor cadastrou prédio';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  l := public.sgm_area_listar();
  IF jsonb_array_length(l->'areas') <> 10 OR jsonb_array_length(l->'edificacoes') < 241 THEN RAISE EXCEPTION 'Lista: %', jsonb_array_length(l->'edificacoes'); END IF;

  -- Prédio novo: exige área e nome; nome repetido na mesma área é recusado.
  BEGIN PERFORM public.sgm_area_salvar_edificacao('{"nome":"Galpão QA"}'); RAISE EXCEPTION 'Prédio novo sem área aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_area_salvar_edificacao('{"nome":"X","area_id":"03"}'); RAISE EXCEPTION 'Nome curto aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_area_salvar_edificacao('{"nome":"Galpão QA","area_id":"99"}'); RAISE EXCEPTION 'Área inexistente aceita';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  novo := public.sgm_area_salvar_edificacao('{"nome":"  Centro de Aulas   QA ","area_id":"09"}');
  IF novo->>'nome' <> 'Centro de Aulas QA' OR (novo->>'revisao')::int <> 1 THEN RAISE EXCEPTION 'Cadastro: %', novo; END IF;
  BEGIN PERFORM public.sgm_area_salvar_edificacao('{"nome":"centro de aulas qa","area_id":"09"}'); RAISE EXCEPTION 'Nome repetido aceito';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- Alterar prédio do catálogo: mover de área, fora da ronda exige motivo, revisão otimista.
  SELECT x INTO e FROM jsonb_array_elements(l->'edificacoes') x WHERE x->>'catalog_building_id' = '82';
  BEGIN PERFORM public.sgm_area_salvar_edificacao(e || '{"na_ronda":false,"motivo_fora_ronda":""}'); RAISE EXCEPTION 'Fora da ronda sem motivo';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.sgm_area_salvar_edificacao(e || '{"na_ronda":false,"motivo_fora_ronda":"Agência bancária, manutenção própria","area_id":"06"}');
  IF r->>'area_id' <> '06' OR (r->>'na_ronda')::boolean OR (r->>'revisao')::int <> 2 THEN RAISE EXCEPTION 'Alteração: %', r; END IF;
  BEGIN PERFORM public.sgm_area_salvar_edificacao(e || '{"nome":"Caixa"}'); RAISE EXCEPTION 'Revisão antiga aceita';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  r := public.sgm_area_salvar_edificacao(r || '{"na_ronda":true}');
  IF r->>'motivo_fora_ronda' IS NOT NULL THEN RAISE EXCEPTION 'Motivo ficou ao voltar para a ronda'; END IF;

  -- Prédios novos para OS: só perfis que cadastram OS; o recém-criado aparece com AE-n.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.col'))::text,true);
  BEGIN PERFORM public.sgm_edificacoes_novas_os(); RAISE EXCEPTION 'Colaborador viu prédios novos';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.sup'))::text,true);
  l := public.sgm_edificacoes_novas_os();
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(l) x WHERE x->>'id' = 'AE-'||(novo->>'id') AND x->>'site' = 'Campus I - Colemar') THEN
    RAISE EXCEPTION 'Prédio novo fora da lista de OS'; END IF;
  IF jsonb_array_length(l) < 38 THEN RAISE EXCEPTION 'Esperado ao menos 38 prédios novos: %', jsonb_array_length(l); END IF;

  -- OS no prédio novo: equipe pela localidade (Colemar => Equipe 1), H1 por ser Centro de Aulas.
  base := jsonb_build_object('building_id','AE-'||(novo->>'id'),'office','Elétrica','requester','Coordenação',
    'description','Lâmpadas queimadas no corredor','opened_on',hoje);
  r := public.sgm_cadastrar_os(c, base);
  IF r->>'team' <> 'Equipe 1' OR r->>'hierarchy' <> 'H1' OR r->>'building' <> 'Centro de Aulas QA' OR r->>'site' <> 'Campus I - Colemar' THEN
    RAISE EXCEPTION 'OS em prédio novo: %', r; END IF;
  BEGIN PERFORM public.sgm_cadastrar_os(c, base || '{"building_id":"AE-999999999"}'); RAISE EXCEPTION 'AE inexistente aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- Prédio com par no catálogo não entra como AE (usa a ID do catálogo).
  BEGIN PERFORM public.sgm_cadastrar_os(c, base || jsonb_build_object('building_id','AE-'||(e->>'id'))); RAISE EXCEPTION 'AE de prédio do catálogo aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  -- Catálogo sem equipe: a equipe vem da localidade (Samambaia => Equipe 2), não "Sem equipe".
  r := public.sgm_cadastrar_os(c, base || '{"building_id":"124"}');
  IF r->>'team' <> 'Equipe 2' THEN RAISE EXCEPTION 'Equipe pela localidade: %', r; END IF;

  -- Encarregado (Equipe 1 · Elétrica) cadastra no prédio novo de Colemar.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.enc'))::text,true);
  r := public.sgm_cadastrar_os(c, base);
  IF r->>'team' <> 'Equipe 1' THEN RAISE EXCEPTION 'Encarregado: %', r; END IF;
  BEGIN PERFORM public.sgm_cadastrar_os(c, base || '{"building_id":"124"}'); RAISE EXCEPTION 'Encarregado fora do escopo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $checks$;

RESET ROLE;
DO $audit$
DECLARE c uuid := current_setting('qa.c');
BEGIN
  IF (SELECT count(*) FROM public.sgm_ronda_eventos WHERE ator = current_setting('qa.g')::uuid) <> 3 THEN
    RAISE EXCEPTION 'Auditoria de prédios: %', (SELECT count(*) FROM public.sgm_ronda_eventos WHERE ator = current_setting('qa.g')::uuid); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sgm_ronda_eventos WHERE acao = 'mover_area' AND ator = current_setting('qa.g')::uuid) THEN
    RAISE EXCEPTION 'Movimentação sem auditoria'; END IF;
  IF EXISTS (SELECT 1 FROM public.sgm_orders WHERE campaign_id = c AND original_os->>'territoryBuildingId' LIKE 'AE-%'
       AND NOT (reconciled_location->>'situacao' = 'UNIDADE_IDENTIFICADA' AND reconciled_location->'area_id' = 'null'::jsonb
                AND reconciled_location->>'localidade_id' = 'LOC-01' AND reconciled_location->>'edificio_area_id' LIKE 'AE-%'
                AND reconciled_location->>'building' = 'Centro de Aulas QA')) THEN
    RAISE EXCEPTION 'Situação territorial do prédio novo: %', (SELECT reconciled_location FROM public.sgm_orders WHERE campaign_id = c AND original_os->>'territoryBuildingId' LIKE 'AE-%' LIMIT 1); END IF;
  IF (SELECT min(source_position) FROM public.sgm_orders WHERE campaign_id = c AND os_id LIKE 'SGM-%') < 3 THEN
    RAISE EXCEPTION 'OS nova dentro da base histórica'; END IF;
END $audit$;

ROLLBACK;
\echo 'OK: áreas de manutenção e OS em prédio novo (V55.40)'
