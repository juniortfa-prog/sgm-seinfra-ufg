-- SGM V55.53 — Encerrar uma OS direto na ficha (gestor e supervisor), sem precisar de OT.
-- Para OS que não serão feitas (dados confusos, duplicada, já resolvida, fora do escopo) ou que já
-- foram feitas fora da programação. O registro original da OS não muda: o encerramento fica numa
-- tabela própria, com quem, quando e o motivo, e pode ser desfeito pelo gestor.
-- OS que está numa OT aberta é concluída pela OT (Concluir OT ou dentro da OT), não por aqui.
BEGIN;

CREATE TABLE public.sgm_os_encerramentos (
    campaign_id uuid NOT NULL REFERENCES public.sgm_campaigns(id),
    os_id text NOT NULL,
    tipo text NOT NULL CHECK (tipo IN ('executada','sem_execucao')),
    motivo text NOT NULL CHECK (length(btrim(motivo)) BETWEEN 5 AND 500),
    dia date NOT NULL,
    encerrado_por uuid NOT NULL REFERENCES auth.users(id),
    encerrado_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (campaign_id, os_id),
    FOREIGN KEY (campaign_id, os_id) REFERENCES public.sgm_orders(campaign_id, os_id)
);
ALTER TABLE public.sgm_os_encerramentos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sgm_os_encerramentos FROM PUBLIC, anon, authenticated;

CREATE FUNCTION sgm_internal.encerrar_os_ficha(p_campaign_id uuid, p_os_id text, p_tipo text, p_motivo text, p_dia date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_role text; v_motivo text := btrim(coalesce(p_motivo, '')); v_ot text;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor') THEN
        RAISE EXCEPTION 'SGM: somente gestor ou supervisor encerram OS pela ficha' USING ERRCODE = '42501';
    END IF;
    IF p_tipo NOT IN ('executada','sem_execucao') THEN RAISE EXCEPTION 'SGM: escolha como a OS foi encerrada' USING ERRCODE = '22023'; END IF;
    IF length(v_motivo) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'SGM: escreva o motivo (de 5 a 500 caracteres)' USING ERRCODE = '22023'; END IF;
    IF p_dia IS NULL OR p_dia > sgm_internal.today_br() OR p_dia < sgm_internal.today_br() - 365 THEN
        RAISE EXCEPTION 'SGM: a data deve ser hoje ou ate um ano atras' USING ERRCODE = '22023';
    END IF;
    PERFORM 1 FROM public.sgm_orders WHERE campaign_id = p_campaign_id AND os_id = p_os_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: OS nao encontrada' USING ERRCODE = '23503'; END IF;
    IF EXISTS (SELECT 1 FROM public.sgm_order_progress WHERE campaign_id = p_campaign_id AND os_id = p_os_id AND state = 'concluida') THEN
        RAISE EXCEPTION 'SGM: esta OS ja esta concluida' USING ERRCODE = '23514';
    END IF;
    SELECT wo.title INTO v_ot FROM public.sgm_work_order_orders l
      JOIN public.sgm_work_orders wo ON wo.campaign_id = l.campaign_id AND wo.id = l.work_order_id
     WHERE l.campaign_id = p_campaign_id AND l.os_id = p_os_id AND wo.state NOT IN ('concluida','cancelada') LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'SGM: esta OS esta numa OT aberta; conclua pela OT (Execucao, Concluir OT)' USING ERRCODE = '23514';
    END IF;
    BEGIN
        INSERT INTO public.sgm_os_encerramentos(campaign_id, os_id, tipo, motivo, dia, encerrado_por)
        VALUES (p_campaign_id, p_os_id, p_tipo, v_motivo, p_dia, v_actor);
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'SGM: esta OS ja foi encerrada' USING ERRCODE = '23505';
    END;
    INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (p_campaign_id, 'OS', p_os_id, 'encerrar_os_ficha', NULL,
        jsonb_build_object('tipo', p_tipo, 'motivo', v_motivo, 'dia', p_dia), v_actor);
    RETURN jsonb_build_object('os_id', p_os_id, 'tipo', p_tipo, 'motivo', v_motivo, 'dia', p_dia, 'por', sgm_internal.person_label(v_actor));
END $$;

CREATE FUNCTION sgm_internal.reabrir_os_ficha(p_campaign_id uuid, p_os_id text, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := sgm_internal.gestor_or_fail(); v_antes public.sgm_os_encerramentos%ROWTYPE; v_motivo text := btrim(coalesce(p_motivo, ''));
BEGIN
    IF length(v_motivo) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'SGM: escreva o motivo (de 5 a 500 caracteres)' USING ERRCODE = '22023'; END IF;
    DELETE FROM public.sgm_os_encerramentos WHERE campaign_id = p_campaign_id AND os_id = p_os_id RETURNING * INTO v_antes;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: esta OS nao esta encerrada pela ficha' USING ERRCODE = '23503'; END IF;
    INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (p_campaign_id, 'OS', p_os_id, 'reabrir_os_ficha', to_jsonb(v_antes), jsonb_build_object('motivo', v_motivo), v_actor);
    RETURN jsonb_build_object('os_id', p_os_id, 'reaberta', true);
END $$;

-- Lista para a interface (todos os perfis da operação).
CREATE FUNCTION sgm_internal.listar_os_encerradas(p_campaign_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_role text;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') THEN
        RAISE EXCEPTION 'SGM: perfil sem acesso' USING ERRCODE = '42501';
    END IF;
    RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('os_id', e.os_id, 'tipo', e.tipo, 'motivo', e.motivo, 'dia', e.dia,
        'por', sgm_internal.person_label(e.encerrado_por), 'em', e.encerrado_em) ORDER BY e.os_id), '[]'::jsonb)
      FROM public.sgm_os_encerramentos e WHERE e.campaign_id = p_campaign_id);
END $$;

CREATE FUNCTION public.sgm_encerrar_os_ficha(p_campaign_id uuid, p_os_id text, p_tipo text, p_motivo text, p_dia date)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.encerrar_os_ficha(p_campaign_id, p_os_id, p_tipo, p_motivo, p_dia); $$;
CREATE FUNCTION public.sgm_reabrir_os_ficha(p_campaign_id uuid, p_os_id text, p_motivo text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.reabrir_os_ficha(p_campaign_id, p_os_id, p_motivo); $$;
CREATE FUNCTION public.sgm_listar_os_encerradas(p_campaign_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.listar_os_encerradas(p_campaign_id); $$;

DO $grants$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['sgm_internal.encerrar_os_ficha(uuid,text,text,text,date)','sgm_internal.reabrir_os_ficha(uuid,text,text)',
        'sgm_internal.listar_os_encerradas(uuid)','public.sgm_encerrar_os_ficha(uuid,text,text,text,date)',
        'public.sgm_reabrir_os_ficha(uuid,text,text)','public.sgm_listar_os_encerradas(uuid)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
    END LOOP;
END $grants$;

COMMIT;
