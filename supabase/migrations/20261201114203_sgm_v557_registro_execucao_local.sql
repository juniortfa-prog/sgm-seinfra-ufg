-- SGM V55.7 | Etapa 3D.12A | REGISTRO DE EXECUCAO (apontamento; NAO baixa OS)
-- EXCLUSIVO POSTGRESQL LOCAL. Nenhuma alteracao das OS historicas.
-- Crie a migracao com o CLI e copie este conteudo. Nao executar remotamente.
BEGIN;

-- Chave da requisicao protege contra duplo clique e repeticao apos falha de rede.
-- Nullable para preservar os apontamentos legados (se houver).
ALTER TABLE public.sgm_execution_entries
    ADD COLUMN IF NOT EXISTS request_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS sgm_execution_entries_request_uq
    ON public.sgm_execution_entries (campaign_id, request_id)
    WHERE request_id IS NOT NULL;

CREATE FUNCTION sgm_internal.record_execution(
    p_campaign_id uuid,
    p_work_order_id uuid,
    p_os_id text,
    p_work_day date,
    p_outcome text,
    p_note text,
    p_started_at time without time zone,
    p_ended_at time without time zone,
    p_expected_revision bigint,
    p_request_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $body$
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
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado') THEN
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
    IF NOT FOUND OR v_route.review <> 'aprovado' THEN
        RAISE EXCEPTION 'SGM: execucao exige roteiro aprovado' USING ERRCODE='23514';
    END IF;
    -- Registro posterior e permitido, mas somente dentro da janela definida.
    IF p_work_day < v_route.planned_for
       OR p_work_day > v_route.planned_for + 30 THEN
        RAISE EXCEPTION 'SGM: data de apontamento fora da janela de atendimento'
            USING ERRCODE='23514';
    END IF;
    IF v_role <> 'gestor' AND NOT EXISTS (
        SELECT 1 FROM public.sgm_operational_scopes s
        WHERE s.campaign_id=p_campaign_id AND s.user_id=v_actor
          AND s.team=v_route.team AND s.office=v_route.office AND s.active IS TRUE
          AND v_route.planned_for BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
          AND p_work_day BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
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
$body$;
REVOKE ALL ON FUNCTION sgm_internal.record_execution(uuid,uuid,text,date,text,text,time,time,bigint,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.record_execution(uuid,uuid,text,date,text,text,time,time,bigint,uuid)
  TO authenticated;

CREATE FUNCTION public.sgm_registrar_atendimento(
    p_campaign_id uuid, p_work_order_id uuid, p_os_id text,
    p_work_day date, p_outcome text, p_note text,
    p_started_at time without time zone, p_ended_at time without time zone,
    p_expected_revision bigint, p_request_id uuid
) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $wrapper$
    SELECT sgm_internal.record_execution(p_campaign_id,p_work_order_id,p_os_id,
      p_work_day,p_outcome,p_note,p_started_at,p_ended_at,p_expected_revision,p_request_id);
$wrapper$;
REVOKE ALL ON FUNCTION public.sgm_registrar_atendimento(uuid,uuid,text,date,text,text,time,time,bigint,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_registrar_atendimento(uuid,uuid,text,date,text,text,time,time,bigint,uuid)
  TO authenticated;

-- Mantem RLS e bloqueio de DML direto nas tabelas operacionais.
COMMIT;
