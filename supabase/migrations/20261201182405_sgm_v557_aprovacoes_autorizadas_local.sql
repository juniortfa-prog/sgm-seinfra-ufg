-- SGM SEINFRA/UFG 3D.17/3D.18 - EXCLUSIVAMENTE Supabase/PostgreSQL LOCAL.
-- RPC de leitura de aprovador/data. Sem INSERT/UPDATE/DELETE ou SELECT direto via web.
BEGIN;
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
 IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado') THEN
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
   AND s.active IS TRUE AND s.valid_from<=p_to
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
    AND s.team=r.team AND s.office=r.office AND s.active IS TRUE
    AND r.planned_for>=s.valid_from
    AND (s.valid_to IS NULL OR r.planned_for<=s.valid_to)
  ));
 RETURN v_result;
END;
$body$;
REVOKE ALL ON FUNCTION sgm_internal.read_route_approvals(uuid,date,date)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.read_route_approvals(uuid,date,date) TO authenticated;

CREATE OR REPLACE FUNCTION public.sgm_consultar_aprovacoes(
 p_campaign_id uuid, p_from date, p_to date
) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $rpc$
 SELECT sgm_internal.read_route_approvals(p_campaign_id,p_from,p_to);
$rpc$;
REVOKE ALL ON FUNCTION public.sgm_consultar_aprovacoes(uuid,date,date)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_consultar_aprovacoes(uuid,date,date)
 TO authenticated;
COMMIT;
