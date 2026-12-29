-- SGM V55.108 — Supervisor gera OT e vincula OS a OT existente pelo Banco de OS (antes só o Gestor).
-- Só muda a conferência de perfil; o resto das três funções fica igual.

CREATE OR REPLACE FUNCTION sgm_internal.create_work_order(p_campaign_id uuid, p_team text, p_office text, p_location_label text, p_title text, p_os_ids text[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_ot uuid;
    v_os_ids text[];
    v_n integer;
    v_team text;
    v_office text;
    v_location text;
    v_title text;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL
       OR COALESCE(auth.jwt() ->> 'is_anonymous', 'false') <> 'false'
    THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada'
            USING ERRCODE = '42501';
    END IF;

    SELECT p.role INTO v_role
      FROM public.sgm_profiles AS p
     WHERE p.user_id = v_actor AND p.active IS TRUE;

    -- Autorizacao conservadora da 3D.1: apenas Gestor pode criar OT.
    -- Supervisor/Encarregado/Secretaria serao tratados nas etapas seguintes.
    IF v_role IS NULL OR v_role NOT IN ('gestor', 'supervisor') THEN  -- V55.108: Supervisor também cria OT
        RAISE EXCEPTION 'SGM: perfil sem permissao para criar OT'
            USING ERRCODE = '42501';
    END IF;

    v_team := btrim(p_team);
    v_office := btrim(p_office);
    v_location := btrim(p_location_label);
    v_title := btrim(p_title);

    IF COALESCE(length(v_team), 0) NOT BETWEEN 1 AND 100
       OR COALESCE(length(v_office), 0) NOT BETWEEN 1 AND 100
       OR COALESCE(length(v_location), 0) NOT BETWEEN 1 AND 240
       OR COALESCE(length(v_title), 0) NOT BETWEEN 1 AND 240
    THEN
        RAISE EXCEPTION 'SGM: equipe, oficina, localidade ou titulo invalido'
            USING ERRCODE = '22023';
    END IF;

    IF p_campaign_id IS NULL
       OR NOT EXISTS (
            SELECT 1 FROM public.sgm_campaigns c WHERE c.id = p_campaign_id
       )
    THEN
        RAISE EXCEPTION 'SGM: campanha nao encontrada'
            USING ERRCODE = '23503';
    END IF;

    IF p_os_ids IS NULL OR COALESCE(cardinality(p_os_ids), 0) NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'SGM: informe de 1 a 100 OS distintas'
            USING ERRCODE = '22023';
    END IF;

    SELECT array_agg(btrim(u.os_id) ORDER BY u.ord)
      INTO v_os_ids
      FROM unnest(p_os_ids) WITH ORDINALITY AS u(os_id, ord);

    IF EXISTS (
        SELECT 1 FROM unnest(v_os_ids) AS x(os_id)
         WHERE x.os_id IS NULL OR x.os_id = ''
    ) OR (
        SELECT COUNT(DISTINCT x.os_id) FROM unnest(v_os_ids) AS x(os_id)
    ) <> cardinality(v_os_ids) THEN
        RAISE EXCEPTION 'SGM: OS vazia ou repetida na selecao'
            USING ERRCODE = '22023';
    END IF;

    SELECT COUNT(*) INTO v_n
      FROM public.sgm_orders AS o
     WHERE o.campaign_id = p_campaign_id AND o.os_id = ANY(v_os_ids);
    IF v_n <> cardinality(v_os_ids) THEN
        RAISE EXCEPTION 'SGM: a selecao contem OS inexistente na campanha'
            USING ERRCODE = '23503';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.sgm_work_order_orders AS l
         WHERE l.campaign_id = p_campaign_id AND l.os_id = ANY(v_os_ids)
    ) THEN
        RAISE EXCEPTION 'SGM: uma ou mais OS ja estao vinculadas a uma OT'
            USING ERRCODE = '23505';
    END IF;

    -- As tres insercoes seguintes ocorrem em UMA transacao da chamada RPC.
    -- Se houver colisao concorrente no vinculo, a PK desfaz toda a criacao.
    INSERT INTO public.sgm_work_orders
        (campaign_id, team, office, location_label, title, state, created_by)
    VALUES
        (p_campaign_id, v_team, v_office, v_location, v_title, 'rascunho', v_actor)
    RETURNING id INTO v_ot;

    INSERT INTO public.sgm_work_order_orders
        (campaign_id, os_id, work_order_id, linked_by)
    SELECT p_campaign_id, x.os_id, v_ot, v_actor
      FROM unnest(v_os_ids) AS x(os_id);

    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> cardinality(v_os_ids) THEN
        RAISE EXCEPTION 'SGM: falha ao vincular todas as OS'
            USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.sgm_operational_events
        (campaign_id, entity_kind, entity_key, action, before_state,
         after_state, actor_user_id)
    VALUES (
        p_campaign_id,
        'OT',
        v_ot::text,
        'criar_ot',
        NULL,
        jsonb_build_object(
            'id', v_ot,
            'state', 'rascunho',
            'team', v_team,
            'office', v_office,
            'location_label', v_location,
            'title', v_title,
            'os_ids', to_jsonb(v_os_ids)
        ),
        v_actor
    );

    RETURN v_ot;
END;
$function$;

CREATE OR REPLACE FUNCTION sgm_internal.generate_work_orders_batch(p_campaign_id uuid, p_proposals jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_item jsonb;
    v_os text[];
    v_ot uuid;
    v_day date;
    v_out jsonb := '[]'::jsonb;
    v_placed integer := 0;
    v_n integer;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles
     WHERE user_id = v_actor AND active IS TRUE;
    -- V55.108: Supervisor também gera OT a partir do Banco de OS.
    IF v_role IS NULL OR v_role NOT IN ('gestor', 'supervisor') THEN
        RAISE EXCEPTION 'SGM: somente Gestor ou Supervisor geram OT a partir das OS' USING ERRCODE = '42501';
    END IF;
    IF p_campaign_id IS NULL OR jsonb_typeof(p_proposals) IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_proposals) NOT BETWEEN 1 AND 300 THEN
        RAISE EXCEPTION 'SGM: informe de 1 a 300 OT por lote' USING ERRCODE = '22023';
    END IF;

    -- Uma OS não pode aparecer em duas propostas do mesmo lote.
    SELECT count(*) - count(DISTINCT x) INTO v_n
      FROM jsonb_array_elements(p_proposals) p,
           jsonb_array_elements_text(p -> 'os_ids') x;
    IF v_n <> 0 THEN
        RAISE EXCEPTION 'SGM: a mesma OS aparece em mais de uma OT do lote' USING ERRCODE = '22023';
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_proposals) LOOP
        IF jsonb_typeof(v_item) IS DISTINCT FROM 'object'
           OR jsonb_typeof(v_item -> 'os_ids') IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'SGM: proposta de OT invalida' USING ERRCODE = '22023';
        END IF;
        SELECT array_agg(x ORDER BY ord) INTO v_os
          FROM jsonb_array_elements_text(v_item -> 'os_ids') WITH ORDINALITY AS t(x, ord);

        -- OS já concluída não entra em OT nova.
        IF EXISTS (SELECT 1 FROM public.sgm_order_progress pr
                    WHERE pr.campaign_id = p_campaign_id AND pr.os_id = ANY(v_os)
                      AND pr.state = 'concluida') THEN
            RAISE EXCEPTION 'SGM: a proposta contem OS ja concluida' USING ERRCODE = '23514';
        END IF;

        v_ot := sgm_internal.create_work_order(
            p_campaign_id, v_item ->> 'team', v_item ->> 'office',
            v_item ->> 'location_label', v_item ->> 'title', v_os);

        v_day := NULL;
        IF v_item ? 'planned_for' AND jsonb_typeof(v_item -> 'planned_for') = 'string' THEN
            BEGIN
                v_day := (v_item ->> 'planned_for')::date;
            EXCEPTION WHEN others THEN
                RAISE EXCEPTION 'SGM: data da proposta invalida' USING ERRCODE = '22023';
            END;
            PERFORM sgm_internal.move_work_order_to_day(p_campaign_id, v_ot, v_day, 1);
            v_placed := v_placed + 1;
        END IF;
        v_out := v_out || jsonb_build_object('work_order_id', v_ot, 'planned_for', v_day,
                                             'os_count', cardinality(v_os));
    END LOOP;

    RETURN jsonb_build_object('campaign_id', p_campaign_id,
        'created', jsonb_array_length(v_out), 'placed', v_placed, 'items', v_out);
END;
$function$;

CREATE OR REPLACE FUNCTION sgm_internal.link_orders_existing_work_order(p_campaign_id uuid, p_work_order_id uuid, p_os_ids text[], p_expected_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_ot public.sgm_work_orders%ROWTYPE;
  v_ids text[];
  v_count int;
  v_existing int;
  v_new_rev bigint;
BEGIN
  IF v_actor IS NULL OR COALESCE(auth.jwt()->>'is_anonymous','false') <> 'false'
     OR NOT EXISTS (SELECT 1 FROM public.sgm_profiles p
        WHERE p.user_id=v_actor AND p.active AND p.role IN ('gestor','supervisor'))
  THEN RAISE EXCEPTION 'SGM: apenas Gestor ou Supervisor podem vincular OS' USING ERRCODE='42501'; END IF;
  IF p_campaign_id IS NULL OR p_work_order_id IS NULL OR p_expected_revision IS NULL
     OR cardinality(p_os_ids) NOT BETWEEN 1 AND 100
  THEN RAISE EXCEPTION 'SGM: seleção ou revisão inválida' USING ERRCODE='22023'; END IF;

  SELECT * INTO v_ot FROM public.sgm_work_orders
   WHERE campaign_id=p_campaign_id AND id=p_work_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SGM: OT não encontrada' USING ERRCODE='23503'; END IF;
  IF v_ot.state NOT IN ('rascunho','programada')
     OR v_ot.checked_at IS NOT NULL OR v_ot.finalized_at IS NOT NULL
  THEN RAISE EXCEPTION 'SGM: OT já em execução, concluída ou finalizada' USING ERRCODE='23514'; END IF;
  IF v_ot.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'SGM: revisão da OT mudou; atualize antes de vincular' USING ERRCODE='40001'; END IF;

  SELECT array_agg(btrim(x.os_id) ORDER BY x.ordinality)
  INTO v_ids FROM unnest(p_os_ids) WITH ORDINALITY x(os_id,ordinality);
  IF EXISTS (SELECT 1 FROM unnest(v_ids) x WHERE x IS NULL OR x='')
     OR cardinality(v_ids)<>(SELECT count(DISTINCT x) FROM unnest(v_ids) x)
  THEN RAISE EXCEPTION 'SGM: OS vazia ou repetida' USING ERRCODE='22023'; END IF;

  SELECT count(*) INTO v_count FROM public.sgm_orders o
  WHERE o.campaign_id=p_campaign_id AND o.os_id=ANY(v_ids)
    AND lower(btrim(COALESCE(o.prepared_classification->>'tipo_de_oficina','')))=lower(btrim(v_ot.office))
    AND lower(btrim(COALESCE(o.reconciled_location->>'team','')))=lower(btrim(v_ot.team))
    AND lower(btrim(COALESCE(o.reconciled_location->>'building','')))=lower(btrim(v_ot.location_label));
  IF v_count<>cardinality(v_ids) THEN
    RAISE EXCEPTION 'SGM: OS de equipe, oficina ou prédio incompatível com a OT' USING ERRCODE='23514'; END IF;

  IF EXISTS (SELECT 1 FROM public.sgm_order_progress p
    WHERE p.campaign_id=p_campaign_id AND p.os_id=ANY(v_ids) AND p.state='concluida')
    OR EXISTS (SELECT 1 FROM public.sgm_os_encerramentos e
      WHERE e.campaign_id=p_campaign_id AND e.os_id=ANY(v_ids))
    OR EXISTS (SELECT 1 FROM public.sgm_work_order_orders l
      WHERE l.campaign_id=p_campaign_id AND l.os_id=ANY(v_ids))
  THEN RAISE EXCEPTION 'SGM: OS encerrada ou já vinculada' USING ERRCODE='23505'; END IF;
  SELECT count(*) INTO v_existing FROM public.sgm_work_order_orders l
   WHERE l.campaign_id=p_campaign_id AND l.work_order_id=p_work_order_id;
  IF v_existing + cardinality(v_ids)>100 THEN
    RAISE EXCEPTION 'SGM: limite de 100 OS por OT excedido' USING ERRCODE='22023'; END IF;

  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by)
    SELECT p_campaign_id, x, p_work_order_id, v_actor FROM unnest(v_ids) x;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count<>cardinality(v_ids) THEN RAISE EXCEPTION 'SGM: vínculo incompleto' USING ERRCODE='23514'; END IF;

  UPDATE public.sgm_work_orders SET revision=revision+1,updated_at=now()
   WHERE id=p_work_order_id AND campaign_id=p_campaign_id RETURNING revision INTO v_new_rev;

  INSERT INTO public.sgm_operational_events(campaign_id,entity_kind,entity_key,action,before_state,after_state,actor_user_id)
  VALUES (p_campaign_id,'OT',p_work_order_id::text,'vincular_os_existente',
          jsonb_build_object('revision',p_expected_revision,'os_count',v_existing),
          jsonb_build_object('revision',v_new_rev,'os_ids',to_jsonb(v_ids),'os_count',v_existing+v_count),v_actor);
  RETURN jsonb_build_object('work_order_id',p_work_order_id,'linked',v_count,'revision',v_new_rev);
END
$function$;
