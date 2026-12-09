-- SGM V55.50 — Conclusão direta (decisão do gestor em 09/12/2026: "eu confio no pessoal").
--  * O colaborador marca "Executei" na tela de campo e a OS já fica CONCLUÍDA (baixa no nome dele);
--    "Não consegui" fica IMPEDIDA com o motivo e volta a programar. Não há mais fila de conferência.
--  * Quando a última OS da OT é concluída, a OT se conclui sozinha (regra que já existia em close_os).
--  * Secretaria de OS, encarregado, supervisor e gestor concluem VÁRIAS OT de uma vez
--    (sgm_concluir_ots), sempre dentro das equipes/oficinas liberadas (o gestor vê tudo).
--  * Conferência do supervisor e finalização com referência da UFG deixam de ser exigidas.
--  * O escopo vale pelo acesso atual da pessoa (não mais pela data do roteiro), para quem foi liberado
--    depois de o roteiro ser montado.
-- A base histórica de OS não muda.
BEGIN;

-- 1) Quem pode dar baixa: gestor, supervisor, encarregado e secretaria; o colaborador só pela tela de
--    campo (marca posta por field_report nesta mesma transação).
CREATE FUNCTION sgm_internal.pode_baixar(p_role text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT p_role IN ('gestor','supervisor','encarregado','secretaria_os')
    OR (p_role = 'colaborador' AND coalesce(current_setting('sgm.baixa_campo', true), '') = to_char(transaction_timestamp(), 'YYYYMMDDHH24MISSUS')) $$;

-- 2) Baixa, apontamento e lote: mesmas funções da V55.32, com pode_baixar e escopo pelo acesso atual.
CREATE OR REPLACE FUNCTION sgm_internal.close_os(p_campaign_id uuid, p_work_order_id uuid, p_os_id text, p_note text, p_expected_ot_revision bigint, p_expected_os_revision bigint, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 IF v_role IS NULL OR NOT sgm_internal.pode_baixar(v_role) THEN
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
 IF NOT FOUND OR NOT sgm_internal.route_released(v_route.review, p_campaign_id) THEN
   RAISE EXCEPTION 'SGM: baixa exige roteiro aprovado' USING ERRCODE='23514';
 END IF;
 IF sgm_internal.earliest_work_day(p_campaign_id, v_route.planned_for)>current_date THEN
   RAISE EXCEPTION 'SGM: roteiro futuro nao permite baixa' USING ERRCODE='23514';
 END IF;
 IF v_role<>'gestor' AND NOT EXISTS (
   SELECT 1 FROM public.sgm_operational_scopes s
   WHERE s.campaign_id=p_campaign_id AND s.user_id=v_actor
     AND s.team=v_route.team AND s.office=v_route.office AND s.active IS TRUE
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
$function$;


CREATE OR REPLACE FUNCTION sgm_internal.complete_os_batch(p_campaign_id uuid, p_work_order_id uuid, p_items jsonb, p_work_day date, p_outcome text, p_note text, p_hours numeric, p_responsible text, p_expected_ot_revision bigint, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  IF v_role IS NULL OR NOT sgm_internal.pode_baixar(v_role)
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
  IF NOT FOUND OR NOT sgm_internal.route_released(v_route.review, p_campaign_id) OR sgm_internal.earliest_work_day(p_campaign_id, v_route.planned_for)>current_date THEN
    RAISE EXCEPTION 'SGM: lote exige roteiro aprovado e vigente' USING ERRCODE='23514';
  END IF;
  IF v_role<>'gestor' AND NOT EXISTS (
    SELECT 1 FROM public.sgm_operational_scopes s
    WHERE s.campaign_id=p_campaign_id AND s.user_id=v_actor AND s.active
      AND s.team=v_route.team AND s.office=v_route.office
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
$function$;


CREATE OR REPLACE FUNCTION sgm_internal.record_execution(p_campaign_id uuid, p_work_order_id uuid, p_os_id text, p_work_day date, p_outcome text, p_note text, p_started_at time without time zone, p_ended_at time without time zone, p_expected_revision bigint, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_ot public.sgm_work_orders%ROWTYPE;
    v_route public.sgm_routes%ROWTYPE;
    v_existing public.sgm_execution_entries%ROWTYPE;
    v_state text;
    v_old_state text;
    v_progress_revision bigint;
    v_entry_id bigint;
    v_ot_revision bigint;
    v_note text := NULLIF(btrim(p_note), '');
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao obrigatoria' USING ERRCODE='42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles
      WHERE user_id=v_actor AND active IS TRUE;
    IF v_role IS NULL OR NOT sgm_internal.pode_baixar(v_role) THEN
        RAISE EXCEPTION 'SGM: perfil sem permissao para apontar execucao' USING ERRCODE='42501';
    END IF;
    IF p_campaign_id IS NULL OR p_work_order_id IS NULL OR p_request_id IS NULL
       OR p_os_id IS NULL OR length(btrim(p_os_id)) NOT BETWEEN 1 AND 120
       OR p_work_day IS NULL OR p_outcome IS NULL
       OR p_outcome NOT IN ('visita','parcial','concluida','nao_executada')
       OR p_expected_revision IS NULL OR p_expected_revision < 1
       OR length(coalesce(p_note,'')) > 2000
       OR (p_outcome IN ('parcial','nao_executada') AND v_note IS NULL)
       OR (p_ended_at IS NOT NULL AND p_started_at IS NULL)
       OR (p_started_at IS NOT NULL AND p_ended_at IS NOT NULL
           AND p_started_at >= p_ended_at) THEN
        RAISE EXCEPTION 'SGM: parametros de apontamento invalidos' USING ERRCODE='22023';
    END IF;
    IF p_work_day > current_date THEN
        RAISE EXCEPTION 'SGM: nao registrar execucao em data futura' USING ERRCODE='23514';
    END IF;

    -- OT bloqueada para serializar apontamentos e revisoes concorrentes.
    SELECT * INTO v_ot FROM public.sgm_work_orders
       WHERE campaign_id=p_campaign_id AND id=p_work_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SGM: OT nao encontrada' USING ERRCODE='23503';
    END IF;
    IF v_ot.state IN ('concluida','cancelada') THEN
        RAISE EXCEPTION 'SGM: OT encerrada nao recebe apontamentos' USING ERRCODE='23514';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.sgm_work_order_orders l
        WHERE l.campaign_id=p_campaign_id AND l.os_id=p_os_id
          AND l.work_order_id=p_work_order_id
    ) THEN
        RAISE EXCEPTION 'SGM: OS nao esta vinculada a esta OT' USING ERRCODE='23503';
    END IF;
    SELECT r.* INTO v_route FROM public.sgm_route_items ri
    JOIN public.sgm_routes r
      ON r.campaign_id=ri.campaign_id AND r.id=ri.route_id
    WHERE ri.campaign_id=p_campaign_id AND ri.work_order_id=p_work_order_id;
    IF NOT FOUND OR NOT sgm_internal.route_released(v_route.review, p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: execucao exige roteiro aprovado' USING ERRCODE='23514';
    END IF;
    -- Registro posterior e permitido, mas somente dentro da janela definida.
    IF p_work_day < sgm_internal.earliest_work_day(p_campaign_id, v_route.planned_for)
       OR p_work_day > v_route.planned_for + 30 THEN
        RAISE EXCEPTION 'SGM: data de apontamento fora da janela de atendimento'
            USING ERRCODE='23514';
    END IF;
    IF v_role <> 'gestor' AND NOT EXISTS (
        SELECT 1 FROM public.sgm_operational_scopes s
        WHERE s.campaign_id=p_campaign_id AND s.user_id=v_actor
          AND s.team=v_route.team AND s.office=v_route.office AND s.active IS TRUE
    ) THEN
        RAISE EXCEPTION 'SGM: roteiro ou data fora do seu escopo operacional'
            USING ERRCODE='42501';
    END IF;

    -- Retry identico: devolve o apontamento ja gravado, sem novo evento.
    -- A verificacao de identidade/escopo acima ocorre ANTES da idempotencia.
    SELECT * INTO v_existing FROM public.sgm_execution_entries
     WHERE campaign_id=p_campaign_id AND request_id=p_request_id;
    IF FOUND THEN
        IF v_existing.recorded_by IS DISTINCT FROM v_actor
           OR v_existing.work_order_id IS DISTINCT FROM p_work_order_id
           OR v_existing.os_id IS DISTINCT FROM p_os_id
           OR v_existing.work_day IS DISTINCT FROM p_work_day
           OR v_existing.outcome IS DISTINCT FROM p_outcome
           OR v_existing.note IS DISTINCT FROM v_note
           OR v_existing.started_at IS DISTINCT FROM p_started_at
           OR v_existing.ended_at IS DISTINCT FROM p_ended_at THEN
            RAISE EXCEPTION 'SGM: identificador de requisicao reutilizado com dados diferentes'
                USING ERRCODE='23505';
        END IF;
        RETURN jsonb_build_object('entry_id',v_existing.id,
            'work_order_id',p_work_order_id,'os_id',p_os_id,
            'outcome',p_outcome,'changed',false,'work_order_revision',v_ot.revision,
            'os_closed',false);
    END IF;
    IF v_ot.revision <> p_expected_revision THEN
        RAISE EXCEPTION 'SGM: revisao de OT desatualizada' USING ERRCODE='40001';
    END IF;

    SELECT state INTO v_old_state FROM public.sgm_order_progress
      WHERE campaign_id=p_campaign_id AND os_id=p_os_id FOR UPDATE;
    IF v_old_state='concluida' THEN
        RAISE EXCEPTION 'SGM: OS ja encerrada nao recebe apontamento' USING ERRCODE='23514';
    END IF;
    -- 'concluida' aqui identifica resultado do ATENDIMENTO, nao baixa da OS.
    v_state := CASE WHEN p_outcome='nao_executada' THEN 'nao_executada'
                    ELSE 'em_execucao' END;

    INSERT INTO public.sgm_execution_entries
      (campaign_id,work_order_id,os_id,work_day,started_at,ended_at,
       outcome,note,recorded_by,request_id)
    VALUES (p_campaign_id,p_work_order_id,p_os_id,p_work_day,
      p_started_at,p_ended_at,p_outcome,v_note,v_actor,p_request_id)
    RETURNING id INTO v_entry_id;

    INSERT INTO public.sgm_order_progress
      (campaign_id,os_id,state,note,updated_by)
    VALUES (p_campaign_id,p_os_id,v_state,v_note,v_actor)
    ON CONFLICT (campaign_id,os_id) DO UPDATE SET
        state=excluded.state,note=excluded.note,updated_by=excluded.updated_by,
        updated_at=now(),revision=public.sgm_order_progress.revision+1;

    UPDATE public.sgm_work_orders
      SET state='em_execucao',revision=revision+1,updated_at=now()
      WHERE campaign_id=p_campaign_id AND id=p_work_order_id
      RETURNING revision INTO v_ot_revision;

    INSERT INTO public.sgm_operational_events
      (campaign_id,entity_kind,entity_key,action,before_state,after_state,actor_user_id)
    VALUES (p_campaign_id,'EXECUCAO',v_entry_id::text,'registrar_apontamento',
      jsonb_build_object('os_state',v_old_state,'work_order_revision',v_ot.revision),
      jsonb_build_object('work_order_id',p_work_order_id,'os_id',p_os_id,
        'work_day',p_work_day,'outcome',p_outcome,'os_state',v_state,
        'entry_id',v_entry_id,'request_id',p_request_id,
        'work_order_revision',v_ot_revision,'os_closed',false),v_actor);

    RETURN jsonb_build_object('entry_id',v_entry_id,
      'work_order_id',p_work_order_id,'os_id',p_os_id,
      'outcome',p_outcome,'changed',true,
      'work_order_revision',v_ot_revision,'os_closed',false);
END;
$function$;


-- 3) Tela de campo: o que o colaborador marca vale na hora.
CREATE OR REPLACE FUNCTION sgm_internal.field_report(p_campaign_code text, p_work_order_id uuid, p_os_id text, p_kind text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid; v_role text; v_c uuid; v_route public.sgm_routes%ROWTYPE; v_id uuid; v_at timestamptz;
    v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_ot_rev bigint; v_os_rev bigint; v_res jsonb;
BEGIN
    SELECT a.actor, a.role INTO v_actor, v_role FROM sgm_internal.field_actor() a;
    IF p_kind NOT IN ('executada','nao_executada') OR (v_note IS NOT NULL AND length(v_note) > 500)
       OR (p_kind = 'nao_executada' AND (v_note IS NULL OR length(v_note) < 3)) THEN
        RAISE EXCEPTION 'SGM: informe o motivo quando nao conseguir executar' USING ERRCODE = '22023';
    END IF;
    SELECT id INTO v_c FROM public.sgm_campaigns WHERE code = p_campaign_code;
    IF v_c IS NULL THEN RAISE EXCEPTION 'SGM: campanha nao encontrada' USING ERRCODE = '23503'; END IF;
    SELECT r.* INTO v_route FROM public.sgm_route_items ri
      JOIN public.sgm_routes r ON r.campaign_id = ri.campaign_id AND r.id = ri.route_id
      JOIN public.sgm_work_order_orders l ON l.campaign_id = ri.campaign_id AND l.work_order_id = ri.work_order_id
     WHERE ri.campaign_id = v_c AND ri.work_order_id = p_work_order_id AND l.os_id = p_os_id;
    IF NOT FOUND OR NOT sgm_internal.route_released(v_route.review, v_c) THEN
        RAISE EXCEPTION 'SGM: esta OS nao esta em roteiro aprovado' USING ERRCODE = '23514';
    END IF;
    IF NOT sgm_internal.in_scope(v_c, v_actor, v_role, v_route.team, v_route.office) THEN
        RAISE EXCEPTION 'SGM: equipe ou oficina fora do seu acesso' USING ERRCODE = '42501';
    END IF;
    IF sgm_internal.earliest_work_day(v_c, v_route.planned_for) > sgm_internal.today_br() THEN
        RAISE EXCEPTION 'SGM: esta OS ainda nao esta liberada para execucao' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM public.sgm_order_progress WHERE campaign_id = v_c AND os_id = p_os_id AND state = 'concluida')
       OR EXISTS (SELECT 1 FROM public.sgm_work_orders WHERE campaign_id = v_c AND id = p_work_order_id AND state IN ('concluida','cancelada')) THEN
        RAISE EXCEPTION 'SGM: esta OS ja foi concluida' USING ERRCODE = '23514';
    END IF;
    BEGIN
        INSERT INTO public.sgm_field_reports(campaign_id, work_order_id, os_id, kind, note, reported_by)
        VALUES (v_c, p_work_order_id, p_os_id, p_kind, v_note, v_actor) RETURNING id, reported_at INTO v_id, v_at;
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'SGM: esta OS ja foi marcada' USING ERRCODE = '23505';
    END;
    INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (v_c, 'OS', p_os_id, 'relato_campo', NULL,
        jsonb_build_object('report_id', v_id, 'work_order_id', p_work_order_id, 'kind', p_kind, 'note', v_note, 'reported_at', v_at), v_actor);
    -- V55.50: baixa direta, no nome de quem marcou.
    SELECT revision INTO v_ot_rev FROM public.sgm_work_orders WHERE campaign_id = v_c AND id = p_work_order_id;
    SELECT revision INTO v_os_rev FROM public.sgm_order_progress WHERE campaign_id = v_c AND os_id = p_os_id;
    PERFORM set_config('sgm.baixa_campo', to_char(transaction_timestamp(), 'YYYYMMDDHH24MISSUS'), true);
    v_res := sgm_internal.complete_os_batch(v_c, p_work_order_id,
        jsonb_build_array(jsonb_build_object('os_id', p_os_id, 'os_revision', coalesce(v_os_rev, 0))),
        sgm_internal.today_br(), CASE WHEN p_kind = 'executada' THEN 'concluida' ELSE 'nao_executada' END,
        concat_ws(' · ', v_note, 'Marcado na tela de campo'), NULL, left(sgm_internal.person_label(v_actor), 200), v_ot_rev, gen_random_uuid());
    PERFORM set_config('sgm.baixa_campo', '', true);
    UPDATE public.sgm_field_reports SET status = 'confirmado', reviewed_by = v_actor, reviewed_at = now(),
        review_note = 'Baixa direta pela tela de campo' WHERE id = v_id;
    RETURN jsonb_build_object('report_id', v_id, 'status', 'confirmado', 'reported_at', v_at, 'outcome', v_res ->> 'outcome');
END $function$;

-- 4) Concluir várias OT de uma vez: todas as OS ainda abertas de cada OT viram concluídas.
CREATE FUNCTION sgm_internal.concluir_ots(p_campaign_id uuid, p_work_orders uuid[], p_work_day date, p_responsible text, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_role text; v_ot uuid; v_rev bigint; v_items jsonb; v_route public.sgm_routes%ROWTYPE;
    v_n_ot int := 0; v_n_os int := 0; v_puladas int := 0; v_resp text := nullif(btrim(coalesce(p_responsible, '')), '');
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') THEN
        RAISE EXCEPTION 'SGM: perfil sem autorizacao para concluir OT' USING ERRCODE = '42501';
    END IF;
    IF p_campaign_id IS NULL OR p_work_orders IS NULL OR cardinality(p_work_orders) NOT BETWEEN 1 AND 200 THEN
        RAISE EXCEPTION 'SGM: selecione de 1 a 200 OT' USING ERRCODE = '22023';
    END IF;
    IF p_work_day IS NULL OR p_work_day > sgm_internal.today_br() OR p_work_day < sgm_internal.today_br() - 60 THEN
        RAISE EXCEPTION 'SGM: a data da conclusao deve ser hoje ou ate 60 dias atras' USING ERRCODE = '22023';
    END IF;
    IF (v_resp IS NOT NULL AND length(v_resp) > 200) OR (v_note IS NOT NULL AND length(v_note) > 500) THEN
        RAISE EXCEPTION 'SGM: responsavel ou observacao muito longos' USING ERRCODE = '22023';
    END IF;
    FOREACH v_ot IN ARRAY (SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(p_work_orders) x) LOOP
        SELECT revision INTO v_rev FROM public.sgm_work_orders
         WHERE campaign_id = p_campaign_id AND id = v_ot AND state NOT IN ('concluida','cancelada');
        IF NOT FOUND THEN v_puladas := v_puladas + 1; CONTINUE; END IF;
        -- Só OT em roteiro liberado, já no dia, e dentro do acesso de quem conclui; as outras são puladas.
        SELECT r.* INTO v_route FROM public.sgm_route_items ri
          JOIN public.sgm_routes r ON r.campaign_id = ri.campaign_id AND r.id = ri.route_id
         WHERE ri.campaign_id = p_campaign_id AND ri.work_order_id = v_ot;
        IF NOT FOUND OR NOT sgm_internal.route_released(v_route.review, p_campaign_id)
           OR sgm_internal.earliest_work_day(p_campaign_id, v_route.planned_for) > current_date
           OR NOT sgm_internal.in_scope(p_campaign_id, v_actor, v_role, v_route.team, v_route.office) THEN
            v_puladas := v_puladas + 1; CONTINUE;
        END IF;
        SELECT jsonb_agg(jsonb_build_object('os_id', l.os_id, 'os_revision', coalesce(p.revision, 0)) ORDER BY l.os_id) INTO v_items
          FROM public.sgm_work_order_orders l
          LEFT JOIN public.sgm_order_progress p ON p.campaign_id = l.campaign_id AND p.os_id = l.os_id
         WHERE l.campaign_id = p_campaign_id AND l.work_order_id = v_ot AND p.state IS DISTINCT FROM 'concluida';
        IF v_items IS NULL THEN v_puladas := v_puladas + 1; CONTINUE; END IF;
        PERFORM sgm_internal.complete_os_batch(p_campaign_id, v_ot, v_items, p_work_day, 'concluida',
            concat_ws(' · ', v_note, 'Conclusao em lote de OT'), NULL, coalesce(v_resp, left(sgm_internal.person_label(v_actor), 200)), v_rev, gen_random_uuid());
        v_n_ot := v_n_ot + 1; v_n_os := v_n_os + jsonb_array_length(v_items);
    END LOOP;
    RETURN jsonb_build_object('ots', v_n_ot, 'os', v_n_os, 'puladas', v_puladas);
END $$;

CREATE FUNCTION public.sgm_concluir_ots(p_campaign_id uuid, p_work_orders uuid[], p_work_day date, p_responsible text, p_note text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT sgm_internal.concluir_ots(p_campaign_id, p_work_orders, p_work_day, p_responsible, p_note); $$;

DO $grants$
DECLARE f text;
BEGIN
    -- close_os, complete_os_batch, record_execution e field_report mantêm as permissões que já tinham.
    FOREACH f IN ARRAY ARRAY['sgm_internal.pode_baixar(text)',
        'sgm_internal.concluir_ots(uuid,uuid[],date,text,text)','public.sgm_concluir_ots(uuid,uuid[],date,text,text)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
    END LOOP;
END $grants$;

COMMIT;
