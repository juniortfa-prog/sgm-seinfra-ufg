-- SGM / SEINFRA-UFG | V55.13 | Etapa 4A — base para a operacao na nuvem
-- 1) Data de inicio do servico como parametro unico por campanha
--    (lido por todos os perfis ativos; alterado somente pelo gestor,
--    com revisao otimista e auditoria em sgm_operational_events).
-- 2) Programacao passa a devolver o vinculo oficial OT -> OS (os_ids).
-- 3) Consulta das OT ainda sem roteiro ("A programar"), por escopo.
-- Nao altera a base historica (sgm_orders) nem concede DML ao navegador.

BEGIN;

CREATE TABLE public.sgm_campaign_settings (
    campaign_id uuid PRIMARY KEY REFERENCES public.sgm_campaigns(id),
    service_start date NOT NULL
        CHECK (extract(isodow FROM service_start) BETWEEN 1 AND 5),
    start_confirmed boolean NOT NULL DEFAULT false,
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    updated_by uuid REFERENCES auth.users(id),
    updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sgm_campaign_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.sgm_campaign_settings
    FROM PUBLIC, anon, authenticated;

-- Valores iniciais. A campanha real recebe 07/12/2026 (informada pelo gestor
-- em 03/12/2026); a campanha ficticia local mantem 01/12/2026 prevista.
INSERT INTO public.sgm_campaign_settings (campaign_id, service_start, start_confirmed)
SELECT c.id, DATE '2026-12-07', true
  FROM public.sgm_campaigns c WHERE c.code = 'v549-base-integral-2026-11-09'
ON CONFLICT (campaign_id) DO NOTHING;
INSERT INTO public.sgm_campaign_settings (campaign_id, service_start, start_confirmed)
SELECT c.id, DATE '2026-12-01', false
  FROM public.sgm_campaigns c WHERE c.code = 'sgm-homologacao-ficticia-v557'
ON CONFLICT (campaign_id) DO NOTHING;

CREATE FUNCTION sgm_internal.read_campaign_settings(p_campaign_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $read$
DECLARE
    v_actor uuid;
    v_role text;
    v_row public.sgm_campaign_settings%ROWTYPE;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles
     WHERE user_id = v_actor AND active IS TRUE;
    IF v_role IS NULL THEN
        RAISE EXCEPTION 'SGM: perfil ativo nao encontrado' USING ERRCODE = '42501';
    END IF;
    IF p_campaign_id IS NULL OR NOT EXISTS
       (SELECT 1 FROM public.sgm_campaigns WHERE id = p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '23503';
    END IF;
    SELECT * INTO v_row FROM public.sgm_campaign_settings
     WHERE campaign_id = p_campaign_id;
    RETURN jsonb_build_object(
        'campaign_id', p_campaign_id,
        'service_start', v_row.service_start,
        'start_confirmed', coalesce(v_row.start_confirmed, false),
        'revision', coalesce(v_row.revision, 0),
        'updated_at', v_row.updated_at,
        'can_edit', v_role = 'gestor');
END;
$read$;
REVOKE ALL ON FUNCTION sgm_internal.read_campaign_settings(uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.read_campaign_settings(uuid) TO authenticated;

CREATE FUNCTION public.sgm_consultar_parametros(p_campaign_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $rpc$ SELECT sgm_internal.read_campaign_settings(p_campaign_id); $rpc$;
REVOKE ALL ON FUNCTION public.sgm_consultar_parametros(uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_consultar_parametros(uuid) TO authenticated;

CREATE FUNCTION sgm_internal.set_service_start(
    p_campaign_id uuid,
    p_service_start date,
    p_confirmed boolean,
    p_expected_revision bigint
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $set$
DECLARE
    v_actor uuid;
    v_role text;
    v_old public.sgm_campaign_settings%ROWTYPE;
    v_found boolean;
    v_revision bigint;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles
     WHERE user_id = v_actor AND active IS TRUE;
    IF v_role IS DISTINCT FROM 'gestor' THEN
        RAISE EXCEPTION 'SGM: somente o gestor altera a data de inicio do servico'
            USING ERRCODE = '42501';
    END IF;
    IF p_campaign_id IS NULL OR p_service_start IS NULL OR p_confirmed IS NULL
       OR p_expected_revision IS NULL OR p_expected_revision < 0 THEN
        RAISE EXCEPTION 'SGM: parametros da data de inicio invalidos' USING ERRCODE = '22023';
    END IF;
    IF p_service_start NOT BETWEEN DATE '2026-01-01' AND DATE '2030-12-31' THEN
        RAISE EXCEPTION 'SGM: data de inicio fora do intervalo aceito (2026 a 2030)'
            USING ERRCODE = '22023';
    END IF;
    IF extract(isodow FROM p_service_start) NOT BETWEEN 1 AND 5 THEN
        RAISE EXCEPTION 'SGM: a data de inicio deve ser um dia util (segunda a sexta)'
            USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.sgm_campaigns WHERE id = p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '23503';
    END IF;

    SELECT * INTO v_old FROM public.sgm_campaign_settings
     WHERE campaign_id = p_campaign_id FOR UPDATE;
    v_found := FOUND;
    IF coalesce(v_old.revision, 0) <> p_expected_revision THEN
        RAISE EXCEPTION 'SGM: a data de inicio foi alterada por outra pessoa; recarregue'
            USING ERRCODE = '40001';
    END IF;
    IF v_found AND v_old.service_start = p_service_start
       AND v_old.start_confirmed = p_confirmed THEN
        RETURN jsonb_build_object('campaign_id', p_campaign_id,
            'service_start', v_old.service_start, 'start_confirmed', v_old.start_confirmed,
            'revision', v_old.revision, 'changed', false);
    END IF;

    IF v_found THEN
        UPDATE public.sgm_campaign_settings
           SET service_start = p_service_start, start_confirmed = p_confirmed,
               revision = revision + 1, updated_by = v_actor, updated_at = now()
         WHERE campaign_id = p_campaign_id
        RETURNING revision INTO v_revision;
    ELSE
        INSERT INTO public.sgm_campaign_settings
            (campaign_id, service_start, start_confirmed, revision, updated_by)
        VALUES (p_campaign_id, p_service_start, p_confirmed, 1, v_actor)
        RETURNING revision INTO v_revision;
    END IF;

    INSERT INTO public.sgm_operational_events
        (campaign_id, entity_kind, entity_key, action, before_state,
         after_state, actor_user_id)
    VALUES (p_campaign_id, 'AGENDA', 'inicio_servico', 'definir_inicio_servico',
        CASE WHEN v_found THEN jsonb_build_object(
            'service_start', v_old.service_start,
            'start_confirmed', v_old.start_confirmed,
            'revision', v_old.revision) END,
        jsonb_build_object('service_start', p_service_start,
            'start_confirmed', p_confirmed, 'revision', v_revision),
        v_actor);

    RETURN jsonb_build_object('campaign_id', p_campaign_id,
        'service_start', p_service_start, 'start_confirmed', p_confirmed,
        'revision', v_revision, 'changed', true);
END;
$set$;
REVOKE ALL ON FUNCTION sgm_internal.set_service_start(uuid,date,boolean,bigint)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.set_service_start(uuid,date,boolean,bigint)
    TO authenticated;

CREATE FUNCTION public.sgm_definir_inicio_servico(
    p_campaign_id uuid, p_service_start date, p_confirmed boolean,
    p_expected_revision bigint
) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $rpc$
    SELECT sgm_internal.set_service_start(
        p_campaign_id, p_service_start, p_confirmed, p_expected_revision);
$rpc$;
REVOKE ALL ON FUNCTION public.sgm_definir_inicio_servico(uuid,date,boolean,bigint)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_definir_inicio_servico(uuid,date,boolean,bigint)
    TO authenticated;

-- OT criadas e ainda sem roteiro: coluna "A programar" do Kanban.
CREATE FUNCTION sgm_internal.list_unplaced_work_orders(p_campaign_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $unplaced$
DECLARE
    v_actor uuid;
    v_role text;
    v_items jsonb;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles
     WHERE user_id = v_actor AND active IS TRUE;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') THEN
        RAISE EXCEPTION 'SGM: perfil sem acesso a programacao' USING ERRCODE = '42501';
    END IF;
    IF p_campaign_id IS NULL OR NOT EXISTS
       (SELECT 1 FROM public.sgm_campaigns WHERE id = p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '23503';
    END IF;

    SELECT coalesce(jsonb_agg(x.item ORDER BY x.created_at, x.id), '[]'::jsonb)
      INTO v_items
      FROM (
        SELECT ot.id, ot.created_at, jsonb_build_object(
            'work_order_id', ot.id,
            'title', ot.title,
            'location_label', ot.location_label,
            'team', ot.team,
            'office', ot.office,
            'state', ot.state,
            'revision', ot.revision,
            'created_at', ot.created_at,
            'os_ids', (SELECT coalesce(jsonb_agg(l.os_id ORDER BY l.os_id), '[]'::jsonb)
                         FROM public.sgm_work_order_orders l
                        WHERE l.campaign_id = ot.campaign_id AND l.work_order_id = ot.id)
        ) AS item
          FROM public.sgm_work_orders ot
         WHERE ot.campaign_id = p_campaign_id
           AND ot.state NOT IN ('concluida','cancelada')
           AND NOT EXISTS (SELECT 1 FROM public.sgm_route_items ri
                            WHERE ri.campaign_id = ot.campaign_id
                              AND ri.work_order_id = ot.id)
           AND (v_role = 'gestor' OR EXISTS (
                SELECT 1 FROM public.sgm_operational_scopes s
                 WHERE s.campaign_id = ot.campaign_id AND s.user_id = v_actor
                   AND s.team = ot.team AND s.office = ot.office AND s.active IS TRUE
                   AND s.valid_from <= current_date
                   AND (s.valid_to IS NULL OR s.valid_to >= current_date)))
         ORDER BY ot.created_at, ot.id
         LIMIT 2000
      ) x;
    RETURN jsonb_build_object('campaign_id', p_campaign_id,
        'count', jsonb_array_length(v_items), 'items', v_items);
END;
$unplaced$;
REVOKE ALL ON FUNCTION sgm_internal.list_unplaced_work_orders(uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.list_unplaced_work_orders(uuid) TO authenticated;

CREATE FUNCTION public.sgm_consultar_ot_sem_roteiro(p_campaign_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $rpc$ SELECT sgm_internal.list_unplaced_work_orders(p_campaign_id); $rpc$;
REVOKE ALL ON FUNCTION public.sgm_consultar_ot_sem_roteiro(uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_consultar_ot_sem_roteiro(uuid) TO authenticated;

-- Programacao: mesma regra de acesso da versao anterior, acrescida de os_ids.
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
    IF v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') OR v_role IS NULL THEN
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
          AND s.active IS TRUE AND (v_role<>'secretaria_os' OR current_date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)) AND s.valid_from <= p_to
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
                        'checked_at', ot.checked_at, 'checked_label', ot.checked_label,
                        'finalized_at', ot.finalized_at, 'finalized_label', ot.finalized_label,
                        'final_reference', ot.final_reference,
                        'team', ot.team,
                        'office', ot.office,
                        'os_count', (
                            SELECT count(*) FROM public.sgm_work_order_orders l
                             WHERE l.campaign_id=ri.campaign_id
                               AND l.work_order_id=ri.work_order_id
                        ),
                        -- Vinculo oficial OT -> OS (sem deduzir por predio).
                        'os_ids', (
                            SELECT coalesce(jsonb_agg(l.os_id ORDER BY l.os_id), '[]'::jsonb)
                              FROM public.sgm_work_order_orders l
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
            AND s.team = r.team AND s.office = r.office AND s.active IS TRUE AND (v_role<>'secretaria_os' OR current_date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date))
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
            AND s.team = r.team AND s.office = r.office AND s.active IS TRUE AND (v_role<>'secretaria_os' OR current_date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date))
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



COMMIT;
