-- SGM V55.49 — Supervisor também pode pedir acesso com e-mail pessoal (decisão do gestor em 09/12:
-- os supervisores ainda não receberam o e-mail @ufg.br; depois a conta é trocada).
-- Só muda a lista de perfis com e-mail livre: Colaborador, Técnico de manutenção e Supervisor.
BEGIN;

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
    IF length(v_name) NOT BETWEEN 3 AND 120 OR p_role NOT IN ('supervisor','encarregado','secretaria_os','colaborador','tecnico')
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

    IF p_decision IS DISTINCT FROM 'aprovar' OR p_role NOT IN ('gestor','supervisor','encarregado','secretaria_os','colaborador','tecnico')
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
    IF p_role NOT IN ('gestor','tecnico') AND v_n = 0 THEN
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

COMMIT;
