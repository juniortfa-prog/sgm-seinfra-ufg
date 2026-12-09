-- SGM V55.48 — "Ver como" (somente o gestor, somente leitura).
-- O gestor vê a tela de outra pessoa (supervisor, encarregado, secretaria, colaborador ou
-- técnico) para ajudar quando ela relata um problema. Nada é gravado no nome da pessoa:
--  * a troca de identidade vale só dentro da função sgm_internal.ver_como, na mesma transação,
--    e só para uma lista fechada de CONSULTAS (tela de campo e rondas);
--  * fora dela, actor_or_fail continua devolvendo quem está logado;
--  * cada abertura fica registrada em sgm_access_events (ação 'ver_como').
-- A tela de operação (supervisor, encarregado, secretaria) é montada no navegador do gestor
-- com o perfil e o escopo da pessoa; as gravações ficam bloqueadas na página.
BEGIN;

ALTER TABLE public.sgm_access_events DROP CONSTRAINT sgm_access_events_action_check;
ALTER TABLE public.sgm_access_events ADD CONSTRAINT sgm_access_events_action_check
    CHECK (action IN ('solicitar','aprovar','recusar','desativar','reativar','redefinir_senha','trocar_senha','ver_como'));

-- 1) Quem está agindo. Igual à anterior; a única diferença é aceitar a pessoa escolhida no
--    "Ver como" quando a marca foi posta NESTA transação por sgm_internal.ver_como e quem está
--    logado é gestor ativo.
CREATE OR REPLACE FUNCTION sgm_internal.actor_or_fail() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v uuid := auth.uid(); m text := current_setting('sgm.ver_como', true);
BEGIN
    IF v IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;
    IF coalesce(m, '') <> '' AND split_part(m, '|', 2) = to_char(transaction_timestamp(), 'YYYYMMDDHH24MISSUS')
       AND EXISTS (SELECT 1 FROM public.sgm_profiles WHERE user_id = v AND role = 'gestor' AND active) THEN
        RETURN split_part(m, '|', 1)::uuid;
    END IF;
    RETURN v;
END $$;

-- 2) Pessoa que pode ser vista (ativa, não gestor).
CREATE FUNCTION sgm_internal.ver_como_alvo(p_user uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE r text;
BEGIN
    SELECT role INTO r FROM public.sgm_profiles WHERE user_id = p_user AND active;
    IF r IS NULL OR r = 'gestor' THEN
        RAISE EXCEPTION 'SGM: escolha uma pessoa ativa que nao seja gestor' USING ERRCODE = '22023';
    END IF;
    RETURN r;
END $$;

-- 3) Tela de operação: confere, registra e devolve perfil e escopo da pessoa.
CREATE FUNCTION sgm_internal.ver_como_registrar(p_campaign_id uuid, p_user uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.gestor_or_fail(); r text := sgm_internal.ver_como_alvo(p_user);
BEGIN
    IF v = p_user THEN RAISE EXCEPTION 'SGM: escolha outra pessoa' USING ERRCODE = '22023'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.sgm_campaigns WHERE id = p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '23503';
    END IF;
    INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, after_state)
    VALUES (p_user, v, 'ver_como', jsonb_build_object('tela', 'operacao', 'role', r));
    RETURN jsonb_build_object('user_id', p_user, 'role', r, 'nome', sgm_internal.person_label(p_user),
      'scopes', (SELECT coalesce(jsonb_agg(jsonb_build_object('team', s.team, 'office', s.office) ORDER BY s.team, s.office), '[]'::jsonb)
                   FROM public.sgm_operational_scopes s
                  WHERE s.campaign_id = p_campaign_id AND s.user_id = p_user AND s.active
                    AND sgm_internal.today_br() BETWEEN s.valid_from AND coalesce(s.valid_to, 'infinity'::date)));
END $$;

-- 4) Tela de campo e rondas: só consultas, com a identidade da pessoa dentro desta transação.
CREATE FUNCTION sgm_internal.ver_como(p_user uuid, p_acao text, p_args jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := sgm_internal.gestor_or_fail(); r text := sgm_internal.ver_como_alvo(p_user); a jsonb := coalesce(p_args, '{}'::jsonb); res jsonb;
BEGIN
    IF v = p_user THEN RAISE EXCEPTION 'SGM: escolha outra pessoa' USING ERRCODE = '22023'; END IF;
    IF p_acao NOT IN ('meu_acesso','campo_listar','ronda_inicio','ronda_abrir','ronda_minhas') THEN
        RAISE EXCEPTION 'SGM: modo Ver como e somente leitura; nada foi gravado' USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(a) <> 'object' THEN RAISE EXCEPTION 'SGM: pedido invalido' USING ERRCODE = '22023'; END IF;
    IF p_acao = 'meu_acesso' THEN
        INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, after_state)
        VALUES (p_user, v, 'ver_como', jsonb_build_object('tela', 'campo', 'role', r));
    END IF;
    PERFORM set_config('sgm.ver_como', p_user::text || '|' || to_char(transaction_timestamp(), 'YYYYMMDDHH24MISSUS'), true);
    res := CASE p_acao
        WHEN 'meu_acesso' THEN sgm_internal.my_access() || jsonb_build_object('nome', sgm_internal.person_label(p_user), 'must_change_password', false)
        WHEN 'campo_listar' THEN sgm_internal.field_list(a ->> 'p_campaign_code', (a ->> 'p_from')::date, (a ->> 'p_to')::date)
        WHEN 'ronda_inicio' THEN sgm_internal.ronda_inicio()
        WHEN 'ronda_abrir' THEN sgm_internal.ronda_abrir((a ->> 'p_ronda')::uuid)
        WHEN 'ronda_minhas' THEN sgm_internal.ronda_minhas_solicitacoes()
    END;
    PERFORM set_config('sgm.ver_como', '', true);
    RETURN res;
EXCEPTION WHEN invalid_text_representation OR datetime_field_overflow OR invalid_datetime_format THEN
    RAISE EXCEPTION 'SGM: pedido invalido' USING ERRCODE = '22023';
END $$;

CREATE FUNCTION public.sgm_ver_como_registrar(p_campaign_id uuid, p_user uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ver_como_registrar(p_campaign_id, p_user); $$;
CREATE FUNCTION public.sgm_ver_como(p_user uuid, p_acao text, p_args jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.ver_como(p_user, p_acao, p_args); $$;

DO $grants$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['sgm_internal.actor_or_fail()','sgm_internal.ver_como_alvo(uuid)',
        'sgm_internal.ver_como_registrar(uuid,uuid)','sgm_internal.ver_como(uuid,text,jsonb)',
        'public.sgm_ver_como_registrar(uuid,uuid)','public.sgm_ver_como(uuid,text,jsonb)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
    END LOOP;
END $grants$;

COMMIT;
