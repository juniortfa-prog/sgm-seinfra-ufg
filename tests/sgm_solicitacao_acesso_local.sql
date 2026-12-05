-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre: pedido só @ufg.br, situação sem perfil, aprovação com perfil e escopos
-- definidos pelo gestor, recusa com motivo, desativar/reativar e auditoria.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $fixture$
DECLARE
  g uuid := gen_random_uuid(); a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  x uuid := gen_random_uuid(); s uuid := gen_random_uuid(); c uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'gestor.qa@ufg.br'),(a,'Ana.QA@UFG.BR'),(b,'bruno.qa@ufg.br'),
    (x,'externo.qa@gmail.com'),(s,'supervisor.qa@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(s,'supervisor',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog)
    VALUES (c,'qa-acesso-'||c,1,'{}','[]','[]');
  PERFORM set_config('qa.g',g::text,true),set_config('qa.a',a::text,true),set_config('qa.b',b::text,true),
    set_config('qa.x',x::text,true),set_config('qa.s',s::text,true),set_config('qa.c',c::text,true);
END $fixture$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE r jsonb; ra uuid; rb uuid; c uuid := current_setting('qa.c');
  quem text;
BEGIN
  -- Sem sessão: nada.
  PERFORM set_config('request.jwt.claims','',true);
  BEGIN PERFORM public.sgm_meu_acesso(); RAISE EXCEPTION 'Sem sessão aceita';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- E-mail externo não pode pedir acesso.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.x'))::text,true);
  BEGIN PERFORM public.sgm_solicitar_acesso('Pessoa Externa','encarregado','Equipe 1',ARRAY['Alvenaria'],null);
    RAISE EXCEPTION 'Aceitou e-mail externo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Ana pede; sem perfil, vê só a própria situação; não lê a lista nem decide.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.a'))::text,true);
  BEGIN PERFORM public.sgm_solicitar_acesso('Ana','encarregado','Equipe 1',ARRAY['Pintura'],null);
    RAISE EXCEPTION 'Aceitou oficina inválida';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.sgm_solicitar_acesso('Ana Teste','encarregado','Equipe 1',ARRAY['Alvenaria','Pintura/Gesso'],'Encarregada da alvenaria');
  IF r->>'status' <> 'pendente' OR r->>'email' <> 'ana.qa@ufg.br' THEN RAISE EXCEPTION 'Pedido: %', r; END IF;
  BEGIN PERFORM public.sgm_solicitar_acesso('Ana Teste','encarregado','Equipe 1',ARRAY['Alvenaria'],null);
    RAISE EXCEPTION 'Aceitou pedido repetido imediato';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  r := public.sgm_meu_acesso();
  IF r->>'request_status' <> 'pendente' OR r->>'profile_active' <> 'false' THEN RAISE EXCEPTION 'Situação: %', r; END IF;
  BEGIN PERFORM public.sgm_listar_acessos(c); RAISE EXCEPTION 'Sem perfil listou acessos';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.b'))::text,true);
  PERFORM public.sgm_solicitar_acesso('Bruno Teste','supervisor','Equipe 2',ARRAY['Hidráulica'],null);

  -- Supervisor não administra.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.s'))::text,true);
  BEGIN PERFORM public.sgm_listar_acessos(c); RAISE EXCEPTION 'Supervisor listou acessos';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Gestor lista, aprova Ana com perfil diferente do pedido, recusa Bruno.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  r := public.sgm_listar_acessos(c);
  IF jsonb_array_length(r->'pending') <> 2 THEN RAISE EXCEPTION 'Pendentes: %', r; END IF;
  SELECT (e->>'request_id')::uuid INTO ra FROM jsonb_array_elements(r->'pending') e WHERE e->>'full_name'='Ana Teste';
  SELECT (e->>'request_id')::uuid INTO rb FROM jsonb_array_elements(r->'pending') e WHERE e->>'full_name'='Bruno Teste';
  BEGIN PERFORM public.sgm_decidir_acesso(c,ra,'aprovar','supervisor','[]'::jsonb,null);
    RAISE EXCEPTION 'Aprovou supervisor sem escopo';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.sgm_decidir_acesso(c,ra,'aprovar','supervisor',
        '[{"team":"Equipe 1","office":"Alvenaria"},{"team":"Equipe 1","office":"Pintura/Gesso"}]'::jsonb,'Aprovada como supervisora');
  IF r->>'status' <> 'aprovado' OR r->>'scopes' <> '2' THEN RAISE EXCEPTION 'Aprovação: %', r; END IF;
  BEGIN PERFORM public.sgm_decidir_acesso(c,ra,'recusar',null,null,'Tarde demais');
    RAISE EXCEPTION 'Decidiu duas vezes';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN PERFORM public.sgm_decidir_acesso(c,rb,'recusar',null,null,'');
    RAISE EXCEPTION 'Recusou sem motivo';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM public.sgm_decidir_acesso(c,rb,'recusar',null,null,'Não pertence à equipe');
  BEGIN PERFORM public.sgm_alterar_usuario_ativo(current_setting('qa.g')::uuid,false,'teste de auto bloqueio');
    RAISE EXCEPTION 'Gestor desativou a si mesmo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Ana agora tem perfil e escopo: lê a programação da campanha.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.a'))::text,true);
  r := public.sgm_meu_acesso();
  IF r->>'profile_active' <> 'true' OR r->>'role' <> 'supervisor' THEN RAISE EXCEPTION 'Após aprovação: %', r; END IF;
  PERFORM public.sgm_consultar_programacao(c,current_date,current_date+7);
  -- Bruno vê a recusa e o motivo.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.b'))::text,true);
  r := public.sgm_meu_acesso();
  IF r->>'request_status' <> 'recusado' OR r->>'decision_note' <> 'Não pertence à equipe' THEN RAISE EXCEPTION 'Recusa: %', r; END IF;

  -- Gestor desativa Ana; ela perde o acesso à programação.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  r := public.sgm_alterar_usuario_ativo(current_setting('qa.a')::uuid,false,'Saiu da equipe');
  IF r->>'changed' <> 'true' THEN RAISE EXCEPTION 'Desativar: %', r; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.a'))::text,true);
  BEGIN PERFORM public.sgm_consultar_programacao(c,current_date,current_date+7);
    RAISE EXCEPTION 'Desativada ainda lê programação';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  PERFORM public.sgm_alterar_usuario_ativo(current_setting('qa.a')::uuid,true,'Voltou para a equipe');
END $checks$;

RESET ROLE;
DO $audit$
BEGIN
  IF (SELECT array_agg(action ORDER BY id) FROM public.sgm_access_events
       WHERE target_user_id IN (current_setting('qa.a')::uuid,current_setting('qa.b')::uuid))
     <> ARRAY['solicitar','solicitar','aprovar','recusar','desativar','reativar'] THEN
    RAISE EXCEPTION 'Auditoria de acesso incompleta';
  END IF;
  IF has_table_privilege('authenticated','public.sgm_access_requests','SELECT')
     OR has_function_privilege('anon','public.sgm_solicitar_acesso(text,text,text,text[],text)','EXECUTE')
     OR has_function_privilege('anon','public.sgm_decidir_acesso(uuid,uuid,text,text,jsonb,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Acesso exposto indevidamente';
  END IF;
  RAISE NOTICE 'sgm_solicitacao_acesso_local: todas as verificações passaram';
END $audit$;
ROLLBACK;
