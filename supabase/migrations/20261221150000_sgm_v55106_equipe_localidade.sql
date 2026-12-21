-- SGM V55.106 — Equipe pela localidade do catálogo territorial + Fazenda Tomé Pinto na Equipe 1.
-- 1) "Corrigir local" e "Aceitar locais sugeridos" passam a tirar a equipe do bloco/localidade do
--    catálogo territorial (como a Nova OS), em vez do catálogo de sites antigo.
-- 2) Fazenda Tomé Pinto (corresponde à Fazenda Jaraguá) passa a ser atendida pela Equipe 1.
-- 3) OS abertas dessa localidade sem equipe recebem a Equipe 1, com auditoria (valor anterior guardado).

CREATE OR REPLACE FUNCTION sgm_internal.corrigir_local_os(p_campaign_id uuid, p_os_id text, p_localidade text, p_edificio text, p_texto text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    -- V55.106: a equipe vem do bloco do prédio ou da localidade do catálogo territorial (mesma regra da Nova OS);
    -- o catálogo de sites antigo fica só como reserva.
    v_team := coalesce(nullif((SELECT k ->> 'team' FROM jsonb_array_elements(v_c.territory_catalog -> 'blocks') k WHERE k ->> 'id' = v_ed ->> 'block_id' LIMIT 1), ''), nullif(v_loc ->> 'team', ''), nullif(v_team, ''), 'Sem equipe');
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
        'confirmado', v_ed IS NOT NULL);
END $function$;

CREATE OR REPLACE FUNCTION sgm_internal.aceitar_locais_sugeridos(p_campaign_id uuid, p_itens jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        v_team := coalesce(nullif((SELECT k ->> 'team' FROM jsonb_array_elements(v_c.territory_catalog -> 'blocks') k WHERE k ->> 'id' = v_ed ->> 'block_id' LIMIT 1), ''), nullif(v_loc ->> 'team', ''), nullif(v_team, ''), nullif(v_antes ->> 'team', ''), 'Sem equipe');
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
END $function$;

DO $fazenda$
DECLARE
    v_actor uuid; v_c record; v_locs text[]; v_n integer; v_os record; v_novo jsonb; v_total integer := 0;
    c_de constant text := 'áàâãäéèêëíìîïóòôõöúùûüç'; c_para constant text := 'aaaaaeeeeiiiiooooouuuuc';
BEGIN
    -- Feito pelo SQL editor: a auditoria fica no nome do gestor responsável.
    SELECT u.id INTO v_actor FROM auth.users u JOIN public.sgm_profiles p ON p.user_id = u.id
     WHERE lower(u.email) = 'junior_martins@ufg.br' AND p.role = 'gestor' AND p.active;
    IF v_actor IS NULL THEN RAISE EXCEPTION 'SGM V55.106: gestor junior_martins@ufg.br não encontrado'; END IF;
    FOR v_c IN SELECT id, territory_catalog, sites_catalog FROM public.sgm_campaigns
               WHERE code = 'v549-base-integral-2026-11-09' AND territory_catalog IS NOT NULL FOR UPDATE LOOP
        SELECT array_agg(l ->> 'id') INTO v_locs FROM jsonb_array_elements(v_c.territory_catalog -> 'localities') l
         WHERE translate(lower(l ->> 'site'), c_de, c_para) LIKE '%tome pinto%';
        IF v_locs IS NULL THEN
            RAISE EXCEPTION 'SGM V55.106: localidade "Fazenda Tomé Pinto" não encontrada no catálogo territorial';
        END IF;
        UPDATE public.sgm_campaigns SET
            territory_catalog = jsonb_set(territory_catalog, '{localities}', (
                SELECT jsonb_agg(CASE WHEN l ->> 'id' = ANY(v_locs) THEN l || '{"team":"Equipe 1"}'::jsonb ELSE l END ORDER BY ord)
                  FROM jsonb_array_elements(territory_catalog -> 'localities') WITH ORDINALITY x(l, ord))),
            sites_catalog = (
                SELECT coalesce(jsonb_agg(CASE WHEN translate(lower(s ->> 'site'), c_de, c_para) LIKE '%tome pinto%'
                                               THEN s || '{"team":"Equipe 1"}'::jsonb ELSE s END ORDER BY ord), '[]'::jsonb)
                  FROM jsonb_array_elements(sites_catalog) WITH ORDINALITY x(s, ord))
         WHERE id = v_c.id;
        INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
        VALUES (v_c.id, 'TERRITORIO', 'Fazenda Tomé Pinto', 'equipe_localidade',
                jsonb_build_object('localidades', to_jsonb(v_locs), 'team', null),
                jsonb_build_object('localidades', to_jsonb(v_locs), 'team', 'Equipe 1', 'motivo', 'Corresponde à Fazenda Jaraguá (V55.106)'), v_actor);

        v_n := 0;
        FOR v_os IN SELECT o.os_id, o.reconciled_location FROM public.sgm_orders o
                     WHERE o.campaign_id = v_c.id AND o.reconciled_location ->> 'localidade_id' = ANY(v_locs)
                       AND coalesce(nullif(o.reconciled_location ->> 'team', ''), 'Sem equipe') IN ('Sem equipe', 'Equipe a definir')
                       AND NOT EXISTS (SELECT 1 FROM public.sgm_order_progress p WHERE p.campaign_id = o.campaign_id AND p.os_id = o.os_id AND p.state = 'concluida')
                     FOR UPDATE LOOP
            v_novo := v_os.reconciled_location || jsonb_build_object('team', 'Equipe 1', 'equipe_operacional', 'Equipe 1');
            UPDATE public.sgm_orders SET reconciled_location = v_novo WHERE campaign_id = v_c.id AND os_id = v_os.os_id;
            INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
            VALUES (v_c.id, 'TERRITORIO', v_os.os_id, 'atribuir_equipe_localidade', v_os.reconciled_location, v_novo, v_actor);
            v_n := v_n + 1;
        END LOOP;
        v_total := v_total + v_n;
        RAISE NOTICE 'SGM V55.106: % localidade(s) Fazenda Tomé Pinto na Equipe 1; % OS abertas receberam a equipe.', cardinality(v_locs), v_n;
    END LOOP;
END $fazenda$;
