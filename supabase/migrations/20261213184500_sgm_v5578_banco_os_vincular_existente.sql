-- SGM: vincular OS ainda aberta a OT existente, sem duplicar vínculo.
-- Chamada autenticada; autorização validada no banco; execução transacional.
CREATE OR REPLACE FUNCTION sgm_internal.link_orders_existing_work_order(
  p_campaign_id uuid, p_work_order_id uuid, p_os_ids text[],
  p_expected_revision bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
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
        WHERE p.user_id=v_actor AND p.active AND p.role='gestor')
  THEN RAISE EXCEPTION 'SGM: apenas Gestor autenticado pode vincular OS' USING ERRCODE='42501'; END IF;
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
$fn$;

REVOKE ALL ON FUNCTION sgm_internal.link_orders_existing_work_order(uuid,uuid,text[],bigint) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.sgm_vincular_os_ot_existente(
  p_campaign_id uuid, p_work_order_id uuid, p_os_ids text[], p_expected_revision bigint
) RETURNS jsonb LANGUAGE sql SET search_path TO ''
AS $fn$ SELECT sgm_internal.link_orders_existing_work_order(p_campaign_id,p_work_order_id,p_os_ids,p_expected_revision); $fn$;
REVOKE ALL ON FUNCTION public.sgm_vincular_os_ot_existente(uuid,uuid,text[],bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.sgm_vincular_os_ot_existente(uuid,uuid,text[],bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.link_orders_existing_work_order(uuid,uuid,text[],bigint) TO authenticated;
