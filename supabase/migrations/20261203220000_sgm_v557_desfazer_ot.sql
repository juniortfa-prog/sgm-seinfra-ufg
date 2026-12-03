-- SGM / SEINFRA-UFG | V55.16 | Desfazer OT (rede de segurança da geração em lote)
-- Somente o gestor. Só desfaz OT que ainda não começou: sem atendimento
-- registrado, sem conferência/finalização, em rascunho ou programada e fora de
-- roteiro aprovado. A OT NÃO é apagada: passa a "cancelada", sai do roteiro e
-- libera as OS para nova OT. Roteiros que ficarem vazios (não aprovados) são
-- removidos. Tudo em UMA transação, com revisão otimista e auditoria.

BEGIN;

CREATE FUNCTION sgm_internal.cancel_work_orders(
    p_campaign_id uuid,
    p_items jsonb,
    p_reason text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $cancel$
DECLARE
    v_actor uuid;
    v_role text;
    v_reason text := btrim(coalesce(p_reason, ''));
    v_item jsonb;
    v_id uuid;
    v_rev bigint;
    v_ot public.sgm_work_orders%ROWTYPE;
    v_route public.sgm_routes%ROWTYPE;
    v_route_id uuid;
    v_os jsonb;
    v_routes uuid[] := '{}';
    v_removed integer := 0;
    v_n integer;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active IS TRUE;
    IF v_role IS DISTINCT FROM 'gestor' THEN
        RAISE EXCEPTION 'SGM: somente o gestor desfaz OT' USING ERRCODE = '42501';
    END IF;
    IF p_campaign_id IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 300 THEN
        RAISE EXCEPTION 'SGM: informe de 1 a 300 OT para desfazer' USING ERRCODE = '22023';
    END IF;
    IF length(v_reason) NOT BETWEEN 10 AND 500 THEN
        RAISE EXCEPTION 'SGM: informe o motivo (10 a 500 caracteres)' USING ERRCODE = '22023';
    END IF;
    SELECT count(*) - count(DISTINCT x ->> 'work_order_id') INTO v_n FROM jsonb_array_elements(p_items) x;
    IF v_n <> 0 THEN
        RAISE EXCEPTION 'SGM: OT repetida no pedido' USING ERRCODE = '22023';
    END IF;

    -- Ordem estável de locks (por id) evita impasse entre gestores simultâneos.
    FOR v_item IN SELECT x FROM jsonb_array_elements(p_items) x ORDER BY x ->> 'work_order_id' LOOP
        BEGIN
            v_id := (v_item ->> 'work_order_id')::uuid;
            v_rev := (v_item ->> 'revision')::bigint;
        EXCEPTION WHEN others THEN
            RAISE EXCEPTION 'SGM: item invalido no pedido' USING ERRCODE = '22023';
        END;
        SELECT * INTO v_ot FROM public.sgm_work_orders
         WHERE campaign_id = p_campaign_id AND id = v_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'SGM: OT nao encontrada nesta campanha' USING ERRCODE = '23503';
        END IF;
        IF v_ot.revision IS DISTINCT FROM v_rev THEN
            RAISE EXCEPTION 'SGM: a OT foi alterada por outra pessoa; recarregue' USING ERRCODE = '40001';
        END IF;
        IF v_ot.state NOT IN ('rascunho','programada') OR v_ot.checked_at IS NOT NULL THEN
            RAISE EXCEPTION 'SGM: so e possivel desfazer OT que ainda nao comecou' USING ERRCODE = '23514';
        END IF;
        IF EXISTS (SELECT 1 FROM public.sgm_execution_entries e
                    WHERE e.campaign_id = p_campaign_id AND e.work_order_id = v_id) THEN
            RAISE EXCEPTION 'SGM: OT com atendimento registrado nao pode ser desfeita' USING ERRCODE = '23514';
        END IF;

        v_route_id := NULL;
        SELECT route_id INTO v_route_id FROM public.sgm_route_items
         WHERE campaign_id = p_campaign_id AND work_order_id = v_id FOR UPDATE;
        IF v_route_id IS NOT NULL THEN
            SELECT * INTO v_route FROM public.sgm_routes
             WHERE campaign_id = p_campaign_id AND id = v_route_id FOR UPDATE;
            IF v_route.review = 'aprovado' THEN
                RAISE EXCEPTION 'SGM: a OT esta em roteiro aprovado; reabra o roteiro antes' USING ERRCODE = '23514';
            END IF;
            DELETE FROM public.sgm_route_items WHERE campaign_id = p_campaign_id AND work_order_id = v_id;
            UPDATE public.sgm_routes SET revision = revision + 1, updated_at = now()
             WHERE campaign_id = p_campaign_id AND id = v_route_id;
            IF NOT v_route_id = ANY(v_routes) THEN v_routes := v_routes || v_route_id; END IF;
        END IF;

        SELECT coalesce(jsonb_agg(os_id ORDER BY os_id), '[]'::jsonb) INTO v_os
          FROM public.sgm_work_order_orders WHERE campaign_id = p_campaign_id AND work_order_id = v_id;
        DELETE FROM public.sgm_work_order_orders WHERE campaign_id = p_campaign_id AND work_order_id = v_id;

        UPDATE public.sgm_work_orders SET state = 'cancelada', revision = revision + 1, updated_at = now()
         WHERE campaign_id = p_campaign_id AND id = v_id;

        INSERT INTO public.sgm_operational_events
            (campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
        VALUES (p_campaign_id, 'OT', v_id::text, 'desfazer_ot',
            jsonb_build_object('state', v_ot.state, 'revision', v_ot.revision, 'route_id', v_route_id,
                'os_ids', v_os, 'team', v_ot.team, 'office', v_ot.office, 'location_label', v_ot.location_label),
            jsonb_build_object('state', 'cancelada', 'revision', v_ot.revision + 1, 'reason', v_reason),
            v_actor);
        v_removed := v_removed + 1;
    END LOOP;

    -- Roteiros esvaziados (e não aprovados) deixam de existir.
    FOR v_route IN SELECT * FROM public.sgm_routes r
                    WHERE r.campaign_id = p_campaign_id AND r.id = ANY(v_routes)
                      AND r.review <> 'aprovado'
                      AND NOT EXISTS (SELECT 1 FROM public.sgm_route_items i
                                       WHERE i.campaign_id = r.campaign_id AND i.route_id = r.id)
    LOOP
        DELETE FROM public.sgm_routes WHERE campaign_id = p_campaign_id AND id = v_route.id;
        INSERT INTO public.sgm_operational_events
            (campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
        VALUES (p_campaign_id, 'ROTEIRO', v_route.id::text, 'remover_roteiro_vazio',
            jsonb_build_object('planned_for', v_route.planned_for, 'team', v_route.team,
                'office', v_route.office, 'review', v_route.review, 'revision', v_route.revision),
            jsonb_build_object('reason', v_reason), v_actor);
    END LOOP;

    RETURN jsonb_build_object('campaign_id', p_campaign_id, 'cancelled', v_removed,
        'routes_touched', cardinality(v_routes));
END;
$cancel$;
REVOKE ALL ON FUNCTION sgm_internal.cancel_work_orders(uuid,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.cancel_work_orders(uuid,jsonb,text) TO authenticated;

CREATE FUNCTION public.sgm_desfazer_ots(p_campaign_id uuid, p_items jsonb, p_reason text)
RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $rpc$ SELECT sgm_internal.cancel_work_orders(p_campaign_id, p_items, p_reason); $rpc$;
REVOKE ALL ON FUNCTION public.sgm_desfazer_ots(uuid,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_desfazer_ots(uuid,jsonb,text) TO authenticated;

COMMIT;
