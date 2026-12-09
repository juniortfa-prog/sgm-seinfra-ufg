-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.48: "Ver como" do gestor (somente leitura) para a tela de campo, rondas e operação.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $fixture$
DECLARE
  g uuid := gen_random_uuid(); enc uuid := gen_random_uuid(); tec uuid := gen_random_uuid();
  col uuid := gen_random_uuid(); g2 uuid := gen_random_uuid(); c uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.vercomo@ufg.br'),(enc,'enc.vercomo@ufg.br'),(tec,'tec.vercomo@gmail.com'),
    (col,'col.vercomo@gmail.com'),(g2,'g2.vercomo@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(enc,'encarregado',true),(tec,'tecnico',true),(col,'colaborador',true),(g2,'gestor',true);
  INSERT INTO public.sgm_access_requests(user_id, email, full_name, requested_role, status)
    VALUES (tec,'tec.vercomo@gmail.com','Técnico Ver Como','tecnico','aprovado');
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog,territory_catalog)
    VALUES (c,'qa-vercomo-'||gen_random_uuid(),1,'{}','[]','[]','{"localities":[],"blocks":[],"buildings":[]}');
  INSERT INTO public.sgm_operational_scopes(campaign_id,user_id,team,office,assigned_by)
    VALUES (c,enc,'Equipe 1','Elétrica',g);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.g',g::text,true),set_config('qa.enc',enc::text,true),
    set_config('qa.tec',tec::text,true),set_config('qa.col',col::text,true),set_config('qa.g2',g2::text,true);
END $fixture$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE c uuid := current_setting('qa.c'); tec uuid := current_setting('qa.tec'); r jsonb; n int;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  PERFORM public.sgm_ronda_vincular_tecnico('01', tec);

  -- Gestor vê a tela do técnico (rondas) e do colaborador (campo).
  r := public.sgm_ver_como(tec, 'meu_acesso', '{}');
  IF r->>'role' <> 'tecnico' OR r->>'email' <> 'tec.vercomo@gmail.com' THEN RAISE EXCEPTION 'meu_acesso do tecnico: %', r; END IF;
  r := public.sgm_ver_como(tec, 'ronda_inicio', '{}');
  IF jsonb_array_length(r->'areas') <> 1 OR r->'areas'->0->>'id' <> '01' THEN RAISE EXCEPTION 'ronda_inicio do tecnico: %', r->'areas'; END IF;
  r := public.sgm_ver_como(tec, 'ronda_minhas', '{}');
  r := public.sgm_ver_como(current_setting('qa.col')::uuid, 'meu_acesso', '{}');
  IF r->>'role' <> 'colaborador' THEN RAISE EXCEPTION 'meu_acesso do colaborador'; END IF;

  -- Fora do Ver como, a identidade volta a ser a do gestor.
  IF sgm_internal.actor_or_fail() <> current_setting('qa.g')::uuid THEN RAISE EXCEPTION 'Identidade nao voltou ao gestor'; END IF;
  IF public.sgm_meu_acesso()->>'role' <> 'gestor' THEN RAISE EXCEPTION 'meu_acesso depois do Ver como'; END IF;
  -- Gravação do técnico continua recusada para o gestor (nada sai no nome do técnico).
  BEGIN PERFORM public.sgm_ronda_iniciar(1, 'hidraulica', 'Terreo'); RAISE EXCEPTION 'Gestor iniciou ronda como tecnico';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Ações de gravação, gestor como alvo e o próprio gestor são recusados.
  BEGIN PERFORM public.sgm_ver_como(tec, 'ronda_marcar', '{}'); RAISE EXCEPTION 'Acao de gravacao aceita';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.sgm_ver_como(current_setting('qa.g2')::uuid, 'meu_acesso', '{}'); RAISE EXCEPTION 'Gestor como alvo aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.sgm_ver_como(tec, 'ronda_abrir', '{"p_ronda":"nao-e-uuid"}'); RAISE EXCEPTION 'Argumento invalido aceito';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  -- Tela de operação: perfil e escopo do encarregado, com registro.
  r := public.sgm_ver_como_registrar(c, current_setting('qa.enc')::uuid);
  IF r->>'role' <> 'encarregado' OR r->'scopes' <> '[{"team":"Equipe 1","office":"Elétrica"}]'::jsonb THEN RAISE EXCEPTION 'registrar: %', r; END IF;

  -- Marca posta à mão não troca a identidade (timestamp errado).
  PERFORM set_config('sgm.ver_como', tec::text || '|20000101000000000000', true);
  IF sgm_internal.actor_or_fail() <> current_setting('qa.g')::uuid THEN RAISE EXCEPTION 'Marca manual aceita'; END IF;
  PERFORM set_config('sgm.ver_como', '', true);

  -- Quem não é gestor não usa o Ver como, nem com a marca certa.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.enc'))::text,true);
  BEGIN PERFORM public.sgm_ver_como(tec, 'meu_acesso', '{}'); RAISE EXCEPTION 'Encarregado usou Ver como';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.sgm_ver_como_registrar(c, tec); RAISE EXCEPTION 'Encarregado registrou Ver como';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('sgm.ver_como', tec::text || '|' || to_char(transaction_timestamp(), 'YYYYMMDDHH24MISSUS'), true);
  IF sgm_internal.actor_or_fail() <> current_setting('qa.enc')::uuid THEN RAISE EXCEPTION 'Marca valida aceita para nao gestor'; END IF;
  PERFORM set_config('sgm.ver_como', '', true);
END $checks$;

RESET ROLE;
DO $registro$
BEGIN
  IF (SELECT count(*) FROM public.sgm_access_events WHERE action = 'ver_como' AND actor_user_id = current_setting('qa.g')::uuid) <> 3 THEN
    RAISE EXCEPTION 'Esperados 3 registros de Ver como (2 campo + 1 operacao)';
  END IF;
END $registro$;
ROLLBACK;
\echo 'OK sgm_ver_como_local'
