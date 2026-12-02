-- SGM V55.7 | ETAPA 3D.13A | BAIXA CONTROLADA DE OS
-- SOMENTE PostgreSQL LOCAL de homologacao. NAO alterar base remota.
-- Requer as etapas 3D.12A e 3D.12B previamente aplicadas.
-- Crie nova migracao com supabase migration new e copie este conteudo.
BEGIN;

-- Nao aceitar repeticao da mesma requisicao de baixa. A audit trail guarda
-- o request_id para impedir gravacao duplicada em retransmissoes de rede.
CREATE UNIQUE INDEX IF NOT EXISTS sgm_os_close_request_uq
ON public.sgm_operational_events(campaign_id,(after_state->>'request_id'))
WHERE entity_kind='OS' AND action='encerrar_os'
  AND (after_state->>'request_id') IS NOT NULL;

CREATE FUNCTION sgm_internal.close_os(
 p_campaign_id uuid, p_work_order_id uuid, p_os_id text,
 p_note text, p_expected_ot_revision bigint, p_expected_os_revision bigint,
 p_request_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $body$
DECLARE
 v_actor uuid := auth.uid();
 v_role text;
 v_ot public.sgm_work_orders%ROWTYPE;
 v_route public.sgm_routes%ROWTYPE;
 v_os public.sgm_order_progress%ROWTYPE;
 v_last public.sgm_execution_entries%ROWTYPE;
 v_duplicate public.sgm_operational_events%ROWTYPE;
 v_note text := NULLIF(btrim(p_note),'');
 v_new_ot_revision bigint;
 v_new_os_revision bigint;
 v_new_ot_state text;
 v_closed_at timestamptz;
BEGIN
 IF v_actor IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' THEN
   RAISE EXCEPTION 'SGM: autenticacao obrigatoria' USING ERRCODE='42501';
 END IF;
 SELECT role INTO v_role FROM public.sgm_profiles
  WHERE user_id=v_actor AND active IS TRUE;
 IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado') THEN
   RAISE EXCEPTION 'SGM: perfil sem autorizacao de baixa' USING ERRCODE='42501';
 END IF;
 IF p_campaign_id IS NULL OR p_work_order_id IS NULL OR p_request_id IS NULL
   OR p_os_id IS NULL OR length(btrim(p_os_id)) NOT BETWEEN 1 AND 120
   OR v_note IS NULL OR length(p_note)>2000
   OR p_expected_ot_revision IS NULL OR p_expected_ot_revision<1
   OR p_expected_os_revision IS NULL OR p_expected_os_revision<1 THEN
   RAISE EXCEPTION 'SGM: parametros de baixa invalidos' USING ERRCODE='22023';
 END IF;

 -- MESMA ordem de bloqueios do apontamento de execucao: OT primeiro.
 SELECT * INTO v_ot FROM public.sgm_work_orders
  WHERE campaign_id=p_campaign_id AND id=p_work_order_id FOR UPDATE;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'SGM: OT inexistente' USING ERRCODE='23503';
 END IF;
 IF NOT EXISTS (
   SELECT 1 FROM public.sgm_work_order_orders l
   WHERE l.campaign_id=p_campaign_id AND l.work_order_id=p_work_order_id
     AND l.os_id=p_os_id
 ) THEN
   RAISE EXCEPTION 'SGM: OS nao vinculada a esta OT' USING ERRCODE='23503';
 END IF;
 SELECT r.* INTO v_route FROM public.sgm_route_items ri
 JOIN public.sgm_routes r ON r.campaign_id=ri.campaign_id AND r.id=ri.route_id
 WHERE ri.campaign_id=p_campaign_id AND ri.work_order_id=p_work_order_id;
 IF NOT FOUND OR v_route.review<>'aprovado' THEN
   RAISE EXCEPTION 'SGM: baixa exige roteiro aprovado' USING ERRCODE='23514';
 END IF;
 IF v_route.planned_for>current_date THEN
   RAISE EXCEPTION 'SGM: roteiro futuro nao permite baixa' USING ERRCODE='23514';
 END IF;
 IF v_role<>'gestor' AND NOT EXISTS (
   SELECT 1 FROM public.sgm_operational_scopes s
   WHERE s.campaign_id=p_campaign_id AND s.user_id=v_actor
     AND s.team=v_route.team AND s.office=v_route.office AND s.active IS TRUE
     AND v_route.planned_for BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
     AND current_date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
 ) THEN
   RAISE EXCEPTION 'SGM: baixa fora do escopo operacional' USING ERRCODE='42501';
 END IF;

 -- Verificar repeticao autorizada ANTES da revisao. Nunca gera nova auditoria.
 SELECT * INTO v_duplicate FROM public.sgm_operational_events e
 WHERE e.campaign_id=p_campaign_id AND e.entity_kind='OS'
   AND e.action='encerrar_os' AND e.after_state->>'request_id'=p_request_id::text;
 IF FOUND THEN
   IF v_duplicate.actor_user_id IS DISTINCT FROM v_actor
      OR v_duplicate.entity_key IS DISTINCT FROM p_os_id
      OR v_duplicate.after_state->>'work_order_id' IS DISTINCT FROM p_work_order_id::text
      OR v_duplicate.after_state->>'note' IS DISTINCT FROM v_note
      OR (v_duplicate.before_state->>'ot_revision')::bigint IS DISTINCT FROM p_expected_ot_revision
      OR (v_duplicate.before_state->>'os_revision')::bigint IS DISTINCT FROM p_expected_os_revision THEN
     RAISE EXCEPTION 'SGM: request_id reutilizado com conteudo divergente'
       USING ERRCODE='23505';
   END IF;
   RETURN jsonb_build_object('changed',false,'os_id',p_os_id,
     'work_order_id',p_work_order_id,'closed',true,
     'ot_state',v_duplicate.after_state->>'ot_state',
     'ot_revision',(v_duplicate.after_state->>'ot_revision')::bigint,
     'os_revision',(v_duplicate.after_state->>'os_revision')::bigint,
     'closed_at',v_duplicate.after_state->>'closed_at');
 END IF;

 IF v_ot.state IN ('concluida','cancelada') THEN
   RAISE EXCEPTION 'SGM: OT encerrada nao pode receber baixa' USING ERRCODE='23514';
 END IF;
 IF v_ot.revision<>p_expected_ot_revision THEN
   RAISE EXCEPTION 'SGM: revisao da OT desatualizada' USING ERRCODE='40001';
 END IF;
 SELECT * INTO v_os FROM public.sgm_order_progress
  WHERE campaign_id=p_campaign_id AND os_id=p_os_id FOR UPDATE;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'SGM: OS ainda sem apontamento de execucao'
     USING ERRCODE='23514';
 END IF;
 IF v_os.state='concluida' THEN
   RAISE EXCEPTION 'SGM: OS ja encerrada' USING ERRCODE='23514';
 END IF;
 IF v_os.revision<>p_expected_os_revision THEN
   RAISE EXCEPTION 'SGM: revisao da OS desatualizada' USING ERRCODE='40001';
 END IF;
 SELECT * INTO v_last FROM public.sgm_execution_entries e
 WHERE e.campaign_id=p_campaign_id AND e.work_order_id=p_work_order_id
   AND e.os_id=p_os_id ORDER BY e.recorded_at DESC,e.id DESC LIMIT 1;
 IF NOT FOUND OR v_last.outcome<>'concluida' THEN
   RAISE EXCEPTION 'SGM: ultima execucao deve estar marcada como atendimento realizado'
     USING ERRCODE='23514';
 END IF;

 UPDATE public.sgm_order_progress
 SET state='concluida',note=v_note,closed_by=v_actor,closed_at=now(),
     updated_by=v_actor,updated_at=now(),revision=revision+1
 WHERE campaign_id=p_campaign_id AND os_id=p_os_id
 RETURNING revision,closed_at INTO v_new_os_revision,v_closed_at;

 -- Uma OT com varias OS permanece em execucao ate a ultima OS receber baixa.
 v_new_ot_state:=CASE WHEN NOT EXISTS (
   SELECT 1 FROM public.sgm_work_order_orders l
   LEFT JOIN public.sgm_order_progress p
     ON p.campaign_id=l.campaign_id AND p.os_id=l.os_id
   WHERE l.campaign_id=p_campaign_id AND l.work_order_id=p_work_order_id
     AND p.state IS DISTINCT FROM 'concluida'
 ) THEN 'concluida' ELSE 'em_execucao' END;
 UPDATE public.sgm_work_orders SET state=v_new_ot_state,revision=revision+1,updated_at=now()
 WHERE campaign_id=p_campaign_id AND id=p_work_order_id
 RETURNING revision INTO v_new_ot_revision;

 INSERT INTO public.sgm_operational_events
 (campaign_id,entity_kind,entity_key,action,before_state,after_state,actor_user_id)
 VALUES (p_campaign_id,'OS',p_os_id,'encerrar_os',
   jsonb_build_object('state',v_os.state,'ot_revision',v_ot.revision,
     'os_revision',v_os.revision,'last_execution_id',v_last.id),
   jsonb_build_object('state','concluida','work_order_id',p_work_order_id,
     'note',v_note,'request_id',p_request_id,'closed_at',v_closed_at,
     'os_revision',v_new_os_revision,'ot_revision',v_new_ot_revision,
     'ot_state',v_new_ot_state),v_actor);
 RETURN jsonb_build_object('changed',true,'os_id',p_os_id,
   'work_order_id',p_work_order_id,'closed',true,'closed_at',v_closed_at,
   'os_revision',v_new_os_revision,'ot_revision',v_new_ot_revision,
   'ot_state',v_new_ot_state);
END;
$body$;
REVOKE ALL ON FUNCTION sgm_internal.close_os(uuid,uuid,text,text,bigint,bigint,uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.close_os(uuid,uuid,text,text,bigint,bigint,uuid)
  TO authenticated;

CREATE FUNCTION public.sgm_encerrar_os(
 p_campaign_id uuid,p_work_order_id uuid,p_os_id text,p_note text,
 p_expected_ot_revision bigint,p_expected_os_revision bigint,p_request_id uuid
) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $wrapper$
 SELECT sgm_internal.close_os(p_campaign_id,p_work_order_id,p_os_id,p_note,
   p_expected_ot_revision,p_expected_os_revision,p_request_id);
$wrapper$;
REVOKE ALL ON FUNCTION public.sgm_encerrar_os(uuid,uuid,text,text,bigint,bigint,uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_encerrar_os(uuid,uuid,text,text,bigint,bigint,uuid)
  TO authenticated;
COMMIT;
