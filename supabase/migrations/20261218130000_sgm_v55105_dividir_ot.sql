-- SGM V55.105 — Dividir OT grande (refrigeração: uma OT = o dia de uma frente, até 8 h).
-- A OT original fica com as OS que não foram escolhidas; cada lote vira uma OT nova
-- em rascunho, sem data ("A programar"), com a mesma equipe, oficina e local.
-- Não mexe em OS concluídas, com apontamento de execução ou com relato aguardando.

CREATE OR REPLACE FUNCTION sgm_internal.dividir_ot(p_campaign_id uuid, p_work_order_id uuid,
    p_expected_revision bigint, p_lotes jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor uuid := sgm_internal.actor_or_fail();
    v_role text;
    v_ot public.sgm_work_orders%ROWTYPE;
    v_lote jsonb;
    v_ids text[];
    v_todos text[] := '{}';
    v_nova uuid;
    v_novas uuid[] := '{}';
    v_total integer;
BEGIN
    SELECT p.role INTO v_role FROM public.sgm_profiles p WHERE p.user_id = v_actor AND p.active;
    IF v_role IS NULL OR v_role NOT IN ('gestor', 'supervisor') THEN
        RAISE EXCEPTION 'SGM: apenas Gestor ou Supervisor dividem OT' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_ot FROM public.sgm_work_orders w
     WHERE w.campaign_id = p_campaign_id AND w.id = p_work_order_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: OT nao encontrada' USING ERRCODE = '23503'; END IF;
    IF v_ot.state NOT IN ('rascunho', 'programada') OR v_ot.checked_at IS NOT NULL THEN
        RAISE EXCEPTION 'SGM: so OT aberta pode ser dividida' USING ERRCODE = '55000';
    END IF;
    IF p_expected_revision IS NULL OR v_ot.revision <> p_expected_revision THEN
        RAISE EXCEPTION 'SGM: a OT mudou desde a ultima leitura; atualize a tela' USING ERRCODE = '40001';
    END IF;

    IF jsonb_typeof(p_lotes) <> 'array' OR jsonb_array_length(p_lotes) NOT BETWEEN 1 AND 30 THEN
        RAISE EXCEPTION 'SGM: informe de 1 a 30 lotes' USING ERRCODE = '22023';
    END IF;
    FOR v_lote IN SELECT value FROM jsonb_array_elements(p_lotes) LOOP
        IF jsonb_typeof(v_lote) <> 'array' OR jsonb_array_length(v_lote) NOT BETWEEN 1 AND 100
           OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_lote) e WHERE jsonb_typeof(e) <> 'string') THEN
            RAISE EXCEPTION 'SGM: lote invalido' USING ERRCODE = '22023';
        END IF;
        v_todos := v_todos || ARRAY(SELECT jsonb_array_elements_text(v_lote));
    END LOOP;
    IF (SELECT count(DISTINCT x) FROM unnest(v_todos) x) <> cardinality(v_todos) THEN
        RAISE EXCEPTION 'SGM: OS repetida entre os lotes' USING ERRCODE = '22023';
    END IF;
    IF (SELECT count(*) FROM public.sgm_work_order_orders l
         WHERE l.campaign_id = p_campaign_id AND l.work_order_id = p_work_order_id AND l.os_id = ANY(v_todos)) <> cardinality(v_todos) THEN
        RAISE EXCEPTION 'SGM: uma OS do lote nao pertence a esta OT' USING ERRCODE = '22023';
    END IF;
    SELECT count(*) INTO v_total FROM public.sgm_work_order_orders l
     WHERE l.campaign_id = p_campaign_id AND l.work_order_id = p_work_order_id;
    IF v_total <= cardinality(v_todos) THEN
        RAISE EXCEPTION 'SGM: a OT original precisa ficar com ao menos uma OS' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.sgm_order_progress p WHERE p.campaign_id = p_campaign_id AND p.os_id = ANY(v_todos) AND p.state = 'concluida')
       OR EXISTS (SELECT 1 FROM public.sgm_execution_entries e WHERE e.campaign_id = p_campaign_id AND e.work_order_id = p_work_order_id AND e.os_id = ANY(v_todos))
       OR EXISTS (SELECT 1 FROM public.sgm_field_reports f WHERE f.campaign_id = p_campaign_id AND f.os_id = ANY(v_todos) AND f.status = 'aguardando') THEN
        RAISE EXCEPTION 'SGM: so OS ainda sem atendimento podem mudar de OT' USING ERRCODE = '55000';
    END IF;

    FOR v_lote IN SELECT value FROM jsonb_array_elements(p_lotes) LOOP
        v_ids := ARRAY(SELECT jsonb_array_elements_text(v_lote));
        INSERT INTO public.sgm_work_orders (campaign_id, team, office, location_label, title, state, created_by)
        VALUES (p_campaign_id, v_ot.team, v_ot.office, v_ot.location_label, v_ot.title, 'rascunho', v_actor)
        RETURNING id INTO v_nova;
        UPDATE public.sgm_work_order_orders
           SET work_order_id = v_nova, linked_by = v_actor, linked_at = now()
         WHERE campaign_id = p_campaign_id AND work_order_id = p_work_order_id AND os_id = ANY(v_ids);
        INSERT INTO public.sgm_operational_events (campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
        VALUES (p_campaign_id, 'OT', v_nova::text, 'criar_ot', NULL,
                jsonb_build_object('id', v_nova, 'state', 'rascunho', 'team', v_ot.team, 'office', v_ot.office,
                  'location_label', v_ot.location_label, 'title', v_ot.title, 'os_ids', to_jsonb(v_ids), 'dividida_de', p_work_order_id), v_actor);
        v_novas := v_novas || v_nova;
    END LOOP;

    UPDATE public.sgm_work_orders SET revision = revision + 1, updated_at = now()
     WHERE campaign_id = p_campaign_id AND id = p_work_order_id;
    INSERT INTO public.sgm_operational_events (campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (p_campaign_id, 'OT', p_work_order_id::text, 'dividir_ot',
            jsonb_build_object('revision', v_ot.revision, 'os_count', v_total),
            jsonb_build_object('revision', v_ot.revision + 1, 'os_count', v_total - cardinality(v_todos),
              'novas_ot', to_jsonb(v_novas), 'lotes', p_lotes), v_actor);

    RETURN jsonb_build_object('original', p_work_order_id, 'ficaram', v_total - cardinality(v_todos),
        'novas', to_jsonb(v_novas));
END $$;
REVOKE ALL ON FUNCTION sgm_internal.dividir_ot(uuid,uuid,bigint,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.dividir_ot(uuid,uuid,bigint,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.sgm_dividir_ot(p_campaign_id uuid, p_work_order_id uuid,
    p_expected_revision bigint, p_lotes jsonb)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$ SELECT sgm_internal.dividir_ot(p_campaign_id, p_work_order_id, p_expected_revision, p_lotes) $$;
REVOKE ALL ON FUNCTION public.sgm_dividir_ot(uuid,uuid,bigint,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_dividir_ot(uuid,uuid,bigint,jsonb) TO authenticated;
