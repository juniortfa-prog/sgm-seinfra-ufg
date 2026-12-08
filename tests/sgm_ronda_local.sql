-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.46: perfil Técnico de manutenção, técnico por área, ronda por tema (iniciar, marcar,
-- restantes OK, finalizar), solicitações, criação da OS no SGM, descarte, painel e permissões.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $fixture$
DECLARE
  g uuid := gen_random_uuid(); sup uuid := gen_random_uuid(); tec uuid := gen_random_uuid(); tec2 uuid := gen_random_uuid();
  col uuid := gen_random_uuid(); c uuid := gen_random_uuid(); hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.ronda@ufg.br'),(sup,'s.ronda@ufg.br'),(tec,'tecnico.ronda@gmail.com'),
    (tec2,'tecnico2.ronda@gmail.com'),(col,'col.ronda@gmail.com');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(sup,'supervisor',true),(col,'colaborador',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog,territory_catalog)
    VALUES (c,'qa-ronda-'||gen_random_uuid(),2,'{}','[]','[]',
      '{"localities":[{"id":"LOC-01","name":"Campus I - Colemar","site":"Campus I - Colemar"},
                      {"id":"LOC-02","name":"Campus II - Samambaia","site":"Campus II - Samambaia"}],
        "blocks":[],"buildings":[]}');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance)
    VALUES (c,'M-1',0,hoje-400,'{"id":"M-1","site":"Campus II - Samambaia","team":"Equipe 2"}','{}','{}',true),
           (c,'M-2',1,hoje-300,'{"id":"M-2","site":"Campus I - Colemar","team":"Equipe 1"}','{}','{}',true);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.g',g::text,true),set_config('qa.sup',sup::text,true),
    set_config('qa.tec',tec::text,true),set_config('qa.tec2',tec2::text,true),set_config('qa.col',col::text,true);
END $fixture$;

DO $carga$
BEGIN
  IF (SELECT count(*) FROM public.sgm_ronda_itens) <> 50 THEN RAISE EXCEPTION 'Checklist: esperado 50 itens'; END IF;
  IF (SELECT count(*) FROM public.sgm_ronda_itens WHERE 'hidraulica' = ANY(temas)) <> 15 THEN RAISE EXCEPTION 'Tema hidraulica'; END IF;
  IF (SELECT count(*) FROM public.sgm_ronda_itens WHERE 'eletrica' = ANY(temas)) <> 14 THEN RAISE EXCEPTION 'Tema eletrica'; END IF;
  IF EXISTS (SELECT 1 FROM public.sgm_ronda_itens WHERE cardinality(temas) = 0) THEN RAISE EXCEPTION 'Item sem tema'; END IF;
  IF (SELECT oficinas FROM public.sgm_ronda_itens WHERE id = 13) <> ARRAY['Alvenaria','Pintura/Gesso'] THEN RAISE EXCEPTION 'Oficinas do item 13'; END IF;
  IF EXISTS (SELECT 1 FROM public.sgm_area_tecnicos) THEN RAISE EXCEPTION 'Nenhum tecnico pode vir pre-cadastrado'; END IF;
END $carga$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE c uuid := current_setting('qa.c'); r jsonb; ini jsonb; rid uuid; rq uuid; novo jsonb; sol jsonb; n int; hid jsonb;
BEGIN
  -- Tabelas fechadas.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  BEGIN PERFORM 1 FROM public.sgm_rondas LIMIT 1; RAISE EXCEPTION 'SELECT direto aceito';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Pedido de acesso do técnico com e-mail pessoal; aprovação sem equipe/oficina.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.tec'))::text,true);
  PERFORM public.sgm_solicitar_acesso('Técnico Um', 'tecnico', NULL, '{}', NULL);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.tec2'))::text,true);
  PERFORM public.sgm_solicitar_acesso('Técnico Dois', 'tecnico', NULL, '{}', NULL);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  SELECT (x->>'request_id')::uuid INTO rq FROM jsonb_array_elements(public.sgm_listar_acessos(c)->'pending') x WHERE x->>'user_id' = current_setting('qa.tec');
  BEGIN PERFORM public.sgm_decidir_acesso(c, rq, 'aprovar', 'tecnico', '[{"team":"Equipe 1","office":"Elétrica"}]', NULL);
    RAISE EXCEPTION 'Tecnico com escopo aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_decidir_acesso(c, rq, 'aprovar', 'encarregado', '[{"team":"Equipe 1","office":"Elétrica"}]', NULL);
    RAISE EXCEPTION 'Gmail como encarregado aceito';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.sgm_decidir_acesso(c, rq, 'aprovar', 'tecnico', '[]', NULL);
  SELECT (x->>'request_id')::uuid INTO rq FROM jsonb_array_elements(public.sgm_listar_acessos(c)->'pending') x WHERE x->>'user_id' = current_setting('qa.tec2');
  PERFORM public.sgm_decidir_acesso(c, rq, 'aprovar', 'tecnico', '[]', NULL);

  -- Técnico sem área: entra, mas não tem prédios nem inicia ronda.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.tec'))::text,true);
  ini := public.sgm_ronda_inicio();
  IF jsonb_array_length(ini->'areas') <> 0 OR jsonb_array_length(ini->'edificacoes') <> 0 OR jsonb_array_length(ini->'temas') <> 7 THEN RAISE EXCEPTION 'Inicio sem area: %', ini; END IF;
  BEGIN PERFORM public.sgm_ronda_iniciar((SELECT min(id) FROM public.sgm_area_edificacoes WHERE area_id='03'), 'hidraulica', 'Térreo');
    RAISE EXCEPTION 'Ronda sem area aceita';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- Técnico não vincula área, nem vê solicitações de gestão.
  BEGIN PERFORM public.sgm_ronda_vincular_tecnico('03', current_setting('qa.tec')::uuid); RAISE EXCEPTION 'Tecnico vinculou';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.sgm_ronda_solicitacoes(NULL); RAISE EXCEPTION 'Tecnico viu solicitacoes';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Gestor vincula: área 03 ao Técnico Dois, depois troca para o Técnico Um (histórico guardado).
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  PERFORM public.sgm_ronda_vincular_tecnico('03', current_setting('qa.tec2')::uuid);
  r := public.sgm_ronda_vincular_tecnico('03', current_setting('qa.tec')::uuid);
  IF NOT (r->>'mudou')::boolean THEN RAISE EXCEPTION 'Troca de tecnico'; END IF;
  BEGIN PERFORM public.sgm_ronda_vincular_tecnico('03', current_setting('qa.col')::uuid); RAISE EXCEPTION 'Colaborador vinculado';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.sgm_ronda_tecnicos_areas();
  IF jsonb_array_length(r->'tecnicos') <> 2 OR jsonb_array_length(r->'vinculos') <> 1 OR jsonb_array_length(r->'historico') <> 1 THEN RAISE EXCEPTION 'Tecnicos e areas: %', r; END IF;
  -- Prédio novo na área 03 (para a OS sair por AE-n).
  novo := public.sgm_area_salvar_edificacao('{"nome":"Galpão Ronda QA","area_id":"03"}');
  PERFORM set_config('qa.novo', novo->>'id', true);

  -- Supervisor não vincula técnico; colaborador não usa a ronda.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.sup'))::text,true);
  BEGIN PERFORM public.sgm_ronda_vincular_tecnico('03', NULL); RAISE EXCEPTION 'Supervisor vinculou';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.col'))::text,true);
  BEGIN PERFORM public.sgm_ronda_inicio(); RAISE EXCEPTION 'Colaborador abriu ronda';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Técnico: vê os prédios da área 03 e faz a ronda de Hidráulica no prédio novo.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.tec'))::text,true);
  ini := public.sgm_ronda_inicio();
  IF jsonb_array_length(ini->'edificacoes') <> 11 OR ini->'areas'->0->>'id' <> '03' THEN RAISE EXCEPTION 'Predios da area 03: %', jsonb_array_length(ini->'edificacoes'); END IF;
  BEGIN PERFORM public.sgm_ronda_iniciar((SELECT min(id) FROM public.sgm_area_edificacoes WHERE area_id='04'), 'hidraulica', 'Térreo');
    RAISE EXCEPTION 'Predio de outra area aceito';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.sgm_ronda_iniciar(current_setting('qa.novo')::bigint, 'piscina', 'Térreo'); RAISE EXCEPTION 'Tema invalido';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  rid := (public.sgm_ronda_iniciar(current_setting('qa.novo')::bigint, 'hidraulica', ' Térreo ')->>'id')::uuid;
  BEGIN PERFORM public.sgm_ronda_iniciar(current_setting('qa.novo')::bigint, 'eletrica', '1º andar'); RAISE EXCEPTION 'Duas rondas em andamento';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  hid := public.sgm_ronda_abrir(rid);
  IF jsonb_array_length(hid->'itens') <> 15 OR hid->>'pavimento' <> 'Térreo' THEN RAISE EXCEPTION 'Abrir ronda: %', jsonb_array_length(hid->'itens'); END IF;
  BEGIN PERFORM public.sgm_ronda_marcar(rid, 7, '{"situacao":"ok"}'); RAISE EXCEPTION 'Item fora do tema';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_ronda_marcar(rid, 17, '{"situacao":"abrir_os","descricao":"Torneira pingando muito"}'); RAISE EXCEPTION 'Abrir OS sem local';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_ronda_marcar(rid, 17, '{"situacao":"abrir_os","local":"Sanitário","descricao":"curta","oficina":"Hidráulica"}'); RAISE EXCEPTION 'Descricao curta';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM public.sgm_ronda_marcar(rid, 17, '{"situacao":"abrir_os","local":"Sanitário masculino","descricao":"Registro geral vazando no piso","oficina":"Hidráulica"}');
  PERFORM public.sgm_ronda_marcar(rid, 18, '{"situacao":"reparado","feito":"Regulei a válvula"}');
  PERFORM public.sgm_ronda_marcar(rid, 23, '{"situacao":"risco","local":"Corredor","descricao":"Retorno de esgoto no ralo do corredor","oficina":"Hidráulica"}');
  -- Trocar a marcação: 18 vira N/A (o "feito" some).
  PERFORM public.sgm_ronda_marcar(rid, 18, '{"situacao":"na","feito":"x"}');
  IF (SELECT i->'marca'->>'feito' FROM jsonb_array_elements(public.sgm_ronda_abrir(rid)->'itens') i WHERE (i->>'id')::int = 18) IS NOT NULL THEN
    RAISE EXCEPTION 'Feito ficou em item N/A'; END IF;
  BEGIN PERFORM public.sgm_ronda_finalizar(rid, NULL); RAISE EXCEPTION 'Finalizou com itens faltando';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.sgm_ronda_restantes_ok(rid);
  IF (r->>'marcados')::int <> 15 THEN RAISE EXCEPTION 'Restantes ok: %', r; END IF;
  r := public.sgm_ronda_finalizar(rid, 'Tudo certo fora isso');
  IF (r->>'abrir_os')::int <> 1 OR (r->>'risco')::int <> 1 OR (r->>'na')::int <> 1 OR (r->>'ok')::int <> 12 THEN RAISE EXCEPTION 'Resumo: %', r; END IF;
  BEGIN PERFORM public.sgm_ronda_marcar(rid, 17, '{"situacao":"ok"}'); RAISE EXCEPTION 'Editou ronda finalizada';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  r := public.sgm_ronda_minhas_solicitacoes();
  IF jsonb_array_length(r) <> 2 THEN RAISE EXCEPTION 'Minhas solicitacoes: %', r; END IF;
  ini := public.sgm_ronda_inicio();
  IF ini->'andamento' <> 'null'::jsonb OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(ini->'edificacoes') e
       WHERE e->>'id' = current_setting('qa.novo') AND e->'ultimas' ? 'hidraulica' AND e->'pavimentos'->>0 = 'Térreo') THEN
    RAISE EXCEPTION 'Ultima ronda por tema: %', ini->'edificacoes'; END IF;
  -- Ronda cancelada não conta.
  rid := (public.sgm_ronda_iniciar(current_setting('qa.novo')::bigint, 'eletrica', 'Térreo')->>'id')::uuid;
  PERFORM public.sgm_ronda_cancelar(rid);

  -- Supervisor: risco primeiro; cria a OS no SGM (Samambaia => Equipe 2) e descarta a outra.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.sup'))::text,true);
  sol := public.sgm_ronda_solicitacoes('nova');
  IF jsonb_array_length(sol) <> 2 OR sol->0->>'tipo' <> 'risco' OR sol->0->>'prioridade' <> 'Emergencial' OR sol->1->>'prioridade' <> 'Normal' THEN
    RAISE EXCEPTION 'Lista de solicitacoes: %', sol; END IF;
  r := public.sgm_ronda_decidir_solicitacao(c, (sol->0->>'id')::bigint, '{"acao":"criar_os","emergencia":"Esgoto obstruído / retorno"}');
  IF r->>'os_id' NOT LIKE 'SGM-%' OR r->>'team' <> 'Equipe 2' OR r->>'hierarchy' <> 'H2' THEN RAISE EXCEPTION 'Criar OS: %', r; END IF;
  BEGIN PERFORM public.sgm_ronda_decidir_solicitacao(c, (sol->0->>'id')::bigint, '{"acao":"descartar","motivo":"tentando de novo"}');
    RAISE EXCEPTION 'Decidiu duas vezes';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN PERFORM public.sgm_ronda_decidir_solicitacao(c, (sol->1->>'id')::bigint, '{"acao":"descartar","motivo":"curto"}');
    RAISE EXCEPTION 'Descarte sem motivo';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.sgm_ronda_decidir_solicitacao(c, (sol->1->>'id')::bigint, '{"acao":"descartar","motivo":"Já atendida pela equipe hoje"}');
  IF r->>'situacao' <> 'descartada' THEN RAISE EXCEPTION 'Descartar: %', r; END IF;
  r := public.sgm_ronda_painel('hidraulica', 30);
  SELECT x INTO r FROM jsonb_array_elements(r->'areas') x WHERE x->>'id' = '03';
  IF r->>'tecnico' <> 'Técnico Um' OR (r->>'em_dia')::int <> 1 OR (r->>'nunca')::int <> 10 OR (r->>'rondas_periodo')::int <> 1 THEN RAISE EXCEPTION 'Painel: %', r; END IF;

  -- Técnico vê a situação das solicitações; desativado, perde a área.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.tec'))::text,true);
  r := public.sgm_ronda_minhas_solicitacoes();
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r) x WHERE x->>'situacao' = 'os_aberta' AND x->>'os_id' LIKE 'SGM-%') THEN RAISE EXCEPTION 'Situacao para o tecnico'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  PERFORM public.sgm_alterar_usuario_ativo(current_setting('qa.tec')::uuid, false, NULL);
  r := public.sgm_ronda_tecnicos_areas();
  IF jsonb_array_length(r->'vinculos') <> 0 OR jsonb_array_length(r->'tecnicos') <> 1 THEN RAISE EXCEPTION 'Desativar encerra vinculo: %', r; END IF;
END $checks$;

RESET ROLE;
DO $audit$
BEGIN
  IF (SELECT count(*) FROM public.sgm_ronda_eventos WHERE entidade IN ('ronda','area','solicitacao')) < 7 THEN RAISE EXCEPTION 'Auditoria da ronda'; END IF;
  IF (SELECT count(*) FROM public.sgm_orders WHERE os_id LIKE 'SGM-%' AND original_os->>'territoryBuildingId' LIKE 'AE-%') <> 1 THEN RAISE EXCEPTION 'OS da ronda'; END IF;
END $audit$;
ROLLBACK;
\echo 'OK: ronda por tema, solicitações e OS no SGM (V55.46)'
