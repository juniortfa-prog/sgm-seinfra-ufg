-- SGM V55.34 — Cadastro de OS nova pelo SGM (gestor, supervisor, encarregado, secretaria de OS).
-- A base histórica (posições 0 .. expected_count-1) não muda: a OS nova entra em
-- sgm_orders DEPOIS dela, com número próprio (SGM-AAAA-NNNN), e já fica disponível
-- para programar. Quem cadastrou e quando ficam em sgm_order_registrations e na auditoria.
BEGIN;

CREATE TABLE public.sgm_order_registrations (
    campaign_id uuid NOT NULL,
    os_id text NOT NULL,
    seq integer NOT NULL CHECK (seq > 0),
    registered_by uuid NOT NULL REFERENCES auth.users(id),
    registered_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (campaign_id, os_id),
    UNIQUE (campaign_id, seq),
    FOREIGN KEY (campaign_id, os_id) REFERENCES public.sgm_orders(campaign_id, os_id)
);
ALTER TABLE public.sgm_order_registrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sgm_order_registrations FROM PUBLIC, anon, authenticated;

CREATE FUNCTION sgm_internal.register_order(p_campaign_id uuid, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_actor uuid := sgm_internal.actor_or_fail();
    v_role text; v_c public.sgm_campaigns%ROWTYPE;
    v_building jsonb; v_block jsonb; v_locality jsonb;
    v_office text := btrim(coalesce(p ->> 'office', ''));
    v_desc text := btrim(coalesce(p ->> 'description', ''));
    v_unit text := btrim(coalesce(p ->> 'requester', ''));
    v_local text := btrim(coalesce(p ->> 'local', ''));
    v_emerg text := nullif(btrim(coalesce(p ->> 'emergency', '')), '');
    v_opened date; v_team text; v_site text; v_name text; v_hier text;
    v_seq int; v_pos int; v_os text; v_who text; v_original jsonb;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') THEN
        RAISE EXCEPTION 'SGM: seu perfil não cadastra OS' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_c FROM public.sgm_campaigns WHERE id = p_campaign_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '22023'; END IF;

    IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'SGM: dados da OS inválidos' USING ERRCODE = '22023'; END IF;
    IF v_office NOT IN ('Elétrica','Hidráulica','Refrigeração','Serralheria','Marcenaria','Alvenaria','Pintura/Gesso','Vidraçaria') THEN
        RAISE EXCEPTION 'SGM: escolha a oficina' USING ERRCODE = '22023';
    END IF;
    IF length(v_desc) < 10 OR length(v_desc) > 2000 THEN
        RAISE EXCEPTION 'SGM: descreva o serviço (de 10 a 2000 caracteres)' USING ERRCODE = '22023';
    END IF;
    IF length(v_unit) < 2 OR length(v_unit) > 200 THEN
        RAISE EXCEPTION 'SGM: informe o solicitante ou a unidade' USING ERRCODE = '22023';
    END IF;
    IF length(v_local) > 200 THEN RAISE EXCEPTION 'SGM: local exato com mais de 200 caracteres' USING ERRCODE = '22023'; END IF;
    IF v_emerg IS NOT NULL AND v_emerg NOT IN ('Energia elétrica / risco elétrico','Iluminação de circulação',
        'Sanitário sem condições de uso','Bebedouro sem funcionamento','Vazamento / alagamento',
        'Esgoto obstruído / retorno','Forro com risco de queda','Risco à segurança — vistoria imediata') THEN
        RAISE EXCEPTION 'SGM: motivo de emergência inválido' USING ERRCODE = '22023';
    END IF;
    BEGIN v_opened := (p ->> 'opened_on')::date;
    EXCEPTION WHEN others THEN RAISE EXCEPTION 'SGM: data de abertura inválida' USING ERRCODE = '22023'; END;
    IF v_opened IS NULL OR v_opened > sgm_internal.today_br() OR v_opened < sgm_internal.today_br() - 365 THEN
        RAISE EXCEPTION 'SGM: a data de abertura deve estar entre hoje e um ano atrás' USING ERRCODE = '22023';
    END IF;

    -- Edificação do catálogo territorial: define localidade, bloco e equipe.
    SELECT b INTO v_building FROM jsonb_array_elements(v_c.territory_catalog -> 'buildings') b
     WHERE b ->> 'id' = p ->> 'building_id';
    IF v_building IS NULL THEN RAISE EXCEPTION 'SGM: escolha a edificação da lista' USING ERRCODE = '22023'; END IF;
    SELECT l INTO v_locality FROM jsonb_array_elements(v_c.territory_catalog -> 'localities') l
     WHERE l ->> 'id' = v_building ->> 'locality_id';
    SELECT k INTO v_block FROM jsonb_array_elements(v_c.territory_catalog -> 'blocks') k
     WHERE k ->> 'id' = v_building ->> 'block_id';
    v_name := v_building ->> 'name';
    v_site := coalesce(v_locality ->> 'site', 'Local a confirmar');
    v_team := coalesce(nullif(v_block ->> 'team', ''), nullif(v_locality ->> 'team', ''), 'Sem equipe');

    -- Encarregado só cadastra para a própria equipe e oficina.
    IF v_role = 'encarregado' AND NOT sgm_internal.in_scope(p_campaign_id, v_actor, v_role, v_team, v_office) THEN
        RAISE EXCEPTION 'SGM: % · % está fora do seu escopo de equipe e oficina', v_team, v_office USING ERRCODE = '42501';
    END IF;

    -- Hierarquia de atendimento: edificação estratégica > emergência > demais.
    v_hier := CASE
        WHEN lower(v_name) ~ '(centros? de aulas?|casas? d[oe]s? estudantes?|moradia estudantil|resid[eê]ncia estudantil|(^|[^a-z])ceu([^a-z]|$))' THEN 'H1'
        WHEN v_emerg IS NOT NULL THEN 'H2' ELSE 'H3' END;

    PERFORM pg_advisory_xact_lock(hashtext('sgm_register_order:' || p_campaign_id::text));
    SELECT coalesce(max(seq), 0) + 1 INTO v_seq FROM public.sgm_order_registrations WHERE campaign_id = p_campaign_id;
    SELECT greatest(coalesce(max(source_position), -1) + 1, v_c.expected_count) INTO v_pos
      FROM public.sgm_orders WHERE campaign_id = p_campaign_id;
    v_os := 'SGM-' || to_char(sgm_internal.today_br(), 'YYYY') || '-' || lpad(v_seq::text, 4, '0');
    v_who := sgm_internal.person_label(v_actor);

    v_original := jsonb_build_object(
        'id', v_os, 'div', CASE WHEN v_office = 'Refrigeração' THEN 'Equipamentos' ELSE 'Predial' END,
        'office', v_office, 'service', 'Outros', 'req', v_os, 'reqs', jsonb_build_array(v_os), 'count', 1,
        'first', v_opened, 'date', v_opened, 'unit', v_unit, 'local', coalesce(nullif(v_local, ''), v_name),
        'desc', v_desc, 'obs', 'OS cadastrada no SGM por ' || v_who || ' em ' || to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'),
        'site', v_site, 'team', v_team, 'locconf', 'Edifício escolhido no cadastro da OS', 'status', 'CADASTRADA NO SGM',
        'category', 'A classificar', 'g', NULL, 'u', NULL, 't', NULL, 'gut', NULL,
        'reason', 'OS cadastrada no SGM' || CASE WHEN v_emerg IS NOT NULL THEN ' · emergência: ' || v_emerg ELSE '' END,
        'review', false) || jsonb_build_object('h', 4, 'href', 'Estimativa padrão — OS cadastrada no SGM', 'hist', '[]'::jsonb,
        'duplicate', false, 'building', v_name, 'buildingConfirmed', true, 'material', false,
        'priority', CASE WHEN v_emerg IS NOT NULL THEN 'Alta' ELSE 'Sem nota' END,
        'archive', '[]'::jsonb, 'reviewFlags', '[]'::jsonb, 'priorityOrig', 'Sem nota', 'gutOrig', NULL,
        'dupWith', '[]'::jsonb, 'prof', '[]'::jsonb, 'sourceSite', v_site, 'sourceBuilding', v_name,
        'sourceTeam', v_team, 'sourceBuildingConfirmed', true, 'territoryStatus', 'CATALOGO_CONFIRMADO',
        'territoryMethod', 'CADASTRO NO SGM', 'territoryBuildingId', v_building ->> 'id',
        'territoryAreaId', v_building ->> 'block_id', 'territoryCampus', v_site,
        'territoryConfirmed', true, 'territoryReview', false,
        'sgmNova', true, 'registeredBy', v_who);

    INSERT INTO public.sgm_orders(campaign_id, os_id, source_position, opened_on, original_os,
        prepared_classification, reconciled_location, in_v549_24m_balance)
    VALUES (p_campaign_id, v_os, v_pos, v_opened, v_original,
        jsonb_build_object('g', NULL, 'u', NULL, 't', NULL, 'gut', NULL,
            'priority', v_original ->> 'priority', 'hierarchy', v_hier, 'deferredPreventive', false,
            'emergencyLabel', coalesce(v_emerg, ''), 'team', v_team),
        jsonb_build_object('situacao', 'CATALOGO_CONFIRMADO', 'edificio_id_catalogo', v_building ->> 'id',
            'area_id', v_building -> 'block_id', 'localidade_id', v_building ->> 'locality_id',
            'team', v_team, 'building', v_name),
        false);
    INSERT INTO public.sgm_order_registrations(campaign_id, os_id, seq, registered_by)
    VALUES (p_campaign_id, v_os, v_seq, v_actor);
    INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (p_campaign_id, 'OS', v_os, 'cadastrar_os', NULL,
        jsonb_build_object('office', v_office, 'building_id', v_building ->> 'id', 'team', v_team,
            'opened_on', v_opened, 'emergency', v_emerg, 'hierarchy', v_hier), v_actor);

    RETURN jsonb_build_object('os_id', v_os, 'req', v_os, 'team', v_team, 'office', v_office,
        'site', v_site, 'building', v_name, 'hierarchy', v_hier);
END $$;

-- Últimas OS cadastradas no SGM (para conferência de quem cadastrou).
CREATE FUNCTION sgm_internal.list_registered_orders(p_campaign_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_role text;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') THEN
        RAISE EXCEPTION 'SGM: seu perfil não cadastra OS' USING ERRCODE = '42501';
    END IF;
    RETURN (SELECT coalesce(jsonb_agg(x ORDER BY (x ->> 'seq')::int DESC), '[]'::jsonb) FROM (
        SELECT jsonb_build_object('seq', g.seq, 'os_id', g.os_id, 'registered_at', g.registered_at,
            'registered_by', sgm_internal.person_label(g.registered_by),
            'office', o.original_os ->> 'office', 'team', o.original_os ->> 'team',
            'building', o.original_os ->> 'building', 'local', o.original_os ->> 'local',
            'desc', left(o.original_os ->> 'desc', 300), 'opened_on', o.opened_on,
            'emergency', nullif(o.prepared_classification ->> 'emergencyLabel', '')) AS x
          FROM public.sgm_order_registrations g
          JOIN public.sgm_orders o ON o.campaign_id = g.campaign_id AND o.os_id = g.os_id
         WHERE g.campaign_id = p_campaign_id
         ORDER BY g.seq DESC LIMIT 30) t);
END $$;

CREATE FUNCTION public.sgm_cadastrar_os(p_campaign_id uuid, p_os jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.register_order(p_campaign_id, p_os); $$;
CREATE FUNCTION public.sgm_listar_os_cadastradas(p_campaign_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.list_registered_orders(p_campaign_id); $$;

DO $grants$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['sgm_internal.register_order(uuid,jsonb)','sgm_internal.list_registered_orders(uuid)',
        'public.sgm_cadastrar_os(uuid,jsonb)','public.sgm_listar_os_cadastradas(uuid)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
    END LOOP;
END $grants$;

COMMIT;
