-- SGM V55.91 — Cartão "OS concluídas pela manutenção" na tela de campo.
-- RPC sgm_campo_conquistas(código da campanha): só contagens da base operacional (24 meses),
-- sem descrição de OS, motivo ou nome de pessoa. Qualquer perfil ativo pode ver.
-- Concluídas = executadas + encerradas sem execução (mesma regra do Painel de Resultados).
BEGIN;

CREATE OR REPLACE FUNCTION sgm_internal.campo_conquistas(p_campaign_code text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_role text; v_c uuid; v jsonb;
        v_semana date := date_trunc('week', (now() AT TIME ZONE 'America/Sao_Paulo')::date)::date;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL THEN
        RAISE EXCEPTION 'SGM: perfil sem acesso ativo ao SGM' USING ERRCODE = '42501';
    END IF;
    SELECT id INTO v_c FROM public.sgm_campaigns WHERE code = p_campaign_code;
    IF v_c IS NULL THEN RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '23503'; END IF;
    WITH base AS (
        SELECT
            coalesce(nullif(o.reconciled_location->>'team',''), nullif(o.prepared_classification->>'equipe_de_referencia',''), nullif(o.original_os->>'team',''), 'Sem equipe') AS equipe,
            coalesce(nullif(o.prepared_classification->>'tipo_de_oficina',''), nullif(o.original_os->>'office',''), 'Sem oficina') AS oficina,
            CASE WHEN e.os_id IS NOT NULL THEN e.dia
                 WHEN p.state = 'concluida' THEN (p.closed_at AT TIME ZONE 'America/Sao_Paulo')::date END AS dia,
            (e.os_id IS NOT NULL OR p.state = 'concluida') AS feita
          FROM public.sgm_orders o
          LEFT JOIN public.sgm_os_encerramentos e ON e.campaign_id = o.campaign_id AND e.os_id = o.os_id
          LEFT JOIN public.sgm_order_progress p ON p.campaign_id = o.campaign_id AND p.os_id = o.os_id
         WHERE o.campaign_id = v_c AND o.in_v549_24m_balance
    ), feitas AS (SELECT * FROM base WHERE feita),
    escopos AS (
        SELECT DISTINCT s.team, s.office FROM public.sgm_operational_scopes s
         WHERE s.campaign_id = v_c AND s.user_id = v_actor AND s.active
    )
    SELECT jsonb_build_object(
        'concluidas', (SELECT count(*) FROM feitas),
        'total', (SELECT count(*) FROM base),
        'semana_atual', (SELECT count(*) FROM feitas WHERE dia >= v_semana),
        'semana_passada', (SELECT count(*) FROM feitas WHERE dia >= v_semana - 7 AND dia < v_semana),
        'escopos', (SELECT coalesce(jsonb_agg(jsonb_build_object('equipe', x.team, 'oficina', x.office,
                        'concluidas', (SELECT count(*) FROM feitas f WHERE (f.equipe = x.team OR f.equipe LIKE x.team || ' %') AND f.oficina = x.office),
                        'equipe_concluidas', (SELECT count(*) FROM feitas f WHERE f.equipe = x.team OR f.equipe LIKE x.team || ' %'))
                        ORDER BY x.team, x.office), '[]') FROM escopos x)
    ) INTO v;
    RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.sgm_campo_conquistas(p_campaign_code text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.campo_conquistas(p_campaign_code); $$;

REVOKE ALL ON FUNCTION sgm_internal.campo_conquistas(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sgm_campo_conquistas(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.campo_conquistas(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_campo_conquistas(text) TO authenticated;

COMMIT;
