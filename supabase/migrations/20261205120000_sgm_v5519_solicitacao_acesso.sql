-- SGM / SEINFRA-UFG | V55.19 | Solicitação de acesso com aprovação do gestor
-- 1) A pessoa cria a própria conta (e-mail @ufg.br + senha) e envia o pedido:
--    nome, perfil pretendido, equipe e oficinas. Sem perfil ela não lê nada.
-- 2) O gestor aprova (define o perfil FINAL e os escopos) ou recusa, com motivo.
-- 3) O gestor desativa/reativa usuários. Tudo auditado em sgm_access_events.
-- Nenhuma tabela recebe GRANT web; tudo passa por funções que conferem o papel.

BEGIN;

CREATE TABLE public.sgm_access_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
    email text NOT NULL,
    full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 3 AND 120),
    requested_role text NOT NULL CHECK (requested_role IN ('supervisor','encarregado','secretaria_os')),
    requested_team text CHECK (requested_team IS NULL OR requested_team IN ('Equipe 1','Equipe 2')),
    requested_offices text[] NOT NULL DEFAULT '{}' CHECK (cardinality(requested_offices) <= 12),
    note text CHECK (note IS NULL OR length(note) <= 500),
    status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','aprovado','recusado')),
    decided_by uuid REFERENCES auth.users(id),
    decided_at timestamptz,
    decided_role text CHECK (decided_role IS NULL OR decided_role IN ('gestor','supervisor','encarregado','secretaria_os')),
    decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 500),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sgm_access_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sgm_access_requests FROM PUBLIC, anon, authenticated;

CREATE TABLE public.sgm_access_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    target_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    actor_user_id uuid NOT NULL REFERENCES auth.users(id),
    action text NOT NULL CHECK (action IN ('solicitar','aprovar','recusar','desativar','reativar')),
    before_state jsonb,
    after_state jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sgm_access_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sgm_access_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.sgm_access_events_id_seq FROM PUBLIC, anon, authenticated;

-- Oficinas aceitas nos escopos (mesmos nomes da base de OS).
CREATE FUNCTION sgm_internal.valid_office(p_office text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$ SELECT p_office IN ('Elétrica','Hidráulica','Alvenaria','Marcenaria','Serralheria',
    'Pintura/Gesso','Refrigeração','Vidraçaria') $$;

CREATE FUNCTION sgm_internal.actor_or_fail() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v uuid := auth.uid();
BEGIN
    IF v IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;
    RETURN v;
END $$;

CREATE FUNCTION sgm_internal.gestor_or_fail() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v uuid := sgm_internal.actor_or_fail();
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.sgm_profiles WHERE user_id = v AND role = 'gestor' AND active) THEN
        RAISE EXCEPTION 'SGM: somente o gestor administra acessos' USING ERRCODE = '42501';
    END IF;
    RETURN v;
END $$;

-- Situação de acesso do próprio usuário (funciona sem perfil).
CREATE FUNCTION sgm_internal.my_access() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v uuid := sgm_internal.actor_or_fail();
    v_prof public.sgm_profiles%ROWTYPE;
    v_req public.sgm_access_requests%ROWTYPE;
BEGIN
    SELECT * INTO v_prof FROM public.sgm_profiles WHERE user_id = v;
    SELECT * INTO v_req FROM public.sgm_access_requests WHERE user_id = v;
    RETURN jsonb_build_object(
        'email', (SELECT email FROM auth.users WHERE id = v),
        'profile_active', coalesce(v_prof.active, false),
        'role', v_prof.role,
        'request_status', v_req.status,
        'decision_note', CASE WHEN v_req.status = 'recusado' THEN v_req.decision_note END);
END $$;

CREATE FUNCTION sgm_internal.request_access(
    p_full_name text, p_role text, p_team text, p_offices text[], p_note text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v uuid := sgm_internal.actor_or_fail();
    v_email text;
    v_old public.sgm_access_requests%ROWTYPE;
    v_offices text[] := coalesce(p_offices, '{}');
    v_name text := btrim(coalesce(p_full_name, ''));
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
    SELECT lower(email) INTO v_email FROM auth.users WHERE id = v;
    IF v_email IS NULL OR v_email !~ '^[^@\s]+@ufg\.br$' THEN
        RAISE EXCEPTION 'SGM: o acesso ao SGM e restrito a e-mails @ufg.br' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.sgm_profiles WHERE user_id = v AND active) THEN
        RAISE EXCEPTION 'SGM: esta conta ja possui acesso ativo' USING ERRCODE = '23505';
    END IF;
    IF length(v_name) NOT BETWEEN 3 AND 120 OR p_role NOT IN ('supervisor','encarregado','secretaria_os')
       OR (p_team IS NOT NULL AND p_team NOT IN ('Equipe 1','Equipe 2'))
       OR cardinality(v_offices) > 12
       OR EXISTS (SELECT 1 FROM unnest(v_offices) o WHERE NOT sgm_internal.valid_office(o))
       OR (v_note IS NOT NULL AND length(v_note) > 500) THEN
        RAISE EXCEPTION 'SGM: confira nome, perfil, equipe e oficinas da solicitacao' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_old FROM public.sgm_access_requests WHERE user_id = v FOR UPDATE;
    IF FOUND AND v_old.status = 'pendente' AND v_old.updated_at > now() - interval '1 minute' THEN
        RAISE EXCEPTION 'SGM: solicitacao ja enviada; aguarde a aprovacao' USING ERRCODE = '23505';
    END IF;
    INSERT INTO public.sgm_access_requests AS r
        (user_id, email, full_name, requested_role, requested_team, requested_offices, note)
    VALUES (v, v_email, v_name, p_role, p_team, v_offices, v_note)
    ON CONFLICT (user_id) DO UPDATE SET email = excluded.email, full_name = excluded.full_name,
        requested_role = excluded.requested_role, requested_team = excluded.requested_team,
        requested_offices = excluded.requested_offices, note = excluded.note, status = 'pendente',
        decided_by = NULL, decided_at = NULL, decided_role = NULL, decision_note = NULL, updated_at = now();
    INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
    VALUES (v, v, 'solicitar', CASE WHEN v_old.id IS NOT NULL THEN to_jsonb(v_old) - 'user_id' END,
        jsonb_build_object('full_name', v_name, 'role', p_role, 'team', p_team, 'offices', v_offices));
    RETURN jsonb_build_object('status', 'pendente', 'email', v_email);
END $$;

-- Lista para o gestor: pedidos pendentes e usuários com perfil.
CREATE FUNCTION sgm_internal.list_access(p_campaign_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v uuid := sgm_internal.gestor_or_fail();
BEGIN
    RETURN jsonb_build_object(
      'pending', (SELECT coalesce(jsonb_agg(jsonb_build_object(
            'request_id', r.id, 'user_id', r.user_id, 'email', r.email, 'full_name', r.full_name,
            'requested_role', r.requested_role, 'requested_team', r.requested_team,
            'requested_offices', to_jsonb(r.requested_offices), 'note', r.note, 'created_at', r.created_at)
            ORDER BY r.created_at), '[]'::jsonb)
          FROM public.sgm_access_requests r WHERE r.status = 'pendente'),
      'users', (SELECT coalesce(jsonb_agg(jsonb_build_object(
            'user_id', p.user_id, 'email', u.email, 'full_name', coalesce(r.full_name, u.email),
            'role', p.role, 'active', p.active, 'is_self', p.user_id = v,
            'scopes', (SELECT coalesce(jsonb_agg(jsonb_build_object('team', s.team, 'office', s.office, 'active', s.active)
                         ORDER BY s.team, s.office), '[]'::jsonb)
                       FROM public.sgm_operational_scopes s
                      WHERE s.campaign_id = p_campaign_id AND s.user_id = p.user_id))
            ORDER BY p.active DESC, coalesce(r.full_name, u.email)), '[]'::jsonb)
          FROM public.sgm_profiles p JOIN auth.users u ON u.id = p.user_id
          LEFT JOIN public.sgm_access_requests r ON r.user_id = p.user_id));
END $$;

CREATE FUNCTION sgm_internal.decide_access(
    p_campaign_id uuid, p_request_id uuid, p_decision text, p_role text, p_scopes jsonb, p_note text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v uuid := sgm_internal.gestor_or_fail();
    v_req public.sgm_access_requests%ROWTYPE;
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
    v_sc jsonb;
    v_n integer;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.sgm_campaigns WHERE id = p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '23503';
    END IF;
    SELECT * INTO v_req FROM public.sgm_access_requests WHERE id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: solicitacao nao encontrada' USING ERRCODE = '23503'; END IF;
    IF v_req.status <> 'pendente' THEN
        RAISE EXCEPTION 'SGM: esta solicitacao ja foi decidida' USING ERRCODE = '40001';
    END IF;
    IF v_note IS NOT NULL AND length(v_note) > 500 THEN
        RAISE EXCEPTION 'SGM: observacao muito longa' USING ERRCODE = '22023';
    END IF;

    IF p_decision = 'recusar' THEN
        IF v_note IS NULL OR length(v_note) < 5 THEN
            RAISE EXCEPTION 'SGM: informe o motivo da recusa' USING ERRCODE = '22023';
        END IF;
        UPDATE public.sgm_access_requests SET status = 'recusado', decided_by = v, decided_at = now(),
            decision_note = v_note, updated_at = now() WHERE id = p_request_id;
        INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
        VALUES (v_req.user_id, v, 'recusar', jsonb_build_object('status', 'pendente'),
            jsonb_build_object('status', 'recusado', 'note', v_note));
        RETURN jsonb_build_object('status', 'recusado', 'user_id', v_req.user_id);
    END IF;

    IF p_decision IS DISTINCT FROM 'aprovar' OR p_role NOT IN ('gestor','supervisor','encarregado','secretaria_os')
       OR jsonb_typeof(coalesce(p_scopes, '[]'::jsonb)) <> 'array' THEN
        RAISE EXCEPTION 'SGM: decisao invalida' USING ERRCODE = '22023';
    END IF;
    SELECT count(*) INTO v_n FROM jsonb_array_elements(coalesce(p_scopes, '[]'::jsonb));
    IF p_role <> 'gestor' AND v_n = 0 THEN
        RAISE EXCEPTION 'SGM: informe ao menos uma equipe e oficina para este perfil' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_scopes, '[]'::jsonb)) s
                WHERE (s ->> 'team') NOT IN ('Equipe 1','Equipe 2') OR NOT sgm_internal.valid_office(s ->> 'office')) THEN
        RAISE EXCEPTION 'SGM: equipe ou oficina invalida' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.sgm_profiles(user_id, role, active) VALUES (v_req.user_id, p_role, true)
    ON CONFLICT (user_id) DO UPDATE SET role = excluded.role, active = true;
    -- Escopos: os escolhidos ficam ativos; os demais desta campanha ficam inativos.
    UPDATE public.sgm_operational_scopes SET active = false
     WHERE campaign_id = p_campaign_id AND user_id = v_req.user_id;
    FOR v_sc IN SELECT value FROM jsonb_array_elements(coalesce(p_scopes, '[]'::jsonb)) LOOP
        INSERT INTO public.sgm_operational_scopes(campaign_id, user_id, team, office, valid_from, assigned_by)
        VALUES (p_campaign_id, v_req.user_id, v_sc ->> 'team', v_sc ->> 'office', current_date, v)
        ON CONFLICT (campaign_id, user_id, team, office) DO UPDATE
           SET active = true, valid_to = NULL, assigned_by = v, assigned_at = now(),
               valid_from = least(public.sgm_operational_scopes.valid_from, current_date);
    END LOOP;
    UPDATE public.sgm_access_requests SET status = 'aprovado', decided_by = v, decided_at = now(),
        decided_role = p_role, decision_note = v_note, updated_at = now() WHERE id = p_request_id;
    INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
    VALUES (v_req.user_id, v, 'aprovar',
        jsonb_build_object('requested_role', v_req.requested_role, 'requested_team', v_req.requested_team,
                           'requested_offices', to_jsonb(v_req.requested_offices)),
        jsonb_build_object('role', p_role, 'scopes', coalesce(p_scopes, '[]'::jsonb), 'note', v_note));
    RETURN jsonb_build_object('status', 'aprovado', 'user_id', v_req.user_id, 'role', p_role, 'scopes', v_n);
END $$;

CREATE FUNCTION sgm_internal.set_user_active(p_user_id uuid, p_active boolean, p_note text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v uuid := sgm_internal.gestor_or_fail();
    v_prof public.sgm_profiles%ROWTYPE;
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
    IF p_user_id = v THEN
        RAISE EXCEPTION 'SGM: o gestor nao pode desativar a propria conta' USING ERRCODE = '42501';
    END IF;
    IF p_active IS NULL OR v_note IS NULL OR length(v_note) NOT BETWEEN 5 AND 500 THEN
        RAISE EXCEPTION 'SGM: informe o motivo (5 a 500 caracteres)' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_prof FROM public.sgm_profiles WHERE user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: usuario sem perfil no SGM' USING ERRCODE = '23503'; END IF;
    IF v_prof.active = p_active THEN
        RETURN jsonb_build_object('user_id', p_user_id, 'active', p_active, 'changed', false);
    END IF;
    UPDATE public.sgm_profiles SET active = p_active WHERE user_id = p_user_id;
    INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
    VALUES (p_user_id, v, CASE WHEN p_active THEN 'reativar' ELSE 'desativar' END,
        jsonb_build_object('active', v_prof.active, 'role', v_prof.role),
        jsonb_build_object('active', p_active, 'note', v_note));
    RETURN jsonb_build_object('user_id', p_user_id, 'active', p_active, 'changed', true);
END $$;

DO $grants$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['sgm_internal.valid_office(text)','sgm_internal.actor_or_fail()','sgm_internal.gestor_or_fail()',
        'sgm_internal.my_access()','sgm_internal.request_access(text,text,text,text[],text)',
        'sgm_internal.list_access(uuid)','sgm_internal.decide_access(uuid,uuid,text,text,jsonb,text)',
        'sgm_internal.set_user_active(uuid,boolean,text)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
    END LOOP;
END $grants$;

CREATE FUNCTION public.sgm_meu_acesso() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.my_access(); $$;
CREATE FUNCTION public.sgm_solicitar_acesso(p_full_name text, p_role text, p_team text, p_offices text[], p_note text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT sgm_internal.request_access(p_full_name, p_role, p_team, p_offices, p_note); $$;
CREATE FUNCTION public.sgm_listar_acessos(p_campaign_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.list_access(p_campaign_id); $$;
CREATE FUNCTION public.sgm_decidir_acesso(p_campaign_id uuid, p_request_id uuid, p_decision text, p_role text, p_scopes jsonb, p_note text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT sgm_internal.decide_access(p_campaign_id, p_request_id, p_decision, p_role, p_scopes, p_note); $$;
CREATE FUNCTION public.sgm_alterar_usuario_ativo(p_user_id uuid, p_active boolean, p_note text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT sgm_internal.set_user_active(p_user_id, p_active, p_note); $$;

DO $grants2$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['public.sgm_meu_acesso()','public.sgm_solicitar_acesso(text,text,text,text[],text)',
        'public.sgm_listar_acessos(uuid)','public.sgm_decidir_acesso(uuid,uuid,text,text,jsonb,text)',
        'public.sgm_alterar_usuario_ativo(uuid,boolean,text)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
    END LOOP;
END $grants2$;

COMMIT;
