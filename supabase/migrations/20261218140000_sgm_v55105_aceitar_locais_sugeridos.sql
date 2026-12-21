-- SGM V55.105 — "Sem localização": aceitar, em lote, o local sugerido das OS.
-- Para cada OS escolhida: usa o campus já identificado na OS e o nome de local mostrado na tela.
-- Se o nome bate com um edifício do catálogo daquele campus, fica "edifício identificado";
-- senão, "local explícito". OS sem campus identificado ficam como estão (para corrigir à mão).
-- Cada OS gera um registro de auditoria com o valor anterior (dá para corrigir depois).

CREATE OR REPLACE FUNCTION sgm_internal.aceitar_locais_sugeridos(p_campaign_id uuid, p_itens jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor uuid := sgm_internal.actor_or_fail();
    v_role text; v_c public.sgm_campaigns%ROWTYPE; v_quem text;
    v_item jsonb; v_os text; v_texto text; v_antes jsonb; v_novo jsonb; v_loc jsonb; v_ed jsonb; v_team text;
    v_aceitas integer := 0; v_catalogo integer := 0; v_ignoradas integer := 0; v_saida jsonb := '[]'::jsonb;
    c_de constant text := 'áàâãäéèêëíìîïóòôõöúùûüç'; c_para constant text := 'aaaaaeeeeiiiiooooouuuuc';
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor') THEN
        RAISE EXCEPTION 'SGM: somente gestor ou supervisor corrigem o local da OS' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_c FROM public.sgm_campaigns WHERE id = p_campaign_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '23503'; END IF;
    IF jsonb_typeof(p_itens) <> 'array' OR jsonb_array_length(p_itens) NOT BETWEEN 1 AND 500 THEN
        RAISE EXCEPTION 'SGM: envie de 1 a 500 OS por vez' USING ERRCODE = '22023';
    END IF;
    v_quem := sgm_internal.person_label(v_actor);

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_itens) LOOP
        v_os := btrim(coalesce(v_item ->> 'os_id', ''));
        v_texto := btrim(coalesce(v_item ->> 'texto', ''));
        IF v_os = '' OR v_texto = '' OR length(v_texto) > 220 OR v_texto ~ '[[:cntrl:]]'
           OR v_texto ~* '(confirmar|indefinid|n[aã]o informad|sem local|a definir)' THEN
            v_ignoradas := v_ignoradas + 1; CONTINUE;
        END IF;
        SELECT reconciled_location INTO v_antes FROM public.sgm_orders
         WHERE campaign_id = p_campaign_id AND os_id = v_os FOR UPDATE;
        IF NOT FOUND OR v_antes ->> 'situacao' = 'CATALOGO_CONFIRMADO' THEN v_ignoradas := v_ignoradas + 1; CONTINUE; END IF;
        v_loc := NULL;
        SELECT l INTO v_loc FROM jsonb_array_elements(v_c.territory_catalog -> 'localities') l
         WHERE l ->> 'id' = v_antes ->> 'localidade_id';
        IF v_loc IS NULL THEN v_ignoradas := v_ignoradas + 1; CONTINUE; END IF;   -- sem campus: fica para corrigir
        v_ed := NULL;
        SELECT b INTO v_ed FROM jsonb_array_elements(v_c.territory_catalog -> 'buildings') b
         WHERE b ->> 'locality_id' = v_loc ->> 'id'
           AND translate(lower(btrim(b ->> 'name')), c_de, c_para) = translate(lower(v_texto), c_de, c_para)
         LIMIT 1;
        SELECT s ->> 'team' INTO v_team FROM jsonb_array_elements(v_c.sites_catalog) s WHERE s ->> 'site' = v_loc ->> 'site' LIMIT 1;
        v_team := coalesce(nullif(v_team, ''), nullif(v_antes ->> 'team', ''), 'Sem equipe');
        v_novo := v_antes || jsonb_build_object(
            'situacao', CASE WHEN v_ed IS NOT NULL THEN 'CATALOGO_CONFIRMADO' ELSE 'UNIDADE_IDENTIFICADA' END,
            'localidade_id', v_loc ->> 'id',
            'edificio_id_catalogo', v_ed ->> 'id', 'id_edificio', v_ed ->> 'id',
            'area_id', v_ed ->> 'block_id', 'id_area', v_ed ->> 'block_id',
            'building', coalesce(v_ed ->> 'name', v_texto), 'edificio_ou_unidade', coalesce(v_ed ->> 'name', v_texto),
            'team', v_team, 'equipe_operacional', v_team, 'campus_operacional', v_loc ->> 'site',
            'edificio_oficial_identificado', v_ed IS NOT NULL, 'referencia_identificada', true,
            'criterio', 'SUGESTAO ACEITA NO SGM', 'corrigido_em', now(), 'corrigido_por', v_quem);
        UPDATE public.sgm_orders SET reconciled_location = v_novo WHERE campaign_id = p_campaign_id AND os_id = v_os;
        INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
        VALUES (p_campaign_id, 'TERRITORIO', v_os, 'aceitar_local_sugerido', v_antes, v_novo, v_actor);
        v_aceitas := v_aceitas + 1;
        IF v_ed IS NOT NULL THEN v_catalogo := v_catalogo + 1; END IF;
        v_saida := v_saida || jsonb_build_object('os_id', v_os, 'location', v_novo);
    END LOOP;
    RETURN jsonb_build_object('aceitas', v_aceitas, 'catalogo', v_catalogo, 'ignoradas', v_ignoradas, 'itens', v_saida);
END $$;
REVOKE ALL ON FUNCTION sgm_internal.aceitar_locais_sugeridos(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.aceitar_locais_sugeridos(uuid,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.sgm_aceitar_locais_sugeridos(p_campaign_id uuid, p_itens jsonb)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$ SELECT sgm_internal.aceitar_locais_sugeridos(p_campaign_id, p_itens) $$;
REVOKE ALL ON FUNCTION public.sgm_aceitar_locais_sugeridos(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_aceitar_locais_sugeridos(uuid,jsonb) TO authenticated;
