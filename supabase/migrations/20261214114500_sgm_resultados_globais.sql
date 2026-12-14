-- SGM: leitura institucional dos resultados globais por qualquer perfil operacional.
-- Não altera escopos de edição de OS/OT nem expõe detalhes dos atendimentos.
-- Fonte única dos indicadores: sgm_order_progress + sgm_os_encerramentos.
CREATE OR REPLACE FUNCTION sgm_internal.resultados_globais(
  p_campaign_id uuid, p_from date, p_to date
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO ''
AS $body$
DECLARE
  v_actor uuid := auth.uid();
  v_role text;
  v_items jsonb;
  v_rota_total integer;
  v_ot_total integer;
  v_sem_roteiro integer;
BEGIN
  IF v_actor IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' THEN
    RAISE EXCEPTION 'SGM: autenticação obrigatória' USING ERRCODE='42501';
  END IF;
  SELECT role INTO v_role FROM public.sgm_profiles
   WHERE user_id=v_actor AND active IS TRUE;
  IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') THEN
    RAISE EXCEPTION 'SGM: perfil sem acesso aos indicadores globais' USING ERRCODE='42501';
  END IF;
  IF p_campaign_id IS NULL OR p_from IS NULL OR p_to IS NULL
     OR p_to < p_from OR p_to > p_from + 90 THEN
    RAISE EXCEPTION 'SGM: período inválido' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sgm_campaigns WHERE id=p_campaign_id) THEN
    RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE='23503';
  END IF;
  -- Registro mínimo, sem notas, autores ou informação confidencial das oficinas.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'os_id',o.os_id,
    'status',CASE
      WHEN e.os_id IS NOT NULL OR pr.state='concluida' THEN 'concluida'
      WHEN pr.state='nao_executada' THEN 'nao_executada'
      ELSE 'aberta' END,
    'dia',CASE WHEN e.os_id IS NOT NULL THEN e.dia
      WHEN pr.state='concluida' THEN (
        SELECT x.work_day FROM public.sgm_execution_entries x
        WHERE x.campaign_id=o.campaign_id AND x.os_id=o.os_id
          AND x.outcome='concluida'
        ORDER BY x.recorded_at DESC,x.id DESC LIMIT 1)
      ELSE NULL END
  ) ORDER BY o.source_position), '[]'::jsonb)
    INTO v_items
    FROM public.sgm_orders o
    LEFT JOIN public.sgm_order_progress pr ON pr.campaign_id=o.campaign_id AND pr.os_id=o.os_id
    LEFT JOIN public.sgm_os_encerramentos e ON e.campaign_id=o.campaign_id AND e.os_id=o.os_id
    WHERE o.campaign_id=p_campaign_id
      AND (e.os_id IS NOT NULL OR pr.state IN ('concluida','nao_executada'));

  SELECT count(*) INTO v_rota_total FROM public.sgm_routes r
   WHERE r.campaign_id=p_campaign_id AND r.planned_for BETWEEN p_from AND p_to;
  SELECT count(*) INTO v_ot_total FROM public.sgm_route_items ri
   JOIN public.sgm_routes r ON r.campaign_id=ri.campaign_id AND r.id=ri.route_id
   WHERE r.campaign_id=p_campaign_id AND r.planned_for BETWEEN p_from AND p_to;
  SELECT count(*) INTO v_sem_roteiro FROM public.sgm_work_orders w
   WHERE w.campaign_id=p_campaign_id
     AND w.state IN ('rascunho','programada','em_execucao')
     AND NOT EXISTS (
       SELECT 1 FROM public.sgm_route_items ri
       WHERE ri.campaign_id=w.campaign_id AND ri.work_order_id=w.id
     );
  RETURN jsonb_build_object(
    'campaign_id',p_campaign_id, 'items',v_items,
    'route_total',v_rota_total, 'ot_total',v_ot_total,
    'sem_roteiro_total',v_sem_roteiro);
END;
$body$;

CREATE OR REPLACE FUNCTION public.sgm_resultados_globais(
  p_campaign_id uuid,p_from date,p_to date
) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO ''
AS $body$
 SELECT sgm_internal.resultados_globais(p_campaign_id,p_from,p_to);
$body$;

REVOKE ALL ON FUNCTION public.sgm_resultados_globais(uuid,date,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.sgm_resultados_globais(uuid,date,date) TO authenticated;
REVOKE ALL ON FUNCTION sgm_internal.resultados_globais(uuid,date,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION sgm_internal.resultados_globais(uuid,date,date) TO authenticated;
