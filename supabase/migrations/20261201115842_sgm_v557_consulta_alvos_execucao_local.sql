-- SGM V55.7 | 3D.12B | Consulta individualizada OT -> OS para apontamento.
-- EXCLUSIVAMENTE PostgreSQL LOCAL. Nao altera OS historicas nem insere atendimentos.
-- Acesso por RPC autorizada. Nenhum GRANT direto em tabelas operacionais.
BEGIN;

CREATE FUNCTION sgm_internal.list_execution_targets(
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
  IF v_role NOT IN ('gestor','supervisor','encarregado') OR v_role IS NULL THEN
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
     'last_outcome',e.outcome,'last_work_day',e.work_day,
     'last_recorded_at',e.recorded_at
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
    SELECT ex.outcome,ex.work_day,ex.recorded_at
    FROM public.sgm_execution_entries ex
    WHERE ex.campaign_id=l.campaign_id AND ex.os_id=l.os_id
    ORDER BY ex.recorded_at DESC,ex.id DESC LIMIT 1
  ) e ON true
  WHERE r.campaign_id=p_campaign_id AND r.review='aprovado'
    AND r.planned_for BETWEEN p_from AND p_to
    AND (v_role='gestor' OR EXISTS (
       SELECT 1 FROM public.sgm_operational_scopes s
       WHERE s.campaign_id=r.campaign_id AND s.user_id=v_actor
         AND s.team=r.team AND s.office=r.office AND s.active IS TRUE
         AND r.planned_for BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
    ));
  RETURN v_result;
END;
$body$;
REVOKE ALL ON FUNCTION sgm_internal.list_execution_targets(uuid,date,date)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.list_execution_targets(uuid,date,date)
  TO authenticated;

CREATE FUNCTION public.sgm_consultar_alvos_execucao(
  p_campaign_id uuid,p_from date,p_to date
) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $wrapper$
  SELECT sgm_internal.list_execution_targets(p_campaign_id,p_from,p_to);
$wrapper$;
REVOKE ALL ON FUNCTION public.sgm_consultar_alvos_execucao(uuid,date,date)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_consultar_alvos_execucao(uuid,date,date)
 TO authenticated;

COMMIT;
