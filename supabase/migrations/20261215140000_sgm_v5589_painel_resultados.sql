-- SGM V55.89 — Painel de Resultados (celular, só consulta).
-- 1) Perfil novo 'acompanhamento': pede acesso com e-mail @ufg.br; o gestor aprova; não recebe equipe/oficina.
-- 2) RPC sgm_painel_resultados(código da campanha): só números agregados da base operacional
--    (OS do balanço de 24 meses), sem descrição nem dados pessoais. Somente leitura.
-- 3) Acompanhamento não encerra OS (encerrar_os_ficha recusa o perfil).
BEGIN;

-- 1) Perfil novo
ALTER TABLE public.sgm_profiles DROP CONSTRAINT sgm_profiles_role_check;
ALTER TABLE public.sgm_profiles ADD CONSTRAINT sgm_profiles_role_check
    CHECK (role = ANY (ARRAY['gestor','supervisor','encarregado','secretaria_os','colaborador','tecnico','acompanhamento']));
ALTER TABLE public.sgm_access_requests DROP CONSTRAINT sgm_access_requests_requested_role_check;
ALTER TABLE public.sgm_access_requests ADD CONSTRAINT sgm_access_requests_requested_role_check
    CHECK (requested_role = ANY (ARRAY['supervisor','encarregado','secretaria_os','colaborador','tecnico','acompanhamento']));
ALTER TABLE public.sgm_access_requests DROP CONSTRAINT sgm_access_requests_decided_role_check;
ALTER TABLE public.sgm_access_requests ADD CONSTRAINT sgm_access_requests_decided_role_check
    CHECK (decided_role IS NULL OR decided_role = ANY (ARRAY['gestor','supervisor','encarregado','secretaria_os','colaborador','tecnico','acompanhamento']));

-- Pedido e aprovação de acesso aceitam o perfil 'acompanhamento' (cópia da V55.49 com o perfil novo).
CREATE OR REPLACE FUNCTION sgm_internal.request_access(p_full_name text, p_role text, p_team text, p_offices text[], p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v uuid := sgm_internal.actor_or_fail();
    v_email text;
    v_old public.sgm_access_requests%ROWTYPE;
    v_offices text[] := coalesce(p_offices, '{}');
    v_name text := btrim(coalesce(p_full_name, ''));
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
    SELECT lower(email) INTO v_email FROM auth.users WHERE id = v;
    -- Colaborador, Técnico de manutenção e Supervisor (V55.49) podem usar e-mail pessoal; os demais, só @ufg.br.
    IF v_email IS NULL OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
       OR (p_role NOT IN ('colaborador','tecnico','supervisor') AND v_email !~ '^[^@\s]+@ufg\.br$') THEN
        RAISE EXCEPTION 'SGM: o acesso ao SGM e restrito a e-mails @ufg.br (exceto Colaborador, Tecnico e Supervisor)' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.sgm_profiles WHERE user_id = v AND active) THEN
        RAISE EXCEPTION 'SGM: esta conta ja possui acesso ativo' USING ERRCODE = '23505';
    END IF;
    IF length(v_name) NOT BETWEEN 3 AND 120 OR p_role NOT IN ('supervisor','encarregado','secretaria_os','colaborador','tecnico','acompanhamento')
       OR (p_team IS NOT NULL AND p_team NOT IN ('Equipe 1','Equipe 2'))
       OR cardinality(v_offices) > 12
       OR EXISTS (SELECT 1 FROM unnest(v_offices) o WHERE NOT sgm_internal.valid_office(o))
       OR (v_note IS NOT NULL AND length(v_note) > 500) THEN
        RAISE EXCEPTION 'SGM: confira nome, perfil, equipe e oficinas da solicitacao' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_old FROM public.sgm_access_requests WHERE user_id = v FOR UPDATE;
    IF FOUND AND v_old.status = 'pendente' AND v_old.updated_at > now() - interval '1 minute' THEN
        RAISE EXCEPTION 'SGM: solicitacao ja enviada; aguarde a aprovacao' USING ERRCODE = '23505';
    END IF;
    INSERT INTO public.sgm_access_requests AS r
        (user_id, email, full_name, requested_role, requested_team, requested_offices, note)
    VALUES (v, v_email, v_name, p_role, p_team, v_offices, v_note)
    ON CONFLICT (user_id) DO UPDATE SET email = excluded.email, full_name = excluded.full_name,
        requested_role = excluded.requested_role, requested_team = excluded.requested_team,
        requested_offices = excluded.requested_offices, note = excluded.note, status = 'pendente',
        decided_by = NULL, decided_at = NULL, decided_role = NULL, decision_note = NULL, updated_at = now();
    INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
    VALUES (v, v, 'solicitar', CASE WHEN v_old.id IS NOT NULL THEN to_jsonb(v_old) - 'user_id' END,
        jsonb_build_object('full_name', v_name, 'role', p_role, 'team', p_team, 'offices', v_offices));
    RETURN jsonb_build_object('status', 'pendente', 'email', v_email);
END $function$;

CREATE OR REPLACE FUNCTION sgm_internal.decide_access(p_campaign_id uuid, p_request_id uuid, p_decision text, p_role text, p_scopes jsonb, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v uuid := sgm_internal.gestor_or_fail();
    v_req public.sgm_access_requests%ROWTYPE;
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
    v_sc jsonb;
    v_n integer;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.sgm_campaigns WHERE id = p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '23503';
    END IF;
    SELECT * INTO v_req FROM public.sgm_access_requests WHERE id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: solicitacao nao encontrada' USING ERRCODE = '23503'; END IF;
    IF v_req.status <> 'pendente' THEN
        RAISE EXCEPTION 'SGM: esta solicitacao ja foi decidida' USING ERRCODE = '40001';
    END IF;
    IF v_note IS NOT NULL AND length(v_note) > 500 THEN
        RAISE EXCEPTION 'SGM: observacao muito longa' USING ERRCODE = '22023';
    END IF;

    IF p_decision = 'recusar' THEN
        IF v_note IS NULL OR length(v_note) < 5 THEN
            RAISE EXCEPTION 'SGM: informe o motivo da recusa' USING ERRCODE = '22023';
        END IF;
        UPDATE public.sgm_access_requests SET status = 'recusado', decided_by = v, decided_at = now(),
            decision_note = v_note, updated_at = now() WHERE id = p_request_id;
        INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
        VALUES (v_req.user_id, v, 'recusar', jsonb_build_object('status', 'pendente'),
            jsonb_build_object('status', 'recusado', 'note', v_note));
        RETURN jsonb_build_object('status', 'recusado', 'user_id', v_req.user_id);
    END IF;

    IF p_decision IS DISTINCT FROM 'aprovar' OR p_role NOT IN ('gestor','supervisor','encarregado','secretaria_os','colaborador','tecnico','acompanhamento')
       OR jsonb_typeof(coalesce(p_scopes, '[]'::jsonb)) <> 'array' THEN
        RAISE EXCEPTION 'SGM: decisao invalida' USING ERRCODE = '22023';
    END IF;
    IF v_req.email !~ '^[^@\s]+@ufg\.br$' AND p_role NOT IN ('colaborador','tecnico','supervisor') THEN
        RAISE EXCEPTION 'SGM: e-mail fora da UFG so pode receber o perfil Colaborador, Tecnico de manutencao ou Supervisor' USING ERRCODE = '42501';
    END IF;
    SELECT count(*) INTO v_n FROM jsonb_array_elements(coalesce(p_scopes, '[]'::jsonb));
    -- Técnico de manutenção (V55.46): o escopo dele é a área, vinculada em Áreas de manutenção.
    IF p_role = 'tecnico' AND v_n > 0 THEN
        RAISE EXCEPTION 'SGM: o tecnico de manutencao nao recebe equipe nem oficina; vincule a area em Areas de manutencao' USING ERRCODE = '22023';
    END IF;
    -- V55.89: Acompanhamento só consulta o painel; não recebe equipe nem oficina.
    IF p_role = 'acompanhamento' AND v_n > 0 THEN
        RAISE EXCEPTION 'SGM: o perfil Acompanhamento nao recebe equipe nem oficina' USING ERRCODE = '22023';
    END IF;
    IF p_role NOT IN ('gestor','tecnico','acompanhamento') AND v_n = 0 THEN
        RAISE EXCEPTION 'SGM: informe ao menos uma equipe e oficina para este perfil' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_scopes, '[]'::jsonb)) s
                WHERE (s ->> 'team') NOT IN ('Equipe 1','Equipe 2') OR NOT sgm_internal.valid_office(s ->> 'office')) THEN
        RAISE EXCEPTION 'SGM: equipe ou oficina invalida' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.sgm_profiles(user_id, role, active) VALUES (v_req.user_id, p_role, true)
    ON CONFLICT (user_id) DO UPDATE SET role = excluded.role, active = true;
    -- Escopos: os escolhidos ficam ativos; os demais desta campanha ficam inativos.
    UPDATE public.sgm_operational_scopes SET active = false
     WHERE campaign_id = p_campaign_id AND user_id = v_req.user_id;
    FOR v_sc IN SELECT value FROM jsonb_array_elements(coalesce(p_scopes, '[]'::jsonb)) LOOP
        INSERT INTO public.sgm_operational_scopes(campaign_id, user_id, team, office, valid_from, assigned_by)
        VALUES (p_campaign_id, v_req.user_id, v_sc ->> 'team', v_sc ->> 'office', current_date, v)
        ON CONFLICT (campaign_id, user_id, team, office) DO UPDATE
           SET active = true, valid_to = NULL, assigned_by = v, assigned_at = now(),
               valid_from = least(public.sgm_operational_scopes.valid_from, current_date);
    END LOOP;
    UPDATE public.sgm_access_requests SET status = 'aprovado', decided_by = v, decided_at = now(),
        decided_role = p_role, decision_note = v_note, updated_at = now() WHERE id = p_request_id;
    INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
    VALUES (v_req.user_id, v, 'aprovar',
        jsonb_build_object('requested_role', v_req.requested_role, 'requested_team', v_req.requested_team,
                           'requested_offices', to_jsonb(v_req.requested_offices)),
        jsonb_build_object('role', p_role, 'scopes', coalesce(p_scopes, '[]'::jsonb), 'note', v_note));
    RETURN jsonb_build_object('status', 'aprovado', 'user_id', v_req.user_id, 'role', p_role, 'scopes', v_n);
END $function$;


-- Registro de quem abriu o painel (para a futura rastreabilidade).
ALTER TABLE public.sgm_access_events DROP CONSTRAINT IF EXISTS sgm_access_events_action_check;
ALTER TABLE public.sgm_access_events ADD CONSTRAINT sgm_access_events_action_check CHECK
    (action IN ('solicitar','aprovar','recusar','desativar','reativar',
                'redefinir_senha','trocar_senha','ver_como','alterar_perfil_escopos','painel_resultados'));

-- 2) Painel: só agregados.
CREATE OR REPLACE FUNCTION sgm_internal.painel_resultados(p_campaign_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_role text; v_c uuid; v jsonb;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('acompanhamento','gestor','supervisor') THEN
        RAISE EXCEPTION 'SGM: painel restrito a Acompanhamento, Gestor e Supervisor' USING ERRCODE = '42501';
    END IF;
    SELECT id INTO v_c FROM public.sgm_campaigns WHERE code = p_campaign_code;
    IF v_c IS NULL THEN RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '23503'; END IF;
    WITH base AS (
        SELECT o.os_id,
            coalesce(nullif(o.reconciled_location->>'team',''), nullif(o.prepared_classification->>'equipe_de_referencia',''), nullif(o.original_os->>'team',''), 'Sem equipe') AS equipe,
            coalesce(nullif(o.prepared_classification->>'tipo_de_oficina',''), nullif(o.original_os->>'office',''), 'Sem oficina') AS oficina,
            coalesce(nullif(o.reconciled_location->>'campus_operacional',''), nullif(o.original_os->>'site',''), 'Sem campus') AS campus,
            coalesce(nullif(o.reconciled_location->>'building',''), nullif(o.original_os->>'building',''), 'Sem edifício') AS edificio,
            CASE WHEN e.tipo = 'sem_execucao' THEN 'cancelada'
                 WHEN e.os_id IS NOT NULL OR p.state = 'concluida' THEN 'concluida'
                 ELSE 'pendente' END AS situacao,
            CASE WHEN e.os_id IS NOT NULL THEN e.dia
                 WHEN p.state = 'concluida' THEN (p.closed_at AT TIME ZONE 'America/Sao_Paulo')::date END AS dia
          FROM public.sgm_orders o
          LEFT JOIN public.sgm_os_encerramentos e ON e.campaign_id = o.campaign_id AND e.os_id = o.os_id
          LEFT JOIN public.sgm_order_progress p ON p.campaign_id = o.campaign_id AND p.os_id = o.os_id
         WHERE o.campaign_id = v_c AND o.in_v549_24m_balance
    ), semanas AS (
        SELECT (date_trunc('week', (now() AT TIME ZONE 'America/Sao_Paulo')::date - 7 * g))::date AS inicio
          FROM generate_series(0, 11) g
    )
    SELECT jsonb_build_object(
        'gerado_em', now(),
        'total', (SELECT count(*) FROM base),
        'concluidas', (SELECT count(*) FROM base WHERE situacao = 'concluida'),
        'canceladas', (SELECT count(*) FROM base WHERE situacao = 'cancelada'),
        'pendentes', (SELECT count(*) FROM base WHERE situacao = 'pendente'),
        'por_equipe', (SELECT coalesce(jsonb_agg(x ORDER BY x->>'nome'), '[]') FROM (
            SELECT jsonb_build_object('nome', equipe, 'total', count(*), 'concluidas', count(*) FILTER (WHERE situacao <> 'pendente'),
                   'pendentes', count(*) FILTER (WHERE situacao = 'pendente')) x FROM base GROUP BY equipe) t),
        'por_oficina', (SELECT coalesce(jsonb_agg(x ORDER BY (x->>'total')::int DESC), '[]') FROM (
            SELECT jsonb_build_object('nome', oficina, 'total', count(*), 'concluidas', count(*) FILTER (WHERE situacao <> 'pendente'),
                   'pendentes', count(*) FILTER (WHERE situacao = 'pendente')) x FROM base GROUP BY oficina) t),
        'por_campus', (SELECT coalesce(jsonb_agg(x ORDER BY (x->>'total')::int DESC), '[]') FROM (
            SELECT jsonb_build_object('nome', campus, 'total', count(*), 'concluidas', count(*) FILTER (WHERE situacao <> 'pendente'),
                   'pendentes', count(*) FILTER (WHERE situacao = 'pendente')) x FROM base GROUP BY campus) t),
        'edificios_pendentes', (SELECT coalesce(jsonb_agg(x ORDER BY (x->>'pendentes')::int DESC, x->>'nome'), '[]') FROM (
            SELECT jsonb_build_object('nome', edificio, 'campus', min(campus), 'pendentes', count(*) FILTER (WHERE situacao = 'pendente'),
                   'concluidas', count(*) FILTER (WHERE situacao <> 'pendente')) x
              FROM base GROUP BY edificio ORDER BY count(*) FILTER (WHERE situacao = 'pendente') DESC, edificio LIMIT 10) t),
        'edificios_concluidas', (SELECT coalesce(jsonb_agg(x ORDER BY (x->>'concluidas')::int DESC, x->>'nome'), '[]') FROM (
            SELECT jsonb_build_object('nome', edificio, 'campus', min(campus), 'concluidas', count(*) FILTER (WHERE situacao <> 'pendente')) x
              FROM base GROUP BY edificio HAVING count(*) FILTER (WHERE situacao <> 'pendente') > 0
             ORDER BY count(*) FILTER (WHERE situacao <> 'pendente') DESC, edificio LIMIT 10) t),
        'semanas', (SELECT coalesce(jsonb_agg(jsonb_build_object('inicio', s.inicio,
                        'concluidas', (SELECT count(*) FROM base b WHERE b.situacao <> 'pendente' AND b.dia >= s.inicio AND b.dia < s.inicio + 7))
                        ORDER BY s.inicio), '[]') FROM semanas s)
    ) INTO v;
    INSERT INTO public.sgm_access_events(target_user_id, actor_user_id, action, before_state, after_state)
    VALUES (v_actor, v_actor, 'painel_resultados', NULL, jsonb_build_object('campanha', p_campaign_code));
    RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.sgm_painel_resultados(p_campaign_code text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.painel_resultados(p_campaign_code); $$;

REVOKE ALL ON FUNCTION sgm_internal.painel_resultados(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sgm_painel_resultados(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.painel_resultados(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_painel_resultados(text) TO authenticated;

-- 3) Acompanhamento não encerra OS.
CREATE OR REPLACE FUNCTION sgm_internal.encerrar_os_ficha(p_campaign_id uuid, p_os_id text, p_tipo text, p_motivo text, p_dia date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_actor uuid := sgm_internal.actor_or_fail(); v_role text; v_motivo text := btrim(coalesce(p_motivo, ''));
    v_ot public.sgm_work_orders%ROWTYPE; v_route_id uuid; v_review text; v_restantes integer; v_ots jsonb := '[]'::jsonb;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    -- V55.88: todos os perfis ativos podem encerrar (quem encerrou fica na auditoria).
    IF v_role IS NULL OR v_role = 'acompanhamento' THEN
        RAISE EXCEPTION 'SGM: este perfil nao encerra OS' USING ERRCODE = '42501';
    END IF;
    IF p_tipo NOT IN ('executada','sem_execucao') THEN RAISE EXCEPTION 'SGM: escolha como a OS foi encerrada' USING ERRCODE = '22023'; END IF;
    IF length(v_motivo) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'SGM: escreva o motivo (de 5 a 500 caracteres)' USING ERRCODE = '22023'; END IF;
    IF p_dia IS NULL OR p_dia > sgm_internal.today_br() OR p_dia < sgm_internal.today_br() - 365 THEN
        RAISE EXCEPTION 'SGM: a data deve ser hoje ou ate um ano atras' USING ERRCODE = '22023';
    END IF;
    PERFORM 1 FROM public.sgm_orders WHERE campaign_id = p_campaign_id AND os_id = p_os_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: OS nao encontrada' USING ERRCODE = '23503'; END IF;
    IF EXISTS (SELECT 1 FROM public.sgm_order_progress WHERE campaign_id = p_campaign_id AND os_id = p_os_id AND state = 'concluida') THEN
        RAISE EXCEPTION 'SGM: esta OS ja esta concluida' USING ERRCODE = '23514';
    END IF;

    -- V55.84: tira a OS das OT abertas (ordem estável de bloqueio, por id).
    FOR v_ot IN SELECT wo.* FROM public.sgm_work_order_orders l
                  JOIN public.sgm_work_orders wo ON wo.campaign_id = l.campaign_id AND wo.id = l.work_order_id
                 WHERE l.campaign_id = p_campaign_id AND l.os_id = p_os_id AND wo.state NOT IN ('concluida','cancelada')
                 ORDER BY wo.id FOR UPDATE OF wo LOOP
        DELETE FROM public.sgm_work_order_orders WHERE campaign_id = p_campaign_id AND work_order_id = v_ot.id AND os_id = p_os_id;
        SELECT count(*) INTO v_restantes FROM public.sgm_work_order_orders WHERE campaign_id = p_campaign_id AND work_order_id = v_ot.id;
        INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
        VALUES (p_campaign_id, 'VINCULO_OS_OT', p_os_id, 'desvincular_os',
            jsonb_build_object('work_order_id', v_ot.id, 'state', v_ot.state, 'revision', v_ot.revision),
            jsonb_build_object('reason', 'OS encerrada pela ficha', 'os_restantes', v_restantes), v_actor);
        IF v_restantes = 0 AND NOT EXISTS (SELECT 1 FROM public.sgm_execution_entries e
                                            WHERE e.campaign_id = p_campaign_id AND e.work_order_id = v_ot.id) THEN
            v_route_id := NULL;
            SELECT ri.route_id INTO v_route_id FROM public.sgm_route_items ri
             WHERE ri.campaign_id = p_campaign_id AND ri.work_order_id = v_ot.id FOR UPDATE;
            IF v_route_id IS NOT NULL THEN
                DELETE FROM public.sgm_route_items WHERE campaign_id = p_campaign_id AND work_order_id = v_ot.id;
                UPDATE public.sgm_routes SET revision = revision + 1, updated_at = now()
                 WHERE campaign_id = p_campaign_id AND id = v_route_id RETURNING review INTO v_review;
                IF v_review IS DISTINCT FROM 'aprovado' AND NOT EXISTS (SELECT 1 FROM public.sgm_route_items
                        WHERE campaign_id = p_campaign_id AND route_id = v_route_id) THEN
                    DELETE FROM public.sgm_routes WHERE campaign_id = p_campaign_id AND id = v_route_id;
                END IF;
            END IF;
            UPDATE public.sgm_work_orders SET state = 'cancelada', revision = revision + 1, updated_at = now()
             WHERE campaign_id = p_campaign_id AND id = v_ot.id;
            INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
            VALUES (p_campaign_id, 'OT', v_ot.id::text, 'desfazer_ot',
                jsonb_build_object('state', v_ot.state, 'revision', v_ot.revision, 'route_id', v_route_id, 'os_ids', jsonb_build_array(p_os_id)),
                jsonb_build_object('state', 'cancelada', 'revision', v_ot.revision + 1, 'reason', 'OT esvaziada: OS encerrada pela ficha'), v_actor);
            v_ots := v_ots || jsonb_build_object('work_order_id', v_ot.id, 'cancelada', true);
        ELSE
            UPDATE public.sgm_work_orders SET revision = revision + 1, updated_at = now()
             WHERE campaign_id = p_campaign_id AND id = v_ot.id;
            v_ots := v_ots || jsonb_build_object('work_order_id', v_ot.id, 'cancelada', false);
        END IF;
    END LOOP;

    BEGIN
        INSERT INTO public.sgm_os_encerramentos(campaign_id, os_id, tipo, motivo, dia, encerrado_por)
        VALUES (p_campaign_id, p_os_id, p_tipo, v_motivo, p_dia, v_actor);
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'SGM: esta OS ja foi encerrada' USING ERRCODE = '23505';
    END;
    INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (p_campaign_id, 'OS', p_os_id, 'encerrar_os_ficha', NULL,
        jsonb_build_object('tipo', p_tipo, 'motivo', v_motivo, 'dia', p_dia, 'ots', v_ots), v_actor);
    RETURN jsonb_build_object('os_id', p_os_id, 'tipo', p_tipo, 'motivo', v_motivo, 'dia', p_dia,
        'por', sgm_internal.person_label(v_actor), 'ots', v_ots);
END $$;

REVOKE ALL ON FUNCTION sgm_internal.encerrar_os_ficha(uuid, text, text, text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.encerrar_os_ficha(uuid, text, text, text, date) TO authenticated;

COMMIT;
