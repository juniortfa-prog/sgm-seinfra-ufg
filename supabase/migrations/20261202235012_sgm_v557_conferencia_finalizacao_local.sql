-- Fluxo institucional da OT no PostgreSQL local de homologação.
BEGIN;

ALTER TABLE public.sgm_work_orders
  ADD COLUMN checked_by uuid REFERENCES auth.users(id),
  ADD COLUMN checked_at timestamptz,
  ADD COLUMN checked_label text,
  ADD COLUMN finalized_by uuid REFERENCES auth.users(id),
  ADD COLUMN finalized_at timestamptz,
  ADD COLUMN finalized_label text,
  ADD COLUMN final_reference text,
  ADD CONSTRAINT sgm_ot_check_fields CHECK (
    (checked_at IS NULL) = (checked_by IS NULL) AND
    (checked_at IS NULL) = (checked_label IS NULL) AND
    (checked_at IS NULL OR (state='concluida' AND length(btrim(checked_label)) BETWEEN 1 AND 150))
  ),
  ADD CONSTRAINT sgm_ot_finalize_fields CHECK (
    (finalized_at IS NULL) = (finalized_by IS NULL) AND
    (finalized_at IS NULL) = (finalized_label IS NULL) AND
    (finalized_at IS NULL) = (final_reference IS NULL) AND
    (finalized_at IS NULL OR (checked_at IS NOT NULL AND finalized_at>=checked_at AND
      length(btrim(finalized_label)) BETWEEN 1 AND 150 AND length(btrim(final_reference)) BETWEEN 1 AND 120))
  );

CREATE UNIQUE INDEX sgm_ot_institutional_request_uq
ON public.sgm_operational_events(campaign_id,(after_state->>'request_id'))
WHERE entity_kind='OT' AND action IN ('conferir_ot','desfazer_conferencia_ot','finalizar_ot','desfazer_finalizacao_ot');

CREATE FUNCTION sgm_internal.transition_ot(
  p_campaign_id uuid, p_work_order_id uuid, p_action text, p_label text,
  p_reference text, p_expected_revision bigint, p_request_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $body$
DECLARE
  v_actor uuid := auth.uid();
  v_role text;
  v_ot public.sgm_work_orders%ROWTYPE;
  v_route public.sgm_routes%ROWTYPE;
  v_duplicate public.sgm_operational_events%ROWTYPE;
  v_label text := nullif(btrim(p_label),'');
  v_reference text := nullif(btrim(p_reference),'');
  v_before jsonb;
  v_after jsonb;
  v_payload jsonb;
  v_result jsonb;
BEGIN
  SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id=v_actor AND active;
  IF v_role IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false')<>'false' THEN
    RAISE EXCEPTION 'SGM: perfil ativo autenticado exigido' USING ERRCODE='42501';
  END IF;
  IF p_campaign_id IS NULL OR p_work_order_id IS NULL OR p_request_id IS NULL
     OR p_expected_revision IS NULL OR p_expected_revision<1
     OR p_action IS NULL OR p_action NOT IN
       ('conferir_ot','desfazer_conferencia_ot','finalizar_ot','desfazer_finalizacao_ot')
     OR length(p_label)>150 OR length(p_reference)>120
     OR (p_action IN ('conferir_ot','finalizar_ot') AND v_label IS NULL)
     OR ((p_action='finalizar_ot') IS DISTINCT FROM (v_reference IS NOT NULL))
     OR (p_action IN ('desfazer_conferencia_ot','desfazer_finalizacao_ot') AND v_label IS NOT NULL) THEN
    RAISE EXCEPTION 'SGM: parametros da transicao invalidos' USING ERRCODE='22023';
  END IF;
  IF (p_action IN ('conferir_ot','desfazer_conferencia_ot') AND v_role NOT IN ('gestor','supervisor'))
     OR (p_action IN ('finalizar_ot','desfazer_finalizacao_ot') AND v_role NOT IN ('gestor','secretaria_os')) THEN
    RAISE EXCEPTION 'SGM: perfil sem permissao para esta etapa' USING ERRCODE='42501';
  END IF;

  SELECT * INTO v_ot FROM public.sgm_work_orders
    WHERE campaign_id=p_campaign_id AND id=p_work_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SGM: OT inexistente' USING ERRCODE='23503'; END IF;
  SELECT r.* INTO v_route FROM public.sgm_route_items ri
    JOIN public.sgm_routes r ON r.campaign_id=ri.campaign_id AND r.id=ri.route_id
    WHERE ri.campaign_id=p_campaign_id AND ri.work_order_id=p_work_order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'SGM: OT sem roteiro' USING ERRCODE='23514'; END IF;
  IF v_role<>'gestor' AND NOT EXISTS (
    SELECT 1 FROM public.sgm_operational_scopes s
    WHERE s.campaign_id=p_campaign_id AND s.user_id=v_actor AND s.active
      AND s.team=v_route.team AND s.office=v_route.office
      AND v_route.planned_for BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
      AND current_date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
  ) THEN RAISE EXCEPTION 'SGM: OT fora do escopo' USING ERRCODE='42501'; END IF;

  v_payload := jsonb_build_object('label',v_label,'reference',v_reference,'revision',p_expected_revision);
  SELECT * INTO v_duplicate FROM public.sgm_operational_events
    WHERE campaign_id=p_campaign_id AND entity_kind='OT'
      AND action IN ('conferir_ot','desfazer_conferencia_ot','finalizar_ot','desfazer_finalizacao_ot')
      AND after_state->>'request_id'=p_request_id::text;
  IF FOUND THEN
    IF v_duplicate.actor_user_id IS DISTINCT FROM v_actor
       OR v_duplicate.entity_key IS DISTINCT FROM p_work_order_id::text
       OR v_duplicate.action IS DISTINCT FROM p_action
       OR v_duplicate.after_state->'payload' IS DISTINCT FROM v_payload THEN
      RAISE EXCEPTION 'SGM: request_id reutilizado com conteudo divergente' USING ERRCODE='23505';
    END IF;
    RETURN (v_duplicate.after_state->'result') || '{"changed":false}'::jsonb;
  END IF;
  IF v_ot.revision<>p_expected_revision THEN
    RAISE EXCEPTION 'SGM: revisao da OT desatualizada' USING ERRCODE='40001';
  END IF;
  IF v_route.review<>'aprovado' OR v_route.planned_for>current_date OR v_ot.state<>'concluida'
     OR NOT EXISTS (SELECT 1 FROM public.sgm_work_order_orders
       WHERE campaign_id=p_campaign_id AND work_order_id=p_work_order_id)
     OR EXISTS (
       SELECT 1 FROM public.sgm_work_order_orders l
       LEFT JOIN public.sgm_order_progress p ON p.campaign_id=l.campaign_id AND p.os_id=l.os_id
       WHERE l.campaign_id=p_campaign_id AND l.work_order_id=p_work_order_id
         AND p.state IS DISTINCT FROM 'concluida'
     ) THEN RAISE EXCEPTION 'SGM: OT exige roteiro aprovado e todas as OS concluidas' USING ERRCODE='23514'; END IF;

  v_before := jsonb_build_object('revision',v_ot.revision,'checked_by',v_ot.checked_by,
    'checked_at',v_ot.checked_at,'checked_label',v_ot.checked_label,
    'finalized_by',v_ot.finalized_by,'finalized_at',v_ot.finalized_at,
    'finalized_label',v_ot.finalized_label,'final_reference',v_ot.final_reference);
  CASE p_action
    WHEN 'conferir_ot' THEN
      IF v_ot.checked_at IS NOT NULL THEN
        RAISE EXCEPTION 'SGM: OT ja conferida' USING ERRCODE='23514';
      END IF;
      v_ot.checked_by:=v_actor; v_ot.checked_at:=clock_timestamp(); v_ot.checked_label:=v_label;
    WHEN 'desfazer_conferencia_ot' THEN
      IF v_ot.checked_at IS NULL OR v_ot.finalized_at IS NOT NULL THEN
        RAISE EXCEPTION 'SGM: desfaca a finalizacao antes da conferencia' USING ERRCODE='23514';
      END IF;
      v_ot.checked_by:=NULL; v_ot.checked_at:=NULL; v_ot.checked_label:=NULL;
    WHEN 'finalizar_ot' THEN
      IF v_ot.checked_at IS NULL OR v_ot.finalized_at IS NOT NULL THEN
        RAISE EXCEPTION 'SGM: OT deve estar conferida e aguardar finalizacao' USING ERRCODE='23514';
      END IF;
      v_ot.finalized_by:=v_actor; v_ot.finalized_at:=clock_timestamp();
      v_ot.finalized_label:=v_label; v_ot.final_reference:=v_reference;
    WHEN 'desfazer_finalizacao_ot' THEN
      IF v_ot.finalized_at IS NULL THEN
        RAISE EXCEPTION 'SGM: OT ainda nao finalizada' USING ERRCODE='23514';
      END IF;
      v_ot.finalized_by:=NULL; v_ot.finalized_at:=NULL;
      v_ot.finalized_label:=NULL; v_ot.final_reference:=NULL;
  END CASE;
  UPDATE public.sgm_work_orders SET checked_by=v_ot.checked_by,checked_at=v_ot.checked_at,
    checked_label=v_ot.checked_label,finalized_by=v_ot.finalized_by,finalized_at=v_ot.finalized_at,
    finalized_label=v_ot.finalized_label,final_reference=v_ot.final_reference,
    revision=revision+1,updated_at=clock_timestamp()
    WHERE campaign_id=p_campaign_id AND id=p_work_order_id RETURNING revision INTO v_ot.revision;
  v_after := jsonb_build_object('revision',v_ot.revision,'checked_by',v_ot.checked_by,
    'checked_at',v_ot.checked_at,'checked_label',v_ot.checked_label,
    'finalized_by',v_ot.finalized_by,'finalized_at',v_ot.finalized_at,
    'finalized_label',v_ot.finalized_label,'final_reference',v_ot.final_reference);
  v_result := jsonb_build_object('changed',true,'work_order_id',p_work_order_id,
    'action',p_action,'revision',v_ot.revision);
  INSERT INTO public.sgm_operational_events
    (campaign_id,entity_kind,entity_key,action,before_state,after_state,actor_user_id)
    VALUES(p_campaign_id,'OT',p_work_order_id::text,p_action,v_before,
      v_after || jsonb_build_object('request_id',p_request_id,'payload',v_payload,'result',v_result),v_actor);
  RETURN v_result;
END;
$body$;

CREATE FUNCTION public.sgm_transicionar_ot(
  p_campaign_id uuid, p_work_order_id uuid, p_action text, p_label text,
  p_reference text, p_expected_revision bigint, p_request_id uuid
) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $wrapper$
  SELECT sgm_internal.transition_ot(p_campaign_id,p_work_order_id,p_action,p_label,
    p_reference,p_expected_revision,p_request_id);
$wrapper$;

REVOKE ALL ON FUNCTION sgm_internal.transition_ot(uuid,uuid,text,text,text,bigint,uuid)
  FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.sgm_transicionar_ot(uuid,uuid,text,text,text,bigint,uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.transition_ot(uuid,uuid,text,text,text,bigint,uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_transicionar_ot(uuid,uuid,text,text,text,bigint,uuid)
  TO authenticated;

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


CREATE OR REPLACE FUNCTION sgm_internal.list_execution_targets(
  p_campaign_id uuid, p_from date, p_to date
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $body$
DECLARE
  v_actor uuid := auth.uid();
  v_role text;
  v_result jsonb;
BEGIN
  IF v_actor IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' THEN
    RAISE EXCEPTION 'SGM: autenticacao obrigatoria' USING ERRCODE='42501';
  END IF;
  SELECT role INTO v_role FROM public.sgm_profiles
   WHERE user_id=v_actor AND active IS TRUE;
  IF v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') OR v_role IS NULL THEN
    RAISE EXCEPTION 'SGM: usuario sem escopo de execucao' USING ERRCODE='42501';
  END IF;
  IF p_campaign_id IS NULL OR p_from IS NULL OR p_to IS NULL
     OR p_from > p_to OR p_to > p_from + 30 THEN
    RAISE EXCEPTION 'SGM: periodo de consulta invalido (maximo 31 dias)'
      USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sgm_campaigns WHERE id=p_campaign_id) THEN
    RAISE EXCEPTION 'SGM: campanha nao encontrada' USING ERRCODE='23503';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
     'route_id',r.id, 'day',r.planned_for,
     'team',r.team, 'office',r.office,
     'work_order_id',wo.id,'revision',wo.revision,
     'title',wo.title,'location',wo.location_label,
     'os_id',l.os_id,'os_state',coalesce(p.state,'pendente'),
     'os_revision',coalesce(p.revision,0),
     'last_outcome',e.outcome,'last_work_day',e.work_day,
     'last_recorded_at',e.recorded_at, 'last_note',e.note, 'last_hours',e.labor_hours,
     'last_responsible',e.responsible_label, 'last_situation',e.operational_situation
  ) ORDER BY r.planned_for,r.team,r.office,ri.sequence,l.os_id),'[]'::jsonb)
  INTO v_result
  FROM public.sgm_routes r
  JOIN public.sgm_route_items ri
    ON ri.campaign_id=r.campaign_id AND ri.route_id=r.id
  JOIN public.sgm_work_orders wo
    ON wo.campaign_id=ri.campaign_id AND wo.id=ri.work_order_id
  JOIN public.sgm_work_order_orders l
    ON l.campaign_id=wo.campaign_id AND l.work_order_id=wo.id
  LEFT JOIN public.sgm_order_progress p
    ON p.campaign_id=l.campaign_id AND p.os_id=l.os_id
  LEFT JOIN LATERAL (
    SELECT ex.outcome,ex.work_day,ex.recorded_at,ex.note,ex.labor_hours,ex.responsible_label,ex.operational_situation
    FROM public.sgm_execution_entries ex
    WHERE ex.campaign_id=l.campaign_id AND ex.os_id=l.os_id
    ORDER BY ex.recorded_at DESC,ex.id DESC LIMIT 1
  ) e ON true
  WHERE r.campaign_id=p_campaign_id AND r.review='aprovado'
    AND r.planned_for BETWEEN p_from AND p_to
    AND (v_role='gestor' OR EXISTS (
       SELECT 1 FROM public.sgm_operational_scopes s
       WHERE s.campaign_id=r.campaign_id AND s.user_id=v_actor
         AND s.team=r.team AND s.office=r.office AND s.active IS TRUE AND (v_role<>'secretaria_os' OR current_date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date))
         AND r.planned_for BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
    ));
  RETURN v_result;
END;
$body$;


CREATE OR REPLACE FUNCTION sgm_internal.read_route_approvals(
 p_campaign_id uuid, p_from date, p_to date
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $body$
DECLARE
 v_actor uuid := auth.uid();
 v_role text;
 v_result jsonb;
BEGIN
 IF v_actor IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' THEN
  RAISE EXCEPTION 'SGM: autenticacao exigida' USING ERRCODE='42501';
 END IF;
 SELECT role INTO v_role FROM public.sgm_profiles
 WHERE user_id=v_actor AND active IS TRUE;
 IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') THEN
  RAISE EXCEPTION 'SGM: perfil sem acesso' USING ERRCODE='42501';
 END IF;
 IF p_campaign_id IS NULL OR p_from IS NULL OR p_to IS NULL
 OR p_to < p_from OR p_to-p_from > 90 THEN
  RAISE EXCEPTION 'SGM: intervalo invalido' USING ERRCODE='22023';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sgm_campaigns WHERE id=p_campaign_id) THEN
  RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE='23503';
 END IF;
 IF v_role<>'gestor' AND NOT EXISTS (
  SELECT 1 FROM public.sgm_operational_scopes s
  WHERE s.campaign_id=p_campaign_id AND s.user_id=v_actor
   AND s.active IS TRUE AND (v_role<>'secretaria_os' OR current_date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)) AND s.valid_from<=p_to
   AND (s.valid_to IS NULL OR s.valid_to>=p_from)
 ) THEN
  RAISE EXCEPTION 'SGM: nenhum escopo autorizado' USING ERRCODE='42501';
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'route_id',r.id,
  'approved_by',u.email,
  'approved_at',r.approved_at
 ) ORDER BY r.planned_for,r.team,r.office,r.id),'[]'::jsonb)
 INTO v_result
 FROM public.sgm_routes r
 LEFT JOIN auth.users u ON u.id=r.approved_by
 WHERE r.campaign_id=p_campaign_id AND r.review='aprovado'
  AND r.planned_for BETWEEN p_from AND p_to
  AND (v_role='gestor' OR EXISTS (
   SELECT 1 FROM public.sgm_operational_scopes s
   WHERE s.campaign_id=r.campaign_id AND s.user_id=v_actor
    AND s.team=r.team AND s.office=r.office AND s.active IS TRUE AND (v_role<>'secretaria_os' OR current_date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date))
    AND r.planned_for>=s.valid_from
    AND (s.valid_to IS NULL OR r.planned_for<=s.valid_to)
  ));
 RETURN v_result;
END;
$body$;

COMMIT;
