-- SGM / SEINFRA-UFG | V55.23 | Desativar/reativar usuário sem motivo obrigatório
-- Decisão do gestor (05/12/2026): o motivo passa a ser opcional. A auditoria continua
-- registrando quem, quando e o estado anterior/novo (sgm_access_events).

BEGIN;

CREATE OR REPLACE FUNCTION sgm_internal.set_user_active(p_user_id uuid, p_active boolean, p_note text)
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
    IF p_active IS NULL OR (v_note IS NOT NULL AND length(v_note) > 500) THEN
        RAISE EXCEPTION 'SGM: dados invalidos (observacao ate 500 caracteres)' USING ERRCODE = '22023';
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

COMMIT;
