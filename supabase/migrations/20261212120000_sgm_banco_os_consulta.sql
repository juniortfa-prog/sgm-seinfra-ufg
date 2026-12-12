-- SGM SEINFRA/UFG | Banco de OS | consulta integral de demandas abertas
-- Leitura autenticada, sem conceder acesso direto às tabelas operacionais.
BEGIN;

CREATE OR REPLACE FUNCTION sgm_internal.read_bank_os(p_campaign_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $body$
DECLARE
    v_actor uuid;
    v_count integer;
    v_items jsonb;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false'
       OR NOT EXISTS (
           SELECT 1 FROM public.sgm_profiles p
            WHERE p.user_id = v_actor AND p.active IS TRUE
       ) THEN
        RAISE EXCEPTION 'SGM: acesso não autorizado ao Banco de OS'
            USING ERRCODE = '42501';
    END IF;

    IF p_campaign_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.sgm_campaigns c WHERE c.id = p_campaign_id
    ) THEN
        RAISE EXCEPTION 'SGM: campanha não encontrada' USING ERRCODE = '23503';
    END IF;

    SELECT count(*)
      INTO v_count
      FROM public.sgm_orders o
      LEFT JOIN public.sgm_order_progress pr
        ON pr.campaign_id = o.campaign_id AND pr.os_id = o.os_id
      LEFT JOIN public.sgm_os_encerramentos e
        ON e.campaign_id = o.campaign_id AND e.os_id = o.os_id
     WHERE o.campaign_id = p_campaign_id
       AND coalesce(pr.state, 'pendente') <> 'concluida'
       AND e.os_id IS NULL;

    SELECT coalesce(jsonb_agg(
        jsonb_build_object(
            'os_id', o.os_id,
            'progress_state', coalesce(pr.state, 'pendente'),
            'work_order_id', l.work_order_id,
            'work_order_state', wo.state,
            'work_order_title', wo.title,
            'work_order_team', wo.team,
            'work_order_office', wo.office,
            'work_order_location', wo.location_label,
            'linked_at', l.linked_at
        ) ORDER BY o.source_position
    ), '[]'::jsonb)
      INTO v_items
      FROM public.sgm_orders o
      LEFT JOIN public.sgm_order_progress pr
        ON pr.campaign_id = o.campaign_id AND pr.os_id = o.os_id
      LEFT JOIN public.sgm_os_encerramentos e
        ON e.campaign_id = o.campaign_id AND e.os_id = o.os_id
      LEFT JOIN public.sgm_work_order_orders l
        ON l.campaign_id = o.campaign_id AND l.os_id = o.os_id
      LEFT JOIN public.sgm_work_orders wo
        ON wo.campaign_id = l.campaign_id AND wo.id = l.work_order_id
     WHERE o.campaign_id = p_campaign_id
       AND coalesce(pr.state, 'pendente') <> 'concluida'
       AND e.os_id IS NULL;

    RETURN jsonb_build_object(
        'campaign_id', p_campaign_id,
        'count', v_count,
        'items', v_items
    );
END;
$body$;

REVOKE ALL ON FUNCTION sgm_internal.read_bank_os(uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.read_bank_os(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.sgm_consultar_banco_os(p_campaign_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $rpc$
    SELECT sgm_internal.read_bank_os(p_campaign_id);
$rpc$;

REVOKE ALL ON FUNCTION public.sgm_consultar_banco_os(uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_consultar_banco_os(uuid) TO authenticated;

COMMIT;
