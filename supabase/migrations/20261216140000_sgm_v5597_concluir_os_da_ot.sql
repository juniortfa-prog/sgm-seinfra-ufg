-- SGM V55.97 — Finalizar OT: abrir a OT, escolher quais OS concluir e devolver as outras ao Banco de OS.
-- RPC sgm_concluir_os_da_ot(campanha, OT, OS escolhidas, dia, responsável, devolver):
--   * conclui só as OS escolhidas (mesma liberação da V55.96: qualquer OT aberta, qualquer perfil menos Acompanhamento);
--   * com "devolver", as OS abertas NÃO escolhidas saem da OT e voltam para o Banco de OS (auditado);
--   * quando todas as OS que ficaram na OT estão concluídas, a OT se conclui sozinha (regra do close_os).
BEGIN;

CREATE OR REPLACE FUNCTION sgm_internal.concluir_os_da_ot(p_campaign_id uuid, p_work_order_id uuid, p_os_ids text[],
    p_work_day date, p_responsible text, p_devolver boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_role text; v_ot public.sgm_work_orders%ROWTYPE;
    v_resp text := nullif(btrim(coalesce(p_responsible, '')), ''); v_sel text[]; v_items jsonb;
    v_devolvidas int := 0; v_os text; v_estado text;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role = 'acompanhamento' THEN
        RAISE EXCEPTION 'SGM: perfil sem autorizacao para concluir OS' USING ERRCODE = '42501';
    END IF;
    IF p_work_day IS NULL OR p_work_day > sgm_internal.today_br() OR p_work_day < sgm_internal.today_br() - 60 THEN
        RAISE EXCEPTION 'SGM: a data da conclusao deve ser hoje ou ate 60 dias atras' USING ERRCODE = '22023';
    END IF;
    IF v_resp IS NOT NULL AND length(v_resp) > 200 THEN
        RAISE EXCEPTION 'SGM: responsavel muito longo' USING ERRCODE = '22023';
    END IF;
    SELECT array_agg(DISTINCT x ORDER BY x) INTO v_sel FROM unnest(coalesce(p_os_ids, '{}')) x WHERE btrim(x) <> '';
    IF v_sel IS NULL OR cardinality(v_sel) NOT BETWEEN 1 AND 500 THEN
        RAISE EXCEPTION 'SGM: marque ao menos uma OS para concluir' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_ot FROM public.sgm_work_orders WHERE campaign_id = p_campaign_id AND id = p_work_order_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: OT nao encontrada' USING ERRCODE = '23503'; END IF;
    IF v_ot.state IN ('concluida','cancelada') THEN RAISE EXCEPTION 'SGM: esta OT ja esta encerrada' USING ERRCODE = '23514'; END IF;
    -- Toda OS escolhida precisa estar nesta OT e ainda aberta.
    IF EXISTS (SELECT 1 FROM unnest(v_sel) s(os_id) WHERE NOT EXISTS (
            SELECT 1 FROM public.sgm_work_order_orders l
              LEFT JOIN public.sgm_order_progress p ON p.campaign_id = l.campaign_id AND p.os_id = l.os_id
             WHERE l.campaign_id = p_campaign_id AND l.work_order_id = p_work_order_id AND l.os_id = s.os_id
               AND p.state IS DISTINCT FROM 'concluida')) THEN
        RAISE EXCEPTION 'SGM: alguma OS marcada nao esta aberta nesta OT; atualize a tela' USING ERRCODE = '40001';
    END IF;

    -- Devolve ao Banco de OS as abertas não escolhidas.
    IF coalesce(p_devolver, false) THEN
        FOR v_os, v_estado IN SELECT l.os_id, p.state FROM public.sgm_work_order_orders l
              LEFT JOIN public.sgm_order_progress p ON p.campaign_id = l.campaign_id AND p.os_id = l.os_id
             WHERE l.campaign_id = p_campaign_id AND l.work_order_id = p_work_order_id
               AND p.state IS DISTINCT FROM 'concluida' AND NOT (l.os_id = ANY (v_sel))
             ORDER BY l.os_id LOOP
            DELETE FROM public.sgm_work_order_orders
             WHERE campaign_id = p_campaign_id AND work_order_id = p_work_order_id AND os_id = v_os;
            INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
            VALUES (p_campaign_id, 'VINCULO_OS_OT', v_os, 'desvincular_os',
                jsonb_build_object('work_order_id', p_work_order_id, 'state', v_ot.state, 'revision', v_ot.revision, 'os_state', v_estado),
                jsonb_build_object('reason', 'Nao executada: devolvida ao Banco de OS ao finalizar a OT'), v_actor);
            v_devolvidas := v_devolvidas + 1;
        END LOOP;
        IF v_devolvidas > 0 THEN
            UPDATE public.sgm_work_orders SET revision = revision + 1, updated_at = now()
             WHERE campaign_id = p_campaign_id AND id = p_work_order_id RETURNING * INTO v_ot;
        END IF;
    END IF;

    SELECT jsonb_agg(jsonb_build_object('os_id', s.os_id, 'os_revision', coalesce(p.revision, 0)) ORDER BY s.os_id) INTO v_items
      FROM unnest(v_sel) s(os_id)
      LEFT JOIN public.sgm_order_progress p ON p.campaign_id = p_campaign_id AND p.os_id = s.os_id;
    PERFORM set_config('sgm.conclusao_livre', to_char(transaction_timestamp(), 'YYYYMMDDHH24MISSUS'), true);
    PERFORM sgm_internal.complete_os_batch(p_campaign_id, p_work_order_id, v_items, p_work_day, 'concluida',
        'Conclusao de OS escolhidas da OT', NULL, coalesce(v_resp, left(sgm_internal.person_label(v_actor), 200)), v_ot.revision, gen_random_uuid());
    PERFORM set_config('sgm.conclusao_livre', '', true);
    RETURN jsonb_build_object('concluidas', cardinality(v_sel), 'devolvidas', v_devolvidas,
        'ot_state', (SELECT state FROM public.sgm_work_orders WHERE campaign_id = p_campaign_id AND id = p_work_order_id));
END $$;

CREATE OR REPLACE FUNCTION public.sgm_concluir_os_da_ot(p_campaign_id uuid, p_work_order_id uuid, p_os_ids text[],
    p_work_day date, p_responsible text, p_devolver boolean)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT sgm_internal.concluir_os_da_ot(p_campaign_id, p_work_order_id, p_os_ids, p_work_day, p_responsible, p_devolver); $$;

REVOKE ALL ON FUNCTION sgm_internal.concluir_os_da_ot(uuid,uuid,text[],date,text,boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sgm_concluir_os_da_ot(uuid,uuid,text[],date,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.concluir_os_da_ot(uuid,uuid,text[],date,text,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_concluir_os_da_ot(uuid,uuid,text[],date,text,boolean) TO authenticated;

COMMIT;
