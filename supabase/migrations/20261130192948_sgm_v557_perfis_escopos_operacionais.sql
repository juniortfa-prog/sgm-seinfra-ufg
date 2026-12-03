-- SEINFRA/UFG | SGM V55.7 | Etapa 3D.8 | APENAS PostgreSQL LOCAL.
-- Perfis com escopo por campanha/equipe/oficina e intervalo de datas.
-- Gestor: todos os roteiros; Supervisor: criar e mover no escopo;
-- Encarregado: mover apenas OT ja programada, mesma semana e escopo.
-- Secretaria de OS: SEM acesso operacional nesta fase.
-- Nao aplicar no banco remoto; nao habilita DML direto nas tabelas.
BEGIN;

CREATE TABLE public.sgm_operational_scopes (
    campaign_id uuid NOT NULL REFERENCES public.sgm_campaigns(id),
    user_id uuid NOT NULL REFERENCES public.sgm_profiles(user_id),
    team text NOT NULL CHECK (length(btrim(team)) BETWEEN 1 AND 100),
    office text NOT NULL CHECK (length(btrim(office)) BETWEEN 1 AND 100),
    valid_from date NOT NULL DEFAULT current_date,
    valid_to date,
    active boolean NOT NULL DEFAULT true,
    assigned_by uuid NOT NULL REFERENCES auth.users(id),
    assigned_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (campaign_id,user_id,team,office),
    CHECK (valid_to IS NULL OR valid_to >= valid_from),
    CHECK (team = btrim(team) AND office = btrim(office))
);
CREATE INDEX sgm_operational_scopes_user_idx
    ON public.sgm_operational_scopes(user_id,campaign_id,active);
ALTER TABLE public.sgm_operational_scopes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sgm_operational_scopes FROM PUBLIC, anon, authenticated;
-- Cadastro de escopos apenas pelo administrador SQL na homologacao;
-- nenhuma politica nem GRANT DML web. Rotina administrativa posterior.

CREATE OR REPLACE FUNCTION sgm_internal.create_route(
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
    IF v_role NOT IN ('gestor','supervisor') OR v_role IS NULL THEN
        RAISE EXCEPTION 'SGM: perfil sem permissao para criar roteiro'
            USING ERRCODE = '42501';
    END IF;

    IF p_campaign_id IS NULL OR p_planned_for IS NULL
       OR coalesce(length(v_team),0) NOT BETWEEN 1 AND 100
       OR coalesce(length(v_office),0) NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'SGM: campanha/data/equipe/oficina invalidas'
            USING ERRCODE = '22023';
    END IF;
    IF v_role = 'supervisor' AND NOT EXISTS (
        SELECT 1 FROM public.sgm_operational_scopes s
        WHERE s.campaign_id = p_campaign_id AND s.user_id = v_actor
          AND s.team = v_team AND s.office = v_office AND s.active IS TRUE
          AND p_planned_for >= s.valid_from
          AND (s.valid_to IS NULL OR p_planned_for <= s.valid_to)
    ) THEN
        RAISE EXCEPTION 'SGM: equipe/oficina/data fora do escopo do supervisor'
            USING ERRCODE = '42501';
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


CREATE OR REPLACE FUNCTION sgm_internal.place_work_order(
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
    v_old_date date;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;

    SELECT role INTO v_role FROM public.sgm_profiles
      WHERE user_id = v_actor AND active IS TRUE;
    IF v_role NOT IN ('gestor','supervisor','encarregado') OR v_role IS NULL THEN
        RAISE EXCEPTION 'SGM: perfil sem permissao para movimentar OT'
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

    -- Supervisor e Encarregado atuam somente em equipe/oficina/data atribuida.
    IF v_role IN ('supervisor','encarregado') AND NOT EXISTS (
        SELECT 1 FROM public.sgm_operational_scopes s
        WHERE s.campaign_id = p_campaign_id AND s.user_id = v_actor
          AND s.team = v_route.team AND s.office = v_route.office
          AND s.active IS TRUE AND v_route.planned_for >= s.valid_from
          AND (s.valid_to IS NULL OR v_route.planned_for <= s.valid_to)
    ) THEN
        RAISE EXCEPTION 'SGM: destino fora do escopo operacional'
            USING ERRCODE = '42501';
    END IF;

    SELECT route_id, sequence INTO v_old_route, v_old_sequence
      FROM public.sgm_route_items
     WHERE campaign_id = p_campaign_id AND work_order_id = p_work_order_id
     FOR UPDATE;

    IF v_old_route IS NOT NULL THEN
        SELECT planned_for INTO v_old_date
          FROM public.sgm_routes
         WHERE campaign_id = p_campaign_id AND id = v_old_route;
        -- Roteiros aprovados nao podem ser esvaziados por movimentacao.
        IF EXISTS (
            SELECT 1 FROM public.sgm_routes r
            WHERE r.campaign_id = p_campaign_id AND r.id = v_old_route
              AND r.review = 'aprovado'
        ) THEN
            RAISE EXCEPTION 'SGM: roteiro de origem aprovado e imutavel'
                USING ERRCODE = '23514';
        END IF;
        IF v_role IN ('supervisor','encarregado') AND NOT EXISTS (
            SELECT 1 FROM public.sgm_operational_scopes s
            WHERE s.campaign_id = p_campaign_id AND s.user_id = v_actor
              AND s.team = v_ot.team AND s.office = v_ot.office AND s.active IS TRUE
              AND v_old_date >= s.valid_from
              AND (s.valid_to IS NULL OR v_old_date <= s.valid_to)
        ) THEN
            RAISE EXCEPTION 'SGM: origem fora do escopo operacional'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- Encarregado somente remaneja OT ja posicionada na propria semana.
    -- Nao cria a primeira programacao nem remaneja atendimento retroativo.
    IF v_role = 'encarregado' AND (
        v_old_route IS NULL OR v_old_date < current_date
        OR v_route.planned_for < current_date
        OR date_trunc('week',v_old_date::timestamp)
           <> date_trunc('week',v_route.planned_for::timestamp)
    ) THEN
        RAISE EXCEPTION 'SGM: encarregado so remaneja OT da mesma semana futura'
            USING ERRCODE = '42501';
    END IF;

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


CREATE OR REPLACE FUNCTION sgm_internal.read_schedule(
    p_campaign_id uuid,
    p_from date,
    p_to date
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $body$
DECLARE
    v_actor uuid;
    v_role text;
    v_routes jsonb;
    v_items_count integer;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE='42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles
      WHERE user_id=v_actor AND active IS TRUE;
    IF v_role NOT IN ('gestor','supervisor','encarregado') OR v_role IS NULL THEN
        RAISE EXCEPTION 'SGM: perfil sem acesso a programacao'
            USING ERRCODE='42501';
    END IF;
    IF p_campaign_id IS NULL OR p_from IS NULL OR p_to IS NULL
       OR p_to < p_from OR (p_to-p_from) > 90 THEN
        RAISE EXCEPTION 'SGM: intervalo invalido (maximo 91 dias inclusivos)'
            USING ERRCODE='22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.sgm_campaigns WHERE id=p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE='23503';
    END IF;

    -- Sem escopo nao ha leitura sequer da existencia dos roteiros.
    IF v_role <> 'gestor' AND NOT EXISTS (
        SELECT 1 FROM public.sgm_operational_scopes s
        WHERE s.campaign_id = p_campaign_id AND s.user_id = v_actor
          AND s.active IS TRUE AND s.valid_from <= p_to
          AND (s.valid_to IS NULL OR s.valid_to >= p_from)
    ) THEN
        RAISE EXCEPTION 'SGM: perfil sem escopo autorizado para o periodo'
            USING ERRCODE='42501';
    END IF;

    SELECT coalesce(jsonb_agg(
        jsonb_build_object(
            'id', r.id,
            'planned_for', r.planned_for,
            'team', r.team,
            'office', r.office,
            'review', r.review,
            'revision', r.revision,
            'items', (
                SELECT coalesce(jsonb_agg(
                    jsonb_build_object(
                        'work_order_id', ri.work_order_id,
                        'sequence', ri.sequence,
                        'title', ot.title,
                        'location_label', ot.location_label,
                        'state', ot.state,
                        'revision', ot.revision,
                        'team', ot.team,
                        'office', ot.office,
                        'os_count', (
                            SELECT count(*) FROM public.sgm_work_order_orders l
                             WHERE l.campaign_id=ri.campaign_id
                               AND l.work_order_id=ri.work_order_id
                        )
                    ) ORDER BY ri.sequence
                ), '[]'::jsonb)
                FROM public.sgm_route_items ri
                JOIN public.sgm_work_orders ot
                  ON ot.campaign_id=ri.campaign_id
                 AND ot.id=ri.work_order_id
                WHERE ri.campaign_id=r.campaign_id AND ri.route_id=r.id
            )
        ) ORDER BY r.planned_for,r.team,r.office,r.id
    ), '[]'::jsonb)
    INTO v_routes
    FROM public.sgm_routes r
    WHERE r.campaign_id=p_campaign_id
      AND r.planned_for BETWEEN p_from AND p_to
      AND (v_role = 'gestor' OR EXISTS (
          SELECT 1 FROM public.sgm_operational_scopes s
          WHERE s.campaign_id = r.campaign_id AND s.user_id = v_actor
            AND s.team = r.team AND s.office = r.office AND s.active IS TRUE
            AND r.planned_for >= s.valid_from
            AND (s.valid_to IS NULL OR r.planned_for <= s.valid_to)
      ));

    SELECT count(*) INTO v_items_count
    FROM public.sgm_route_items ri
    JOIN public.sgm_routes r ON r.campaign_id=ri.campaign_id AND r.id=ri.route_id
    WHERE r.campaign_id=p_campaign_id AND r.planned_for BETWEEN p_from AND p_to
      AND (v_role = 'gestor' OR EXISTS (
          SELECT 1 FROM public.sgm_operational_scopes s
          WHERE s.campaign_id = r.campaign_id AND s.user_id = v_actor
            AND s.team = r.team AND s.office = r.office AND s.active IS TRUE
            AND r.planned_for >= s.valid_from
            AND (s.valid_to IS NULL OR r.planned_for <= s.valid_to)
      ));

    RETURN jsonb_build_object(
        'campaign_id',p_campaign_id,
        'from',p_from,
        'to',p_to,
        'route_count',jsonb_array_length(v_routes),
        'item_count',v_items_count,
        'routes',v_routes
    );
END;
$body$;

-- Mantem os direitos EXECUTE que as RPC anteriores ja receberam.
-- Nao adiciona acesso direto a tabelas ou a secrets.
COMMIT;
