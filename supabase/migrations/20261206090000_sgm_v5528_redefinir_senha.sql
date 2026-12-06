-- SGM / SEINFRA-UFG | V55.28 | Redefinição de senha pelo gestor
-- Decisão do gestor (05/12/2026): sem recuperação por e-mail. O gestor redefine a senha
-- (senha provisória gerada pela Edge Function sgm-redefinir-senha, que usa a chave de
-- administrador SÓ no servidor) e a pessoa é obrigada a criar uma senha nova no 1º acesso.
-- Este SQL autoriza (só gestor, nunca a própria conta), marca a troca obrigatória e audita.

BEGIN;

ALTER TABLE public.sgm_access_events DROP CONSTRAINT sgm_access_events_action_check;
ALTER TABLE public.sgm_access_events ADD CONSTRAINT sgm_access_events_action_check
    CHECK (action IN ('solicitar','aprovar','recusar','desativar','reativar','redefinir_senha','trocar_senha'));

CREATE TABLE public.sgm_password_flags (
    user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    must_change boolean NOT NULL DEFAULT true,
    set_by uuid NOT NULL REFERENCES auth.users(id),
    set_at timestamptz NOT NULL DEFAULT now(),
    changed_at timestamptz
);
ALTER TABLE public.sgm_password_flags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sgm_password_flags FROM PUBLIC, anon, authenticated;

-- Chamada pela Edge Function com o login do gestor, ANTES de trocar a senha no Auth.
CREATE FUNCTION sgm_internal.prepare_password_reset(p_user_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v uuid := sgm_internal.gestor_or_fail(); v_email text;
BEGIN
    IF p_user_id IS NULL OR p_user_id = v THEN
        RAISE EXCEPTION 'SGM: o gestor troca a propria senha pelo fluxo normal' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.sgm_profiles WHERE user_id = p_user_id) THEN
        RAISE EXCEPTION 'SGM: usuario sem perfil no SGM' USING ERRCODE = '23503';
    END IF;
    SELECT email INTO v_email FROM auth.users WHERE id = p_user_id;
    INSERT INTO public.sgm_password_flags(user_id, must_change, set_by, set_at, changed_at)
    VALUES (p_user_id, true, v, now(), NULL)
    ON CONFLICT (user_id) DO UPDATE SET must_change = true, set_by = v, set_at = now(), changed_at = NULL;
    INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
    VALUES (p_user_id, v, 'redefinir_senha', NULL, jsonb_build_object('must_change', true));
    RETURN jsonb_build_object('user_id', p_user_id, 'email', v_email);
END $$;

-- A própria pessoa avisa que criou a senha nova (depois de auth.updateUser).
CREATE FUNCTION sgm_internal.password_changed() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v uuid := sgm_internal.actor_or_fail(); v_era boolean;
BEGIN
    SELECT must_change INTO v_era FROM public.sgm_password_flags WHERE user_id = v FOR UPDATE;
    IF coalesce(v_era, false) THEN
        UPDATE public.sgm_password_flags SET must_change = false, changed_at = now() WHERE user_id = v;
        INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
        VALUES (v, v, 'trocar_senha', jsonb_build_object('must_change', true), jsonb_build_object('must_change', false));
    END IF;
    RETURN jsonb_build_object('changed', coalesce(v_era, false));
END $$;

CREATE OR REPLACE FUNCTION sgm_internal.my_access() RETURNS jsonb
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
        'decision_note', CASE WHEN v_req.status = 'recusado' THEN v_req.decision_note END,
        'must_change_password', coalesce((SELECT f.must_change FROM public.sgm_password_flags f WHERE f.user_id = v), false));
END $$;

DO $grants$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['sgm_internal.prepare_password_reset(uuid)','sgm_internal.password_changed()','sgm_internal.my_access()'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
    END LOOP;
END $grants$;

CREATE FUNCTION public.sgm_preparar_redefinicao_senha(p_user_id uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.prepare_password_reset(p_user_id); $$;
CREATE FUNCTION public.sgm_senha_trocada() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.password_changed(); $$;
REVOKE ALL ON FUNCTION public.sgm_preparar_redefinicao_senha(uuid), public.sgm_senha_trocada() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_preparar_redefinicao_senha(uuid), public.sgm_senha_trocada() TO authenticated;

COMMIT;
