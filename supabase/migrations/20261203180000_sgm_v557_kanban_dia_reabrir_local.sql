-- SGM SEINFRA/UFG | V55.7 | Etapa 3D.20 | KANBAN COMPLETO COM BANCO
-- 1) Mover OT para um DIA: usa o roteiro do dia (mesma equipe/oficina) ou o cria.
-- 2) Reabrir roteiro APROVADO para ajuste, com justificativa auditada.
-- Reaproveita create_route/place_work_order: escopos, revisao otimista,
-- trava de roteiro aprovado e auditoria continuam as mesmas.
-- Homologar no PostgreSQL LOCAL antes de qualquer envio ao projeto remoto.
BEGIN;

CREATE FUNCTION sgm_internal.move_work_order_to_day(
    p_campaign_id uuid,
    p_work_order_id uuid,
    p_planned_for date,
    p_expected_revision bigint
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $move$
DECLARE
    v_actor uuid;
    v_role text;
    v_ot public.sgm_work_orders%ROWTYPE;
    v_route public.sgm_routes%ROWTYPE;
    v_route_id uuid;
    v_created boolean := false;
    v_result jsonb;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles
      WHERE user_id = v_actor AND active IS TRUE;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado') THEN
        RAISE EXCEPTION 'SGM: perfil sem permissao para movimentar OT'
            USING ERRCODE = '42501';
    END IF;
    IF p_campaign_id IS NULL OR p_work_order_id IS NULL OR p_planned_for IS NULL
       OR p_expected_revision IS NULL OR p_expected_revision < 1 THEN
        RAISE EXCEPTION 'SGM: parametros da movimentacao invalidos'
            USING ERRCODE = '22023';
    END IF;
    IF extract(isodow FROM p_planned_for) IN (6,7) THEN
        RAISE EXCEPTION 'SGM: sabado e domingo nao sao dias de programacao'
            USING ERRCODE = '22023';
    END IF;
    IF p_planned_for < current_date THEN
        RAISE EXCEPTION 'SGM: nao e permitido programar em data passada'
            USING ERRCODE = '23514';
    END IF;

    -- Mesma ordem de locks de place_work_order: OT primeiro.
    SELECT * INTO v_ot FROM public.sgm_work_orders
     WHERE campaign_id = p_campaign_id AND id = p_work_order_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SGM: OT nao encontrada nesta campanha' USING ERRCODE = '23503';
    END IF;
    IF v_ot.revision <> p_expected_revision THEN
        RAISE EXCEPTION 'SGM: revisao desatualizada; recarregue a OT'
            USING ERRCODE = '40001';
    END IF;

    -- Indice unico: um roteiro por campanha/dia/equipe/oficina.
    SELECT * INTO v_route FROM public.sgm_routes
     WHERE campaign_id = p_campaign_id AND planned_for = p_planned_for
       AND team = v_ot.team AND office = v_ot.office
     FOR UPDATE;
    IF FOUND THEN
        IF v_route.review = 'aprovado' THEN
            RAISE EXCEPTION 'SGM: o roteiro deste dia esta aprovado; reabra-o para incluir a OT'
                USING ERRCODE = '23514';
        END IF;
        v_route_id := v_route.id;
    ELSE
        IF v_role = 'encarregado' THEN
            RAISE EXCEPTION 'SGM: dia sem roteiro; somente supervisor ou gestor cria roteiro'
                USING ERRCODE = '42501';
        END IF;
        BEGIN
            -- create_route aplica perfil, escopo do supervisor e auditoria.
            v_route_id := sgm_internal.create_route(
                p_campaign_id, p_planned_for, v_ot.team, v_ot.office);
            v_created := true;
        EXCEPTION WHEN unique_violation THEN
            -- Outra sessao criou o roteiro do dia ao mesmo tempo.
            SELECT * INTO v_route FROM public.sgm_routes
             WHERE campaign_id = p_campaign_id AND planned_for = p_planned_for
               AND team = v_ot.team AND office = v_ot.office
             FOR UPDATE;
            IF v_route.review = 'aprovado' THEN
                RAISE EXCEPTION 'SGM: o roteiro deste dia esta aprovado; reabra-o para incluir a OT'
                    USING ERRCODE = '23514';
            END IF;
            v_route_id := v_route.id;
        END;
    END IF;

    -- place_work_order revalida escopo, origem aprovada, OT encerrada,
    -- regra semanal do encarregado, revisao e grava o evento AGENDA.
    v_result := sgm_internal.place_work_order(
        p_campaign_id, p_work_order_id, v_route_id, p_expected_revision);
    RETURN v_result || jsonb_build_object(
        'planned_for', p_planned_for, 'route_created', v_created);
END;
$move$;
REVOKE ALL ON FUNCTION sgm_internal.move_work_order_to_day(uuid,uuid,date,bigint)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.move_work_order_to_day(uuid,uuid,date,bigint)
    TO authenticated;

CREATE FUNCTION public.sgm_mover_ot_para_dia(
    p_campaign_id uuid, p_work_order_id uuid, p_planned_for date,
    p_expected_revision bigint
) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $rpc$
    SELECT sgm_internal.move_work_order_to_day(
        p_campaign_id, p_work_order_id, p_planned_for, p_expected_revision);
$rpc$;
REVOKE ALL ON FUNCTION public.sgm_mover_ot_para_dia(uuid,uuid,date,bigint)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_mover_ot_para_dia(uuid,uuid,date,bigint)
    TO authenticated;


CREATE FUNCTION sgm_internal.reopen_route(
    p_campaign_id uuid,
    p_route_id uuid,
    p_expected_revision bigint,
    p_reason text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $reopen$
DECLARE
    v_actor uuid;
    v_role text;
    v_route public.sgm_routes%ROWTYPE;
    v_reason text := btrim(coalesce(p_reason,''));
    v_revision bigint;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles
      WHERE user_id = v_actor AND active IS TRUE;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor') THEN
        RAISE EXCEPTION 'SGM: somente gestor ou supervisor reabre roteiro aprovado'
            USING ERRCODE = '42501';
    END IF;
    IF p_campaign_id IS NULL OR p_route_id IS NULL
       OR p_expected_revision IS NULL OR p_expected_revision < 1 THEN
        RAISE EXCEPTION 'SGM: parametros da reabertura invalidos' USING ERRCODE = '22023';
    END IF;
    IF length(v_reason) NOT BETWEEN 10 AND 500 THEN
        RAISE EXCEPTION 'SGM: informe a justificativa da reabertura (10 a 500 caracteres)'
            USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_route FROM public.sgm_routes
     WHERE campaign_id = p_campaign_id AND id = p_route_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SGM: roteiro inexistente na campanha' USING ERRCODE = '23503';
    END IF;
    IF v_role = 'supervisor' AND NOT EXISTS (
        SELECT 1 FROM public.sgm_operational_scopes s
        WHERE s.campaign_id = p_campaign_id AND s.user_id = v_actor
          AND s.team = v_route.team AND s.office = v_route.office AND s.active IS TRUE
          AND v_route.planned_for >= s.valid_from
          AND (s.valid_to IS NULL OR v_route.planned_for <= s.valid_to)
    ) THEN
        RAISE EXCEPTION 'SGM: roteiro fora do escopo do supervisor' USING ERRCODE = '42501';
    END IF;
    IF v_route.revision <> p_expected_revision THEN
        RAISE EXCEPTION 'SGM: revisao do roteiro desatualizada' USING ERRCODE = '40001';
    END IF;
    IF v_route.review <> 'aprovado' THEN
        RAISE EXCEPTION 'SGM: somente roteiro aprovado pode ser reaberto'
            USING ERRCODE = '23514';
    END IF;

    -- A aprovacao anterior fica registrada no evento; nada e apagado.
    UPDATE public.sgm_routes
       SET review = 'revisar', approved_by = NULL, approved_at = NULL,
           revision = revision + 1, updated_at = now()
     WHERE campaign_id = p_campaign_id AND id = p_route_id
    RETURNING revision INTO v_revision;

    INSERT INTO public.sgm_operational_events
        (campaign_id, entity_kind, entity_key, action, before_state,
         after_state, actor_user_id)
    VALUES (p_campaign_id, 'ROTEIRO', p_route_id::text, 'reabrir_roteiro',
        jsonb_build_object('review', v_route.review, 'revision', v_route.revision,
            'approved_by', v_route.approved_by, 'approved_at', v_route.approved_at),
        jsonb_build_object('review', 'revisar', 'revision', v_revision,
            'reason', v_reason),
        v_actor);

    RETURN jsonb_build_object('route_id', p_route_id, 'review', 'revisar',
        'revision', v_revision, 'changed', true);
END;
$reopen$;
REVOKE ALL ON FUNCTION sgm_internal.reopen_route(uuid,uuid,bigint,text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.reopen_route(uuid,uuid,bigint,text)
    TO authenticated;

CREATE FUNCTION public.sgm_reabrir_roteiro(
    p_campaign_id uuid, p_route_id uuid, p_expected_revision bigint, p_reason text
) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $rpc$
    SELECT sgm_internal.reopen_route(
        p_campaign_id, p_route_id, p_expected_revision, p_reason);
$rpc$;
REVOKE ALL ON FUNCTION public.sgm_reabrir_roteiro(uuid,uuid,bigint,text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_reabrir_roteiro(uuid,uuid,bigint,text)
    TO authenticated;

COMMIT;
