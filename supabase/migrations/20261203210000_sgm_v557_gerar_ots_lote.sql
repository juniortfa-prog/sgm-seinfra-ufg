-- SGM / SEINFRA-UFG | V55.15 | Etapa 4B — Gerar OT em lote (operação na nuvem)
-- Grava, em UMA transação, as OT propostas pela pré-programação da interface
-- (agrupamento por equipe, oficina e edifício) e, quando houver data, posiciona
-- cada OT no roteiro do dia (criando o roteiro se preciso).
-- Reaproveita as funções já homologadas: create_work_order (somente gestor,
-- OS sem vínculo prévio, auditoria) e move_work_order_to_day (dia útil, data
-- futura, roteiro não aprovado, auditoria). Qualquer falha desfaz o lote inteiro.

BEGIN;

CREATE FUNCTION sgm_internal.generate_work_orders_batch(
    p_campaign_id uuid,
    p_proposals jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $batch$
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
    IF v_role IS DISTINCT FROM 'gestor' THEN
        RAISE EXCEPTION 'SGM: somente o gestor gera OT a partir das OS' USING ERRCODE = '42501';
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
$batch$;
REVOKE ALL ON FUNCTION sgm_internal.generate_work_orders_batch(uuid,jsonb)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.generate_work_orders_batch(uuid,jsonb) TO authenticated;

CREATE FUNCTION public.sgm_gerar_ots_lote(p_campaign_id uuid, p_proposals jsonb)
RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $rpc$ SELECT sgm_internal.generate_work_orders_batch(p_campaign_id, p_proposals); $rpc$;
REVOKE ALL ON FUNCTION public.sgm_gerar_ots_lote(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_gerar_ots_lote(uuid,jsonb) TO authenticated;

COMMIT;
