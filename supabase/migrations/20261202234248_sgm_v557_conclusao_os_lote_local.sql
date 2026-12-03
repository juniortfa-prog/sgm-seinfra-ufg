-- Conclusao operacional individual e em lote da homologacao local.
BEGIN;

CREATE OR REPLACE FUNCTION sgm_internal.close_os(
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
   OR length(p_note)>2000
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

ALTER TABLE public.sgm_execution_entries
  ADD COLUMN labor_hours numeric CHECK (labor_hours BETWEEN 0 AND 100000),
  ADD COLUMN responsible_label text CHECK (length(responsible_label) <= 200),
  ADD COLUMN operational_situation text CHECK (operational_situation IN
    ('concluida','nao_executada','nao_localizada','cancelamento_solicitado'));

CREATE UNIQUE INDEX sgm_os_batch_request_uq
ON public.sgm_operational_events(campaign_id,(after_state->>'request_id'))
WHERE entity_kind='OT' AND action='registrar_lote_os';

CREATE FUNCTION sgm_internal.complete_os_batch(
  p_campaign_id uuid, p_work_order_id uuid, p_items jsonb,
  p_work_day date, p_outcome text, p_note text, p_hours numeric, p_responsible text,
  p_expected_ot_revision bigint, p_request_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $body$
DECLARE
  v_actor uuid := auth.uid();
  v_role text;
  v_note text := nullif(btrim(p_note),'');
  v_responsible text := nullif(btrim(p_responsible),'');
  v_payload jsonb;
  v_previous public.sgm_operational_events%ROWTYPE;
  v_route public.sgm_routes%ROWTYPE;
  v_revision bigint;
  v_os_revision bigint;
  v_item record;
  v_entry jsonb;
  v_closed jsonb;
  v_result jsonb;
BEGIN
  SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id=v_actor AND active;
  IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado')
     OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' THEN
    RAISE EXCEPTION 'SGM: perfil sem autorizacao operacional' USING ERRCODE='42501';
  END IF;
  IF p_campaign_id IS NULL OR p_work_order_id IS NULL OR p_request_id IS NULL
     OR p_work_day IS NULL OR p_expected_ot_revision IS NULL OR p_expected_ot_revision<1
     OR p_outcome IS NULL OR p_outcome NOT IN
        ('concluida','nao_executada','nao_localizada','cancelamento_solicitado')
     OR (p_outcome<>'concluida' AND v_note IS NULL)
     OR length(p_note)>2000 OR length(p_responsible)>200
     OR (p_hours IS NOT NULL AND p_hours NOT BETWEEN 0 AND 100000)
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'SGM: parametros de lote invalidos' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 500 OR EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_items) AS i(os_id text, os_revision bigint)
    WHERE i.os_id IS NULL OR length(btrim(i.os_id)) NOT BETWEEN 1 AND 120
       OR i.os_revision IS NULL OR i.os_revision<0
  ) OR jsonb_array_length(p_items) <> (
    SELECT count(DISTINCT i.os_id) FROM jsonb_to_recordset(p_items) AS i(os_id text)
  ) THEN
    RAISE EXCEPTION 'SGM: selecao de OS invalida ou duplicada' USING ERRCODE='22023';
  END IF;

  -- A mesma ordem de bloqueios das RPCs individuais evita intercalar uma baixa com o lote.
  SELECT revision INTO v_revision FROM public.sgm_work_orders
    WHERE campaign_id=p_campaign_id AND id=p_work_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SGM: OT inexistente' USING ERRCODE='23503';
  END IF;
  SELECT r.* INTO v_route FROM public.sgm_route_items ri
  JOIN public.sgm_routes r ON r.campaign_id=ri.campaign_id AND r.id=ri.route_id
  WHERE ri.campaign_id=p_campaign_id AND ri.work_order_id=p_work_order_id;
  IF NOT FOUND OR v_route.review<>'aprovado' OR v_route.planned_for>current_date THEN
    RAISE EXCEPTION 'SGM: lote exige roteiro aprovado e vigente' USING ERRCODE='23514';
  END IF;
  IF v_role<>'gestor' AND NOT EXISTS (
    SELECT 1 FROM public.sgm_operational_scopes s
    WHERE s.campaign_id=p_campaign_id AND s.user_id=v_actor AND s.active
      AND s.team=v_route.team AND s.office=v_route.office
      AND v_route.planned_for BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
      AND p_work_day BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
      AND current_date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
  ) THEN
    RAISE EXCEPTION 'SGM: lote fora do escopo operacional' USING ERRCODE='42501';
  END IF;

  v_payload := jsonb_build_object('items',p_items,'work_day',p_work_day,'outcome',p_outcome,
    'note',v_note,'hours',p_hours,'responsible',v_responsible,'ot_revision',p_expected_ot_revision);
  SELECT * INTO v_previous FROM public.sgm_operational_events
    WHERE campaign_id=p_campaign_id AND entity_kind='OT' AND action='registrar_lote_os'
      AND after_state->>'request_id'=p_request_id::text;
  IF FOUND THEN
    IF v_previous.actor_user_id IS DISTINCT FROM v_actor
       OR v_previous.entity_key IS DISTINCT FROM p_work_order_id::text
       OR v_previous.after_state->'payload' IS DISTINCT FROM v_payload THEN
      RAISE EXCEPTION 'SGM: request_id reutilizado com conteudo divergente' USING ERRCODE='23505';
    END IF;
    RETURN (v_previous.after_state->'result') || '{"changed":false}'::jsonb;
  END IF;
  IF v_revision<>p_expected_ot_revision THEN
    RAISE EXCEPTION 'SGM: revisao da OT desatualizada' USING ERRCODE='40001';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_to_recordset(p_items) AS i(os_id text, os_revision bigint)
    ORDER BY i.os_id
  LOOP
    SELECT revision INTO v_os_revision FROM public.sgm_order_progress
      WHERE campaign_id=p_campaign_id AND os_id=v_item.os_id FOR UPDATE;
    IF coalesce(v_os_revision,0)<>v_item.os_revision THEN
      RAISE EXCEPTION 'SGM: revisao da OS desatualizada' USING ERRCODE='40001';
    END IF;
    v_entry := sgm_internal.record_execution(p_campaign_id,p_work_order_id,v_item.os_id,
      p_work_day,CASE WHEN p_outcome='concluida' THEN 'concluida' ELSE 'nao_executada' END,
      v_note,NULL,NULL,v_revision,gen_random_uuid());
    UPDATE public.sgm_execution_entries e
    SET labor_hours=coalesce(p_hours,previous.labor_hours),
        responsible_label=coalesce(v_responsible,previous.responsible_label),
        operational_situation=p_outcome
    FROM (SELECT
        (SELECT labor_hours FROM public.sgm_execution_entries
         WHERE campaign_id=p_campaign_id AND work_order_id=p_work_order_id AND os_id=v_item.os_id
           AND labor_hours IS NOT NULL ORDER BY id DESC LIMIT 1) AS labor_hours,
        (SELECT responsible_label FROM public.sgm_execution_entries
         WHERE campaign_id=p_campaign_id AND work_order_id=p_work_order_id AND os_id=v_item.os_id
           AND responsible_label IS NOT NULL ORDER BY id DESC LIMIT 1) AS responsible_label
    ) previous
    WHERE e.id=(v_entry->>'entry_id')::bigint;
    v_revision := (v_entry->>'work_order_revision')::bigint;
    IF p_outcome='concluida' THEN
      v_closed := sgm_internal.close_os(p_campaign_id,p_work_order_id,v_item.os_id,v_note,
        v_revision,coalesce(v_os_revision,0)+1,gen_random_uuid());
      v_revision := (v_closed->>'ot_revision')::bigint;
    END IF;
  END LOOP;
  v_result := jsonb_build_object('changed',true,'work_order_id',p_work_order_id,
    'count',jsonb_array_length(p_items),'outcome',p_outcome,'ot_revision',v_revision);
  INSERT INTO public.sgm_operational_events
    (campaign_id,entity_kind,entity_key,action,before_state,after_state,actor_user_id)
  VALUES (p_campaign_id,'OT',p_work_order_id::text,'registrar_lote_os',
    jsonb_build_object('ot_revision',p_expected_ot_revision),
    jsonb_build_object('request_id',p_request_id,'payload',v_payload,'result',v_result),v_actor);
  RETURN v_result;
END;
$body$;

CREATE FUNCTION public.sgm_registrar_lote_os(
  p_campaign_id uuid, p_work_order_id uuid, p_items jsonb,
  p_work_day date, p_outcome text, p_note text, p_hours numeric, p_responsible text,
  p_expected_ot_revision bigint, p_request_id uuid
) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $wrapper$
  SELECT sgm_internal.complete_os_batch(p_campaign_id,p_work_order_id,p_items,p_work_day,
    p_outcome,p_note,p_hours,p_responsible,p_expected_ot_revision,p_request_id);
$wrapper$;

REVOKE ALL ON FUNCTION sgm_internal.complete_os_batch(uuid,uuid,jsonb,date,text,text,numeric,text,bigint,uuid)
  FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.sgm_registrar_lote_os(uuid,uuid,jsonb,date,text,text,numeric,text,bigint,uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.complete_os_batch(uuid,uuid,jsonb,date,text,text,numeric,text,bigint,uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_registrar_lote_os(uuid,uuid,jsonb,date,text,text,numeric,text,bigint,uuid)
  TO authenticated;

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
         AND s.team=r.team AND s.office=r.office AND s.active IS TRUE
         AND r.planned_for BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
    ));
  RETURN v_result;
END;
$body$;
COMMIT;

