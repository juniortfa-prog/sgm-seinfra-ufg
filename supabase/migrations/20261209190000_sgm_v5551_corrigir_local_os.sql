-- SGM V55.51 — "Corrigir local / edifício" grava no banco (antes o botão só funcionava no navegador e
-- ficava bloqueado na versão com banco). Gestor e supervisor escolhem o campus (localidade do catálogo)
-- e, se souberem, o edifício do catálogo. O texto original da OS (original_os) não muda: só a
-- localização conciliada (reconciled_location), com o valor anterior guardado na auditoria.
BEGIN;

CREATE FUNCTION sgm_internal.corrigir_local_os(p_campaign_id uuid, p_os_id text, p_localidade text, p_edificio text, p_texto text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_role text; v_c public.sgm_campaigns%ROWTYPE;
    v_loc jsonb; v_ed jsonb; v_antes jsonb; v_novo jsonb; v_team text;
    v_texto text := nullif(btrim(coalesce(p_texto, '')), ''); v_edif text := nullif(btrim(coalesce(p_edificio, '')), '');
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor') THEN
        RAISE EXCEPTION 'SGM: somente gestor ou supervisor corrigem o local da OS' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_c FROM public.sgm_campaigns WHERE id = p_campaign_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '23503'; END IF;
    SELECT reconciled_location INTO v_antes FROM public.sgm_orders WHERE campaign_id = p_campaign_id AND os_id = p_os_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: OS nao encontrada' USING ERRCODE = '23503'; END IF;
    SELECT l INTO v_loc FROM jsonb_array_elements(v_c.territory_catalog -> 'localities') l WHERE l ->> 'id' = p_localidade;
    IF v_loc IS NULL THEN RAISE EXCEPTION 'SGM: escolha um campus da lista' USING ERRCODE = '22023'; END IF;
    IF v_edif IS NOT NULL THEN
        SELECT b INTO v_ed FROM jsonb_array_elements(v_c.territory_catalog -> 'buildings') b
         WHERE b ->> 'id' = v_edif AND b ->> 'locality_id' = p_localidade;
        IF v_ed IS NULL THEN RAISE EXCEPTION 'SGM: o edificio escolhido nao pertence a este campus' USING ERRCODE = '22023'; END IF;
    END IF;
    IF v_texto IS NOT NULL AND length(v_texto) > 220 THEN RAISE EXCEPTION 'SGM: nome do local muito longo' USING ERRCODE = '22023'; END IF;
    SELECT s ->> 'team' INTO v_team FROM jsonb_array_elements(v_c.sites_catalog) s WHERE s ->> 'site' = v_loc ->> 'site' LIMIT 1;
    v_team := coalesce(nullif(v_team, ''), 'Sem equipe');
    v_novo := coalesce(v_antes, '{}'::jsonb) || jsonb_build_object(
        'situacao', CASE WHEN v_ed IS NOT NULL THEN 'CATALOGO_CONFIRMADO' ELSE 'UNIDADE_IDENTIFICADA' END,
        'localidade_id', p_localidade,
        'edificio_id_catalogo', v_ed ->> 'id', 'id_edificio', v_ed ->> 'id',
        'area_id', v_ed ->> 'block_id', 'id_area', v_ed ->> 'block_id',
        'building', coalesce(v_ed ->> 'name', v_texto, v_antes ->> 'building'),
        'edificio_ou_unidade', coalesce(v_ed ->> 'name', v_texto, v_antes ->> 'edificio_ou_unidade'),
        'team', v_team, 'equipe_operacional', v_team, 'campus_operacional', v_loc ->> 'site',
        'edificio_oficial_identificado', v_ed IS NOT NULL, 'referencia_identificada', true,
        'criterio', 'CORRIGIDO NO SGM', 'corrigido_em', now(), 'corrigido_por', sgm_internal.person_label(v_actor));
    UPDATE public.sgm_orders SET reconciled_location = v_novo WHERE campaign_id = p_campaign_id AND os_id = p_os_id;
    INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (p_campaign_id, 'TERRITORIO', p_os_id, 'corrigir_local_os', v_antes, v_novo, v_actor);
    RETURN jsonb_build_object('os_id', p_os_id, 'site', v_loc ->> 'site', 'building', v_novo ->> 'building', 'team', v_team,
        'confirmado', v_ed IS NOT NULL, 'location', v_novo);
END $$;

CREATE FUNCTION public.sgm_corrigir_local_os(p_campaign_id uuid, p_os_id text, p_localidade text, p_edificio text, p_texto text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT sgm_internal.corrigir_local_os(p_campaign_id, p_os_id, p_localidade, p_edificio, p_texto); $$;

DO $grants$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['sgm_internal.corrigir_local_os(uuid,text,text,text,text)','public.sgm_corrigir_local_os(uuid,text,text,text,text)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
    END LOOP;
END $grants$;

COMMIT;
