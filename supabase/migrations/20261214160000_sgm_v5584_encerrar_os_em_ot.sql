-- SGM V55.84 — Encerrar pela ficha também a OS que está numa OT aberta.
-- Decisão do gestor (14/12/2026): a OS pode ser encerrada direto na ficha, mesmo programada.
-- A OS sai da OT (o vínculo fica na auditoria) e recebe o encerramento normal da ficha.
-- Se a OT ficar sem nenhuma OS e sem atendimento registrado, ela é cancelada e sai do roteiro
-- (roteiro vazio e não aprovado é removido), como em "Desfazer OT".
-- Reabrir a OS (gestor) não devolve a OS à OT: ela volta ao Banco de OS.
BEGIN;

CREATE OR REPLACE FUNCTION sgm_internal.encerrar_os_ficha(p_campaign_id uuid, p_os_id text, p_tipo text, p_motivo text, p_dia date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_actor uuid := sgm_internal.actor_or_fail(); v_role text; v_motivo text := btrim(coalesce(p_motivo, ''));
    v_ot public.sgm_work_orders%ROWTYPE; v_route_id uuid; v_review text; v_restantes integer; v_ots jsonb := '[]'::jsonb;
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

    -- V55.84: tira a OS das OT abertas (ordem estável de bloqueio, por id).
    FOR v_ot IN SELECT wo.* FROM public.sgm_work_order_orders l
                  JOIN public.sgm_work_orders wo ON wo.campaign_id = l.campaign_id AND wo.id = l.work_order_id
                 WHERE l.campaign_id = p_campaign_id AND l.os_id = p_os_id AND wo.state NOT IN ('concluida','cancelada')
                 ORDER BY wo.id FOR UPDATE OF wo LOOP
        DELETE FROM public.sgm_work_order_orders WHERE campaign_id = p_campaign_id AND work_order_id = v_ot.id AND os_id = p_os_id;
        SELECT count(*) INTO v_restantes FROM public.sgm_work_order_orders WHERE campaign_id = p_campaign_id AND work_order_id = v_ot.id;
        INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
        VALUES (p_campaign_id, 'VINCULO_OS_OT', p_os_id, 'desvincular_os',
            jsonb_build_object('work_order_id', v_ot.id, 'state', v_ot.state, 'revision', v_ot.revision),
            jsonb_build_object('reason', 'OS encerrada pela ficha', 'os_restantes', v_restantes), v_actor);
        IF v_restantes = 0 AND NOT EXISTS (SELECT 1 FROM public.sgm_execution_entries e
                                            WHERE e.campaign_id = p_campaign_id AND e.work_order_id = v_ot.id) THEN
            v_route_id := NULL;
            SELECT ri.route_id INTO v_route_id FROM public.sgm_route_items ri
             WHERE ri.campaign_id = p_campaign_id AND ri.work_order_id = v_ot.id FOR UPDATE;
            IF v_route_id IS NOT NULL THEN
                DELETE FROM public.sgm_route_items WHERE campaign_id = p_campaign_id AND work_order_id = v_ot.id;
                UPDATE public.sgm_routes SET revision = revision + 1, updated_at = now()
                 WHERE campaign_id = p_campaign_id AND id = v_route_id RETURNING review INTO v_review;
                IF v_review IS DISTINCT FROM 'aprovado' AND NOT EXISTS (SELECT 1 FROM public.sgm_route_items
                        WHERE campaign_id = p_campaign_id AND route_id = v_route_id) THEN
                    DELETE FROM public.sgm_routes WHERE campaign_id = p_campaign_id AND id = v_route_id;
                END IF;
            END IF;
            UPDATE public.sgm_work_orders SET state = 'cancelada', revision = revision + 1, updated_at = now()
             WHERE campaign_id = p_campaign_id AND id = v_ot.id;
            INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
            VALUES (p_campaign_id, 'OT', v_ot.id::text, 'desfazer_ot',
                jsonb_build_object('state', v_ot.state, 'revision', v_ot.revision, 'route_id', v_route_id, 'os_ids', jsonb_build_array(p_os_id)),
                jsonb_build_object('state', 'cancelada', 'revision', v_ot.revision + 1, 'reason', 'OT esvaziada: OS encerrada pela ficha'), v_actor);
            v_ots := v_ots || jsonb_build_object('work_order_id', v_ot.id, 'cancelada', true);
        ELSE
            UPDATE public.sgm_work_orders SET revision = revision + 1, updated_at = now()
             WHERE campaign_id = p_campaign_id AND id = v_ot.id;
            v_ots := v_ots || jsonb_build_object('work_order_id', v_ot.id, 'cancelada', false);
        END IF;
    END LOOP;

    BEGIN
        INSERT INTO public.sgm_os_encerramentos(campaign_id, os_id, tipo, motivo, dia, encerrado_por)
        VALUES (p_campaign_id, p_os_id, p_tipo, v_motivo, p_dia, v_actor);
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'SGM: esta OS ja foi encerrada' USING ERRCODE = '23505';
    END;
    INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (p_campaign_id, 'OS', p_os_id, 'encerrar_os_ficha', NULL,
        jsonb_build_object('tipo', p_tipo, 'motivo', v_motivo, 'dia', p_dia, 'ots', v_ots), v_actor);
    RETURN jsonb_build_object('os_id', p_os_id, 'tipo', p_tipo, 'motivo', v_motivo, 'dia', p_dia,
        'por', sgm_internal.person_label(v_actor), 'ots', v_ots);
END $$;

REVOKE ALL ON FUNCTION sgm_internal.encerrar_os_ficha(uuid, text, text, text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.encerrar_os_ficha(uuid, text, text, text, date) TO authenticated;

COMMIT;
