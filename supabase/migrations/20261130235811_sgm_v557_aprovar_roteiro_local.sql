-- SGM V55.7 | Etapa 3D.10 | APROVACAO DE ROTEIRO
-- SOMENTE SUPABASE POSTGRESQL LOCAL / HOMOLOGACAO COM DADOS FICTICIOS.
-- Criar arquivo de migracao com `npx.cmd supabase migration new sgm_v557_aprovar_roteiro_local`
-- e copiar o conteudo para ele. Nao executar diretamente no ambiente institucional.
BEGIN;

-- Barreiras de concorrencia para todos os caminhos que alterem itens de roteiros.
-- A origem e o destino sao bloqueados ate o fim da transacao, inclusive quando
-- a RPC anterior de movimentacao nao bloqueia a rota de ORIGEM.
CREATE FUNCTION sgm_internal.guard_approved_route_items()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $guard$
DECLARE
    v_origin uuid;
    v_destination uuid;
    v_campaign uuid;
    v_route uuid;
    v_review text;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_campaign := NEW.campaign_id;
        v_destination := NEW.route_id;
    ELSIF TG_OP = 'DELETE' THEN
        v_campaign := OLD.campaign_id;
        v_origin := OLD.route_id;
    ELSE
        IF NEW.campaign_id IS DISTINCT FROM OLD.campaign_id THEN
            RAISE EXCEPTION 'SGM: campanha de posicao nao pode mudar' USING ERRCODE='23514';
        END IF;
        v_campaign := NEW.campaign_id;
        v_origin := OLD.route_id;
        v_destination := NEW.route_id;
    END IF;

    FOR v_route IN
        SELECT DISTINCT x.id FROM unnest(ARRAY[v_origin, v_destination]) AS x(id)
        WHERE x.id IS NOT NULL ORDER BY x.id
    LOOP
        -- FOR SHARE serializa esta escrita com a aprovacao (FOR UPDATE).
        -- Caso a aprovacao venca a corrida, esta consulta revalida review.
        SELECT review INTO v_review
        FROM public.sgm_routes
        WHERE campaign_id=v_campaign AND id=v_route
        FOR SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'SGM: roteiro da posicao nao localizado' USING ERRCODE='23503';
        END IF;
        IF v_review='aprovado' THEN
            RAISE EXCEPTION 'SGM: itens de roteiro aprovado sao imutaveis'
                USING ERRCODE='23514';
        END IF;
    END LOOP;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$guard$;
REVOKE ALL ON FUNCTION sgm_internal.guard_approved_route_items()
FROM PUBLIC, anon, authenticated;

CREATE TRIGGER sgm_route_items_guard_aprovado
    BEFORE INSERT OR UPDATE OR DELETE ON public.sgm_route_items
    FOR EACH ROW EXECUTE FUNCTION sgm_internal.guard_approved_route_items();

-- A funcao privilegiada fica no esquema interno, sem exposicao pela Data API.
-- O wrapper publico e SECURITY INVOKER e somente authenticated pode invoca-lo.
CREATE FUNCTION sgm_internal.approve_route(
    p_campaign_id uuid,
    p_route_id uuid,
    p_expected_revision bigint,
    p_expected_items jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $approve$
DECLARE
    v_actor uuid;
    v_role text;
    v_route public.sgm_routes%ROWTYPE;
    v_items jsonb;
    v_total integer;
    v_revision bigint;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: usuario nao autenticado' USING ERRCODE='42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles
      WHERE user_id=v_actor AND active IS TRUE;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor') THEN
        RAISE EXCEPTION 'SGM: perfil nao autoriza aprovar roteiro' USING ERRCODE='42501';
    END IF;
    IF p_campaign_id IS NULL OR p_route_id IS NULL
       OR p_expected_revision IS NULL OR p_expected_revision < 1
       OR p_expected_items IS NULL OR jsonb_typeof(p_expected_items) <> 'array'
       OR jsonb_array_length(p_expected_items) > 1000 THEN
        RAISE EXCEPTION 'SGM: parametros de aprovacao invalidos' USING ERRCODE='22023';
    END IF;

    -- Bloqueio da rota protege a fotografia do conteudo contra insercoes e
    -- saidas via gatilho acima. Nao existe bloqueio somente no navegador.
    SELECT * INTO v_route FROM public.sgm_routes
      WHERE campaign_id=p_campaign_id AND id=p_route_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SGM: roteiro inexistente na campanha' USING ERRCODE='23503';
    END IF;
    IF v_role='supervisor' AND NOT EXISTS (
        SELECT 1 FROM public.sgm_operational_scopes s
        WHERE s.campaign_id=p_campaign_id AND s.user_id=v_actor
          AND s.team=v_route.team AND s.office=v_route.office
          AND s.active IS TRUE AND v_route.planned_for>=s.valid_from
          AND (s.valid_to IS NULL OR v_route.planned_for<=s.valid_to)
    ) THEN
        RAISE EXCEPTION 'SGM: roteiro fora do escopo do supervisor' USING ERRCODE='42501';
    END IF;
    IF v_route.planned_for < current_date THEN
        RAISE EXCEPTION 'SGM: roteiro retroativo nao pode ser aprovado' USING ERRCODE='23514';
    END IF;
    IF v_route.revision <> p_expected_revision THEN
        RAISE EXCEPTION 'SGM: revisao do roteiro desatualizada' USING ERRCODE='40001';
    END IF;

    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'work_order_id',ri.work_order_id,
        'revision',ot.revision,
        'sequence',ri.sequence) ORDER BY ri.sequence),'[]'::jsonb)
      INTO v_items
      FROM public.sgm_route_items ri
      JOIN public.sgm_work_orders ot
        ON ot.campaign_id=ri.campaign_id AND ot.id=ri.work_order_id
      WHERE ri.campaign_id=p_campaign_id AND ri.route_id=p_route_id;
    IF p_expected_items IS DISTINCT FROM v_items THEN
        RAISE EXCEPTION 'SGM: composicao do roteiro mudou; atualize a tela'
           USING ERRCODE='40001';
    END IF;
    v_total := jsonb_array_length(v_items);
    IF v_total = 0 THEN
        RAISE EXCEPTION 'SGM: roteiro sem OT nao pode ser aprovado' USING ERRCODE='23514';
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.sgm_route_items ri
        JOIN public.sgm_work_orders ot
          ON ot.campaign_id=ri.campaign_id AND ot.id=ri.work_order_id
        WHERE ri.campaign_id=p_campaign_id AND ri.route_id=p_route_id
          AND (ot.state IN ('cancelada','concluida') OR NOT EXISTS (
            SELECT 1 FROM public.sgm_work_order_orders li
            WHERE li.campaign_id=ri.campaign_id AND li.work_order_id=ri.work_order_id
          ))
    ) THEN
        RAISE EXCEPTION 'SGM: OT encerrada, cancelada ou sem OS vinculada'
            USING ERRCODE='23514';
    END IF;
    IF v_route.review='aprovado' THEN
        RETURN jsonb_build_object('route_id',p_route_id,'review','aprovado',
          'revision',v_route.revision,'approved_by',v_route.approved_by,
          'changed',false,'ot_count',v_total);
    END IF;

    UPDATE public.sgm_routes SET
        review='aprovado',revision=revision+1,
        approved_by=v_actor,approved_at=now(),updated_at=now()
    WHERE campaign_id=p_campaign_id AND id=p_route_id
    RETURNING revision INTO v_revision;

    INSERT INTO public.sgm_operational_events
      (campaign_id,entity_kind,entity_key,action,before_state,after_state,actor_user_id)
    VALUES (p_campaign_id,'ROTEIRO',p_route_id::text,'aprovar_roteiro',
      jsonb_build_object('review',v_route.review,'revision',v_route.revision,'items',v_items),
      jsonb_build_object('review','aprovado','revision',v_revision,'items',v_items,
        'approved_by',v_actor),v_actor);
    RETURN jsonb_build_object('route_id',p_route_id,'review','aprovado',
      'revision',v_revision,'approved_by',v_actor,'changed',true,'ot_count',v_total);
END;
$approve$;

REVOKE ALL ON FUNCTION sgm_internal.approve_route(uuid,uuid,bigint,jsonb)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.approve_route(uuid,uuid,bigint,jsonb)
    TO authenticated;

CREATE FUNCTION public.sgm_aprovar_roteiro(
    p_campaign_id uuid, p_route_id uuid,
    p_expected_revision bigint, p_expected_items jsonb
) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $wrapper$
    SELECT sgm_internal.approve_route(
        p_campaign_id,p_route_id,p_expected_revision,p_expected_items);
$wrapper$;
REVOKE ALL ON FUNCTION public.sgm_aprovar_roteiro(uuid,uuid,bigint,jsonb)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_aprovar_roteiro(uuid,uuid,bigint,jsonb)
    TO authenticated;
COMMIT;
