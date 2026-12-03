-- SGM SEINFRA/UFG V55.7 | Etapa 3D.3 | HOMOLOGACAO LOCAL
-- Leitura consolidada de Kanban, Agenda e Calendario via RPC.
-- Nenhum GRANT de SELECT/DML direto nas tabelas operacionais.
-- Projeto remoto nao deve receber esta migracao antes da homologacao.
BEGIN;

CREATE FUNCTION sgm_internal.read_schedule(
    p_campaign_id uuid,
    p_from date,
    p_to date
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $body$
DECLARE
    v_actor uuid;
    v_role text;
    v_routes jsonb;
    v_items_count integer;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE='42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles
      WHERE user_id=v_actor AND active IS TRUE;
    -- Liberacao piloto somente para Gestor; escopo por equipe sera implementado depois.
    IF v_role IS DISTINCT FROM 'gestor' THEN
        RAISE EXCEPTION 'SGM: perfil sem acesso a programacao nesta fase'
            USING ERRCODE='42501';
    END IF;
    IF p_campaign_id IS NULL OR p_from IS NULL OR p_to IS NULL
       OR p_to < p_from OR (p_to-p_from) > 90 THEN
        RAISE EXCEPTION 'SGM: intervalo invalido (maximo 91 dias inclusivos)'
            USING ERRCODE='22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.sgm_campaigns WHERE id=p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE='23503';
    END IF;

    SELECT coalesce(jsonb_agg(
        jsonb_build_object(
            'id', r.id,
            'planned_for', r.planned_for,
            'team', r.team,
            'office', r.office,
            'review', r.review,
            'revision', r.revision,
            'items', (
                SELECT coalesce(jsonb_agg(
                    jsonb_build_object(
                        'work_order_id', ri.work_order_id,
                        'sequence', ri.sequence,
                        'title', ot.title,
                        'location_label', ot.location_label,
                        'state', ot.state,
                        'revision', ot.revision,
                        'team', ot.team,
                        'office', ot.office,
                        'os_count', (
                            SELECT count(*) FROM public.sgm_work_order_orders l
                             WHERE l.campaign_id=ri.campaign_id
                               AND l.work_order_id=ri.work_order_id
                        )
                    ) ORDER BY ri.sequence
                ), '[]'::jsonb)
                FROM public.sgm_route_items ri
                JOIN public.sgm_work_orders ot
                  ON ot.campaign_id=ri.campaign_id
                 AND ot.id=ri.work_order_id
                WHERE ri.campaign_id=r.campaign_id AND ri.route_id=r.id
            )
        ) ORDER BY r.planned_for,r.team,r.office,r.id
    ), '[]'::jsonb)
    INTO v_routes
    FROM public.sgm_routes r
    WHERE r.campaign_id=p_campaign_id
      AND r.planned_for BETWEEN p_from AND p_to;

    SELECT count(*) INTO v_items_count
    FROM public.sgm_route_items ri
    JOIN public.sgm_routes r ON r.campaign_id=ri.campaign_id AND r.id=ri.route_id
    WHERE r.campaign_id=p_campaign_id AND r.planned_for BETWEEN p_from AND p_to;

    RETURN jsonb_build_object(
        'campaign_id',p_campaign_id,
        'from',p_from,
        'to',p_to,
        'route_count',jsonb_array_length(v_routes),
        'item_count',v_items_count,
        'routes',v_routes
    );
END;
$body$;

REVOKE ALL ON FUNCTION sgm_internal.read_schedule(uuid,date,date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.read_schedule(uuid,date,date)
  TO authenticated;

-- Ponto de entrada da Data API: invocador normal, sem privilégio de tabelas.
CREATE FUNCTION public.sgm_consultar_programacao(
    p_campaign_id uuid, p_from date, p_to date
) RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $rpc$
    SELECT sgm_internal.read_schedule(p_campaign_id,p_from,p_to);
$rpc$;
REVOKE ALL ON FUNCTION public.sgm_consultar_programacao(uuid,date,date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_consultar_programacao(uuid,date,date)
  TO authenticated;
COMMIT;
