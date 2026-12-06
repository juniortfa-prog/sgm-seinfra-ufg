-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.28: só o gestor prepara a redefinição (nunca a própria), a pessoa vê a troca
-- obrigatória em sgm_meu_acesso, avisa a troca e tudo fica auditado.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $fixture$
DECLARE g uuid := gen_random_uuid(); c uuid := gen_random_uuid(); s uuid := gen_random_uuid(); x uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'g.senha@ufg.br'),(c,'col.senha@gmail.com'),(s,'s.senha@ufg.br'),(x,'semperfil@gmail.com');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(c,'colaborador',true),(s,'supervisor',true);
  PERFORM set_config('qa.g',g::text,true),set_config('qa.c',c::text,true),set_config('qa.s',s::text,true),set_config('qa.x',x::text,true);
END $fixture$;
SET LOCAL ROLE authenticated;
DO $checks$
DECLARE r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.s'))::text,true);
  BEGIN PERFORM public.sgm_preparar_redefinicao_senha(current_setting('qa.c')::uuid); RAISE EXCEPTION 'Supervisor redefiniu';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  BEGIN PERFORM public.sgm_preparar_redefinicao_senha(current_setting('qa.g')::uuid); RAISE EXCEPTION 'Gestor redefiniu a própria';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.sgm_preparar_redefinicao_senha(current_setting('qa.x')::uuid); RAISE EXCEPTION 'Redefiniu conta sem perfil';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  r := public.sgm_preparar_redefinicao_senha(current_setting('qa.c')::uuid);
  IF r->>'email' <> 'col.senha@gmail.com' THEN RAISE EXCEPTION 'Preparar: %', r; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.c'))::text,true);
  IF (public.sgm_meu_acesso()->>'must_change_password') <> 'true' THEN RAISE EXCEPTION 'Troca obrigatória não aparece'; END IF;
  r := public.sgm_senha_trocada();
  IF r->>'changed' <> 'true' THEN RAISE EXCEPTION 'Troca: %', r; END IF;
  IF (public.sgm_meu_acesso()->>'must_change_password') <> 'false' THEN RAISE EXCEPTION 'Troca obrigatória persistiu'; END IF;
  IF (public.sgm_senha_trocada()->>'changed') <> 'false' THEN RAISE EXCEPTION 'Troca repetida auditada'; END IF;
END $checks$;
RESET ROLE;
DO $audit$
BEGIN
  IF (SELECT array_agg(action ORDER BY id) FROM public.sgm_access_events WHERE target_user_id=current_setting('qa.c')::uuid)
     <> ARRAY['redefinir_senha','trocar_senha'] THEN RAISE EXCEPTION 'Auditoria'; END IF;
  IF has_table_privilege('authenticated','public.sgm_password_flags','SELECT')
     OR has_function_privilege('anon','public.sgm_preparar_redefinicao_senha(uuid)','EXECUTE') THEN RAISE EXCEPTION 'Exposição'; END IF;
  RAISE NOTICE 'sgm_redefinir_senha_local: todas as verificações passaram';
END $audit$;
ROLLBACK;
