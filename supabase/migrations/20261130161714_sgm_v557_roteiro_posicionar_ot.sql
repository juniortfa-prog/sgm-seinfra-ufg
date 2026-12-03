-- SGM / SEINFRA-UFG | V55.7 | Etapa 3D.2 | HOMOLOGACAO LOCAL
-- Cria roteiro e posiciona/move OT na agenda/kanban de maneira transacional.
-- Primeira liberacao SOMENTE para gestor ativo; os escopos territoriais dos
-- demais perfis ainda nao estao modelados. NAO executar no banco remoto.
-- As OS historicas e o vinculo entre OS e OT permanecem inalterados.

BEGIN;

-- Um roteiro diario por campanha/equipe/oficina. Evita duplicacao de agenda.
-- Antes de implantar remotamente, auditar duplicidades legadas.
CREATE UNIQUE INDEX sgm_routes_day_team_office_uq
    ON public.sgm_routes (campaign_id, planned_for, team, office);

CREATE FUNCTION sgm_internal.create_route(
    p_campaign_id uuid,
    p_planned_for date,
    p_team text,
    p_office text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $route$
DECLARE
    v_actor uuid;
    v_role text;
    v_id uuid;
    v_team text := btrim(p_team);
    v_office text := btrim(p_office);
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;

    SELECT role INTO v_role FROM public.sgm_profiles
      WHERE user_id = v_actor AND active IS TRUE;
    IF v_role IS DISTINCT FROM 'gestor' THEN
        RAISE EXCEPTION 'SGM: somente gestor ativo cria roteiro nesta fase'
            USING ERRCODE = '42501';
    END IF;

    IF p_campaign_id IS NULL OR p_planned_for IS NULL
       OR coalesce(length(v_team),0) NOT BETWEEN 1 AND 100
       OR coalesce(length(v_office),0) NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'SGM: campanha/data/equipe/oficina invalidas'
            USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.sgm_campaigns WHERE id = p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: campanha nao encontrada' USING ERRCODE = '23503';
    END IF;

    INSERT INTO public.sgm_routes
        (campaign_id, planned_for, team, office, review, created_by)
    VALUES (p_campaign_id, p_planned_for, v_team, v_office, 'rascunho', v_actor)
    RETURNING id INTO v_id;

    INSERT INTO public.sgm_operational_events
        (campaign_id, entity_kind, entity_key, action, before_state,
         after_state, actor_user_id)
    VALUES (p_campaign_id, 'ROTEIRO', v_id::text, 'criar_roteiro', NULL,
        jsonb_build_object('planned_for',p_planned_for,'team',v_team,
                           'office',v_office,'review','rascunho'), v_actor);
    RETURN v_id;
END;
$route$;

REVOKE ALL ON FUNCTION sgm_internal.create_route(uuid,date,text,text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.create_route(uuid,date,text,text)
    TO authenticated;

CREATE FUNCTION public.sgm_criar_roteiro(
    p_campaign_id uuid, p_planned_for date, p_team text, p_office text
) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $rpc$
    SELECT sgm_internal.create_route(p_campaign_id,p_planned_for,p_team,p_office);
$rpc$;
REVOKE ALL ON FUNCTION public.sgm_criar_roteiro(uuid,date,text,text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_criar_roteiro(uuid,date,text,text)
    TO authenticated;

-- Operacao inicial: coloca OT no FIM de roteiro, ou move para o FIM de outro.
-- A revisao enviada pelo cliente bloqueia mudancas concorrentes obsoletas.
-- Reordenacao arbitraria dentro de um roteiro sera uma operacao posterior.
CREATE FUNCTION sgm_internal.place_work_order(
    p_campaign_id uuid,
    p_work_order_id uuid,
    p_route_id uuid,
    p_expected_revision bigint
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $place$
DECLARE
    v_actor uuid;
    v_role text;
    v_ot public.sgm_work_orders%ROWTYPE;
    v_route public.sgm_routes%ROWTYPE;
    v_old_route uuid;
    v_old_sequence integer;
    v_next_sequence integer;
    v_new_revision bigint;
    v_new_state text;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;

    SELECT role INTO v_role FROM public.sgm_profiles
      WHERE user_id = v_actor AND active IS TRUE;
    IF v_role IS DISTINCT FROM 'gestor' THEN
        RAISE EXCEPTION 'SGM: somente gestor ativo move OT nesta fase'
            USING ERRCODE = '42501';
    END IF;

    IF p_campaign_id IS NULL OR p_work_order_id IS NULL OR p_route_id IS NULL
       OR p_expected_revision IS NULL OR p_expected_revision < 1 THEN
        RAISE EXCEPTION 'SGM: parametros da movimentacao invalidos'
            USING ERRCODE = '22023';
    END IF;

    -- Ordem de locks: OT primeiro; roteiro destino depois.
    -- Requisicoes para a mesma OT serializam; revision e o controle otimista.
    SELECT * INTO v_ot FROM public.sgm_work_orders
     WHERE campaign_id = p_campaign_id AND id = p_work_order_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SGM: OT nao encontrada nesta campanha' USING ERRCODE='23503';
    END IF;
    IF v_ot.revision <> p_expected_revision THEN
        RAISE EXCEPTION 'SGM: revisao desatualizada; recarregue a OT'
            USING ERRCODE = '40001';
    END IF;
    IF v_ot.state IN ('concluida','cancelada') THEN
        RAISE EXCEPTION 'SGM: OT concluida ou cancelada nao pode ser movimentada'
            USING ERRCODE = '23514';
    END IF;

    -- Bloqueia o roteiro de destino para serializar a geracao de sequence.
    SELECT * INTO v_route FROM public.sgm_routes
     WHERE campaign_id = p_campaign_id AND id = p_route_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SGM: roteiro nao encontrado nesta campanha'
            USING ERRCODE = '23503';
    END IF;
    IF v_route.review = 'aprovado' THEN
        RAISE EXCEPTION 'SGM: roteiro aprovado esta bloqueado para alteracoes'
            USING ERRCODE = '23514';
    END IF;
    IF v_route.team IS DISTINCT FROM v_ot.team OR v_route.office IS DISTINCT FROM v_ot.office THEN
        RAISE EXCEPTION 'SGM: equipe/oficina da OT diferem do roteiro'
            USING ERRCODE = '22023';
    END IF;

    SELECT route_id, sequence INTO v_old_route, v_old_sequence
      FROM public.sgm_route_items
     WHERE campaign_id = p_campaign_id AND work_order_id = p_work_order_id
     FOR UPDATE;

    IF v_old_route = p_route_id THEN
        RETURN jsonb_build_object(
            'work_order_id',p_work_order_id,'route_id',p_route_id,
            'sequence',v_old_sequence,'revision',v_ot.revision,
            'changed',false);
    END IF;

    SELECT coalesce(max(sequence),0)+1 INTO v_next_sequence
      FROM public.sgm_route_items
     WHERE campaign_id = p_campaign_id AND route_id = p_route_id;

    INSERT INTO public.sgm_route_items
        (campaign_id,work_order_id,route_id,sequence,placed_by)
    VALUES (p_campaign_id,p_work_order_id,p_route_id,v_next_sequence,v_actor)
    ON CONFLICT (campaign_id,work_order_id)
    DO UPDATE SET route_id = EXCLUDED.route_id,
                  sequence = EXCLUDED.sequence,
                  placed_by = EXCLUDED.placed_by,
                  placed_at = now(),
                  start_at = NULL,
                  end_at = NULL;

    UPDATE public.sgm_work_orders
       SET revision = revision+1,
           state = CASE WHEN state='rascunho' THEN 'programada' ELSE state END,
           updated_at = now()
     WHERE campaign_id=p_campaign_id AND id=p_work_order_id
    RETURNING revision,state INTO v_new_revision,v_new_state;

    INSERT INTO public.sgm_operational_events
        (campaign_id,entity_kind,entity_key,action,before_state,after_state,
         actor_user_id)
    VALUES (p_campaign_id,'AGENDA',p_work_order_id::text,
            CASE WHEN v_old_route IS NULL THEN 'posicionar_ot' ELSE 'mover_ot' END,
            jsonb_build_object('route_id',v_old_route,'sequence',v_old_sequence,
                               'revision',v_ot.revision,'state',v_ot.state),
            jsonb_build_object('route_id',p_route_id,'sequence',v_next_sequence,
                               'revision',v_new_revision,'state',v_new_state),
            v_actor);

    RETURN jsonb_build_object(
        'work_order_id',p_work_order_id,'route_id',p_route_id,
        'sequence',v_next_sequence,'revision',v_new_revision,'changed',true);
END;
$place$;

REVOKE ALL ON FUNCTION sgm_internal.place_work_order(uuid,uuid,uuid,bigint)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.place_work_order(uuid,uuid,uuid,bigint)
    TO authenticated;

CREATE FUNCTION public.sgm_posicionar_ot(
    p_campaign_id uuid, p_work_order_id uuid, p_route_id uuid,
    p_expected_revision bigint
) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $rpc$
    SELECT sgm_internal.place_work_order(
        p_campaign_id,p_work_order_id,p_route_id,p_expected_revision);
$rpc$;
REVOKE ALL ON FUNCTION public.sgm_posicionar_ot(uuid,uuid,uuid,bigint)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_posicionar_ot(uuid,uuid,uuid,bigint)
    TO authenticated;

-- Tabelas operacionais seguem sem GRANT de DML web, e sem politicas de RLS.
COMMIT;
