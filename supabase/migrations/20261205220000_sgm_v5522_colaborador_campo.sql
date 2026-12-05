-- SGM / SEINFRA-UFG | V55.22 | Perfil Colaborador e tela de campo (/campo/)
-- Decisões do gestor (05/12/2026):
--  * Colaborador (profissional de campo) vê as OS do dia e da semana da sua equipe/oficina;
--    a OS some quando concluída.
--  * Colaborador pode usar qualquer e-mail (os demais perfis seguem só @ufg.br) e só entra
--    depois da aprovação do gestor, que define equipe/oficina.
--  * Colaborador marca "Executei" ou "Não consegui" (com motivo). O sistema grava quem e o
--    horário (relógio do servidor). A OS vai para "Aguardando conferência"; encarregado,
--    supervisor ou gestor confirma (baixa com a data real do relato) ou devolve.
--  * Colaborador NÃO lê a base completa (RLS de sgm_orders/sgm_campaigns) nem usa a /operacao/.

BEGIN;

ALTER TABLE public.sgm_profiles DROP CONSTRAINT sgm_profiles_role_check;
ALTER TABLE public.sgm_profiles ADD CONSTRAINT sgm_profiles_role_check
    CHECK (role IN ('gestor','supervisor','encarregado','secretaria_os','colaborador'));

ALTER TABLE public.sgm_access_requests DROP CONSTRAINT sgm_access_requests_requested_role_check;
ALTER TABLE public.sgm_access_requests ADD CONSTRAINT sgm_access_requests_requested_role_check
    CHECK (requested_role IN ('supervisor','encarregado','secretaria_os','colaborador'));
ALTER TABLE public.sgm_access_requests DROP CONSTRAINT sgm_access_requests_decided_role_check;
ALTER TABLE public.sgm_access_requests ADD CONSTRAINT sgm_access_requests_decided_role_check
    CHECK (decided_role IS NULL OR decided_role IN ('gestor','supervisor','encarregado','secretaria_os','colaborador'));

-- A base completa continua restrita aos perfis de gestão/operação.
ALTER POLICY sgm_campaign_access ON public.sgm_campaigns
    USING ((SELECT EXISTS (SELECT 1 FROM public.sgm_profiles WHERE role <> 'colaborador')));
ALTER POLICY sgm_order_access ON public.sgm_orders
    USING ((SELECT EXISTS (SELECT 1 FROM public.sgm_profiles WHERE role <> 'colaborador')));

CREATE TABLE public.sgm_field_reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_id uuid NOT NULL REFERENCES public.sgm_campaigns(id),
    work_order_id uuid NOT NULL REFERENCES public.sgm_work_orders(id),
    os_id text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('executada','nao_executada')),
    note text CHECK (note IS NULL OR length(note) <= 500),
    reported_by uuid NOT NULL REFERENCES auth.users(id),
    reported_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL DEFAULT 'aguardando' CHECK (status IN ('aguardando','confirmado','devolvido')),
    reviewed_by uuid REFERENCES auth.users(id),
    reviewed_at timestamptz,
    review_note text CHECK (review_note IS NULL OR length(review_note) <= 500),
    FOREIGN KEY (campaign_id, os_id) REFERENCES public.sgm_orders(campaign_id, os_id),
    CHECK (kind = 'executada' OR length(btrim(coalesce(note,''))) >= 3),
    CHECK ((status = 'aguardando') = (reviewed_at IS NULL))
);
CREATE UNIQUE INDEX sgm_field_reports_one_pending
    ON public.sgm_field_reports(campaign_id, os_id) WHERE status = 'aguardando';
CREATE INDEX sgm_field_reports_pending_idx ON public.sgm_field_reports(campaign_id, status, reported_at);
ALTER TABLE public.sgm_field_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sgm_field_reports FROM PUBLIC, anon, authenticated;

CREATE FUNCTION sgm_internal.today_br() RETURNS date LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date $$;

CREATE FUNCTION sgm_internal.person_label(p_user uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT coalesce((SELECT full_name FROM public.sgm_access_requests WHERE user_id = p_user),
                      (SELECT split_part(email,'@',1) FROM auth.users WHERE id = p_user), 'usuário') $$;

-- Perfil de quem usa a tela de campo (qualquer perfil operacional ou colaborador).
CREATE FUNCTION sgm_internal.field_actor() RETURNS TABLE(actor uuid, role text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v uuid := sgm_internal.actor_or_fail(); r text;
BEGIN
    SELECT p.role INTO r FROM public.sgm_profiles p WHERE p.user_id = v AND p.active;
    IF r IS NULL OR r NOT IN ('gestor','supervisor','encarregado','colaborador') THEN
        RAISE EXCEPTION 'SGM: perfil sem acesso a tela de campo' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY SELECT v, r;
END $$;

CREATE FUNCTION sgm_internal.in_scope(p_campaign uuid, p_user uuid, p_role text, p_team text, p_office text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT p_role = 'gestor' OR EXISTS (SELECT 1 FROM public.sgm_operational_scopes s
        WHERE s.campaign_id = p_campaign AND s.user_id = p_user AND s.active
          AND s.team = p_team AND s.office = p_office
          AND sgm_internal.today_br() BETWEEN s.valid_from AND coalesce(s.valid_to, 'infinity'::date)) $$;

-- OS dos roteiros APROVADOS do período, no escopo, ainda não concluídas.
CREATE FUNCTION sgm_internal.field_list(p_campaign_code text, p_from date, p_to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_actor uuid; v_role text; v_c uuid; v_hoje date := sgm_internal.today_br();
BEGIN
    SELECT a.actor, a.role INTO v_actor, v_role FROM sgm_internal.field_actor() a;
    IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to > p_from + 13 THEN
        RAISE EXCEPTION 'SGM: periodo invalido (maximo 14 dias)' USING ERRCODE = '22023';
    END IF;
    SELECT id INTO v_c FROM public.sgm_campaigns WHERE code = p_campaign_code;
    IF v_c IS NULL THEN RAISE EXCEPTION 'SGM: campanha nao encontrada' USING ERRCODE = '23503'; END IF;
    RETURN jsonb_build_object(
      'today', v_hoje, 'role', v_role, 'name', sgm_internal.person_label(v_actor),
      'scopes', CASE WHEN v_role = 'gestor' THEN
            (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('team', r.team, 'office', r.office)), '[]'::jsonb)
               FROM public.sgm_routes r WHERE r.campaign_id = v_c AND r.review = 'aprovado'
                AND r.planned_for BETWEEN p_from AND p_to)
          ELSE (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('team', s.team, 'office', s.office)), '[]'::jsonb)
               FROM public.sgm_operational_scopes s WHERE s.campaign_id = v_c AND s.user_id = v_actor AND s.active
                AND v_hoje BETWEEN s.valid_from AND coalesce(s.valid_to, 'infinity'::date)) END,
      'items', (SELECT coalesce(jsonb_agg(jsonb_build_object(
            'day', r.planned_for, 'team', r.team, 'office', r.office, 'work_order_id', wo.id,
            'location', wo.location_label, 'sequence', ri.sequence, 'os_id', l.os_id,
            'req', o.original_os ->> 'req', 'priority', o.prepared_classification ->> 'priority',
            'gut', o.prepared_classification -> 'gut',
            'local', coalesce(nullif(o.original_os ->> 'local', ''), o.original_os ->> 'unit'),
            'service', o.original_os ->> 'service', 'desc', left(o.original_os ->> 'desc', 600),
            'os_state', coalesce(p.state, 'pendente'), 'last_note', CASE WHEN p.state = 'nao_executada' THEN p.note END,
            'can_report', sgm_internal.earliest_work_day(v_c, r.planned_for) <= v_hoje,
            'pending', (SELECT jsonb_build_object('kind', f.kind, 'at', f.reported_at, 'by', sgm_internal.person_label(f.reported_by),
                          'mine', f.reported_by = v_actor) FROM public.sgm_field_reports f
                        WHERE f.campaign_id = v_c AND f.os_id = l.os_id AND f.status = 'aguardando'),
            'returned', (SELECT f.review_note FROM public.sgm_field_reports f
                        WHERE f.campaign_id = v_c AND f.os_id = l.os_id AND f.work_order_id = wo.id AND f.status = 'devolvido'
                        ORDER BY f.reviewed_at DESC LIMIT 1))
          ORDER BY r.planned_for, r.team, r.office, ri.sequence, l.os_id), '[]'::jsonb)
        FROM public.sgm_routes r
        JOIN public.sgm_route_items ri ON ri.campaign_id = r.campaign_id AND ri.route_id = r.id
        JOIN public.sgm_work_orders wo ON wo.campaign_id = ri.campaign_id AND wo.id = ri.work_order_id
        JOIN public.sgm_work_order_orders l ON l.campaign_id = wo.campaign_id AND l.work_order_id = wo.id
        JOIN public.sgm_orders o ON o.campaign_id = l.campaign_id AND o.os_id = l.os_id
        LEFT JOIN public.sgm_order_progress p ON p.campaign_id = l.campaign_id AND p.os_id = l.os_id
       WHERE r.campaign_id = v_c AND r.review = 'aprovado' AND r.planned_for BETWEEN p_from AND p_to
         AND wo.state <> 'cancelada' AND coalesce(p.state, 'pendente') <> 'concluida'
         AND sgm_internal.in_scope(v_c, v_actor, v_role, r.team, r.office)));
END $$;

CREATE FUNCTION sgm_internal.field_report(p_campaign_code text, p_work_order_id uuid, p_os_id text, p_kind text, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_actor uuid; v_role text; v_c uuid; v_route public.sgm_routes%ROWTYPE; v_id uuid; v_at timestamptz;
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
    SELECT a.actor, a.role INTO v_actor, v_role FROM sgm_internal.field_actor() a;
    IF p_kind NOT IN ('executada','nao_executada') OR (v_note IS NOT NULL AND length(v_note) > 500)
       OR (p_kind = 'nao_executada' AND (v_note IS NULL OR length(v_note) < 3)) THEN
        RAISE EXCEPTION 'SGM: informe o motivo quando nao conseguir executar' USING ERRCODE = '22023';
    END IF;
    SELECT id INTO v_c FROM public.sgm_campaigns WHERE code = p_campaign_code;
    IF v_c IS NULL THEN RAISE EXCEPTION 'SGM: campanha nao encontrada' USING ERRCODE = '23503'; END IF;
    SELECT r.* INTO v_route FROM public.sgm_route_items ri
      JOIN public.sgm_routes r ON r.campaign_id = ri.campaign_id AND r.id = ri.route_id
      JOIN public.sgm_work_order_orders l ON l.campaign_id = ri.campaign_id AND l.work_order_id = ri.work_order_id
     WHERE ri.campaign_id = v_c AND ri.work_order_id = p_work_order_id AND l.os_id = p_os_id;
    IF NOT FOUND OR v_route.review <> 'aprovado' THEN
        RAISE EXCEPTION 'SGM: esta OS nao esta em roteiro aprovado' USING ERRCODE = '23514';
    END IF;
    IF NOT sgm_internal.in_scope(v_c, v_actor, v_role, v_route.team, v_route.office) THEN
        RAISE EXCEPTION 'SGM: equipe ou oficina fora do seu acesso' USING ERRCODE = '42501';
    END IF;
    IF sgm_internal.earliest_work_day(v_c, v_route.planned_for) > sgm_internal.today_br() THEN
        RAISE EXCEPTION 'SGM: esta OS ainda nao esta liberada para execucao' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM public.sgm_order_progress WHERE campaign_id = v_c AND os_id = p_os_id AND state = 'concluida')
       OR EXISTS (SELECT 1 FROM public.sgm_work_orders WHERE campaign_id = v_c AND id = p_work_order_id AND state IN ('concluida','cancelada')) THEN
        RAISE EXCEPTION 'SGM: esta OS ja foi concluida' USING ERRCODE = '23514';
    END IF;
    BEGIN
        INSERT INTO public.sgm_field_reports(campaign_id, work_order_id, os_id, kind, note, reported_by)
        VALUES (v_c, p_work_order_id, p_os_id, p_kind, v_note, v_actor) RETURNING id, reported_at INTO v_id, v_at;
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'SGM: esta OS ja foi marcada e aguarda conferencia' USING ERRCODE = '23505';
    END;
    INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (v_c, 'OS', p_os_id, 'relato_campo', NULL,
        jsonb_build_object('report_id', v_id, 'work_order_id', p_work_order_id, 'kind', p_kind, 'note', v_note, 'reported_at', v_at), v_actor);
    RETURN jsonb_build_object('report_id', v_id, 'status', 'aguardando', 'reported_at', v_at);
END $$;

-- Fila de conferência (encarregado, supervisor, gestor) no escopo.
CREATE FUNCTION sgm_internal.field_review_list(p_campaign_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_role text;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado') THEN
        RAISE EXCEPTION 'SGM: perfil sem acesso a conferencia de campo' USING ERRCODE = '42501';
    END IF;
    RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object(
          'report_id', f.id, 'kind', f.kind, 'note', f.note, 'reported_at', f.reported_at,
          'reported_by', sgm_internal.person_label(f.reported_by), 'os_id', f.os_id,
          'req', o.original_os ->> 'req', 'local', coalesce(nullif(o.original_os ->> 'local',''), o.original_os ->> 'unit'),
          'service', o.original_os ->> 'service', 'work_order_id', f.work_order_id, 'location', wo.location_label,
          'team', r.team, 'office', r.office, 'day', r.planned_for)
        ORDER BY f.reported_at), '[]'::jsonb)
      FROM public.sgm_field_reports f
      JOIN public.sgm_orders o ON o.campaign_id = f.campaign_id AND o.os_id = f.os_id
      JOIN public.sgm_work_orders wo ON wo.campaign_id = f.campaign_id AND wo.id = f.work_order_id
      JOIN public.sgm_route_items ri ON ri.campaign_id = f.campaign_id AND ri.work_order_id = f.work_order_id
      JOIN public.sgm_routes r ON r.campaign_id = ri.campaign_id AND r.id = ri.route_id
     WHERE f.campaign_id = p_campaign_id AND f.status = 'aguardando'
       AND sgm_internal.in_scope(p_campaign_id, v_actor, v_role, r.team, r.office));
END $$;

CREATE FUNCTION sgm_internal.field_review(p_campaign_id uuid, p_report_id uuid, p_decision text, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_role text; f public.sgm_field_reports%ROWTYPE;
    v_route public.sgm_routes%ROWTYPE; v_ot_rev bigint; v_os_rev bigint; v_quem text; v_txt text; v_res jsonb;
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado') THEN
        RAISE EXCEPTION 'SGM: perfil sem acesso a conferencia de campo' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO f FROM public.sgm_field_reports WHERE id = p_report_id AND campaign_id = p_campaign_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: relato nao encontrado' USING ERRCODE = '23503'; END IF;
    IF f.status <> 'aguardando' THEN RAISE EXCEPTION 'SGM: este relato ja foi conferido' USING ERRCODE = '40001'; END IF;
    SELECT r.* INTO v_route FROM public.sgm_route_items ri
      JOIN public.sgm_routes r ON r.campaign_id = ri.campaign_id AND r.id = ri.route_id
     WHERE ri.campaign_id = p_campaign_id AND ri.work_order_id = f.work_order_id;
    IF NOT FOUND OR NOT sgm_internal.in_scope(p_campaign_id, v_actor, v_role, v_route.team, v_route.office) THEN
        RAISE EXCEPTION 'SGM: relato fora do seu escopo' USING ERRCODE = '42501';
    END IF;
    IF v_note IS NOT NULL AND length(v_note) > 500 THEN
        RAISE EXCEPTION 'SGM: observacao muito longa' USING ERRCODE = '22023';
    END IF;
    IF p_decision = 'devolver' THEN
        IF v_note IS NULL OR length(v_note) < 5 THEN
            RAISE EXCEPTION 'SGM: escreva o motivo da devolucao' USING ERRCODE = '22023';
        END IF;
        UPDATE public.sgm_field_reports SET status = 'devolvido', reviewed_by = v_actor, reviewed_at = now(), review_note = v_note
         WHERE id = f.id;
        INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
        VALUES (p_campaign_id, 'OS', f.os_id, 'devolver_relato_campo', jsonb_build_object('report_id', f.id), jsonb_build_object('note', v_note), v_actor);
        RETURN jsonb_build_object('status', 'devolvido', 'os_id', f.os_id);
    END IF;
    IF p_decision IS DISTINCT FROM 'confirmar' THEN
        RAISE EXCEPTION 'SGM: decisao invalida' USING ERRCODE = '22023';
    END IF;
    SELECT revision INTO v_ot_rev FROM public.sgm_work_orders WHERE campaign_id = p_campaign_id AND id = f.work_order_id;
    SELECT revision INTO v_os_rev FROM public.sgm_order_progress WHERE campaign_id = p_campaign_id AND os_id = f.os_id;
    v_quem := sgm_internal.person_label(f.reported_by);
    v_txt := concat_ws(' · ', f.note, 'Relato de campo: ' || v_quem || ' em ' ||
        to_char(f.reported_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'), v_note);
    v_res := sgm_internal.complete_os_batch(p_campaign_id, f.work_order_id,
        jsonb_build_array(jsonb_build_object('os_id', f.os_id, 'os_revision', coalesce(v_os_rev, 0))),
        (f.reported_at AT TIME ZONE 'America/Sao_Paulo')::date,
        CASE WHEN f.kind = 'executada' THEN 'concluida' ELSE 'nao_executada' END,
        v_txt, NULL, left(v_quem, 200), v_ot_rev, gen_random_uuid());
    UPDATE public.sgm_field_reports SET status = 'confirmado', reviewed_by = v_actor, reviewed_at = now(), review_note = v_note
     WHERE id = f.id;
    RETURN jsonb_build_object('status', 'confirmado', 'os_id', f.os_id, 'outcome', v_res ->> 'outcome');
END $$;

CREATE OR REPLACE FUNCTION sgm_internal.request_access(
    p_full_name text, p_role text, p_team text, p_offices text[], p_note text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v uuid := sgm_internal.actor_or_fail();
    v_email text;
    v_old public.sgm_access_requests%ROWTYPE;
    v_offices text[] := coalesce(p_offices, '{}');
    v_name text := btrim(coalesce(p_full_name, ''));
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
    SELECT lower(email) INTO v_email FROM auth.users WHERE id = v;
    -- Colaborador (equipe de campo) pode usar e-mail pessoal; os demais perfis, só @ufg.br.
    IF v_email IS NULL OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
       OR (p_role IS DISTINCT FROM 'colaborador' AND v_email !~ '^[^@\s]+@ufg\.br$') THEN
        RAISE EXCEPTION 'SGM: o acesso ao SGM e restrito a e-mails @ufg.br (exceto perfil Colaborador)' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.sgm_profiles WHERE user_id = v AND active) THEN
        RAISE EXCEPTION 'SGM: esta conta ja possui acesso ativo' USING ERRCODE = '23505';
    END IF;
    IF length(v_name) NOT BETWEEN 3 AND 120 OR p_role NOT IN ('supervisor','encarregado','secretaria_os','colaborador')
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
END $$;

CREATE OR REPLACE FUNCTION sgm_internal.decide_access(
    p_campaign_id uuid, p_request_id uuid, p_decision text, p_role text, p_scopes jsonb, p_note text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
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

    IF p_decision IS DISTINCT FROM 'aprovar' OR p_role NOT IN ('gestor','supervisor','encarregado','secretaria_os','colaborador')
       OR jsonb_typeof(coalesce(p_scopes, '[]'::jsonb)) <> 'array' THEN
        RAISE EXCEPTION 'SGM: decisao invalida' USING ERRCODE = '22023';
    END IF;
    IF v_req.email !~ '^[^@\s]+@ufg\.br$' AND p_role <> 'colaborador' THEN
        RAISE EXCEPTION 'SGM: e-mail fora da UFG so pode receber o perfil Colaborador' USING ERRCODE = '42501';
    END IF;
    SELECT count(*) INTO v_n FROM jsonb_array_elements(coalesce(p_scopes, '[]'::jsonb));
    IF p_role <> 'gestor' AND v_n = 0 THEN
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
END $$;

CREATE FUNCTION public.sgm_campo_listar(p_campaign_code text, p_from date, p_to date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.field_list(p_campaign_code, p_from, p_to); $$;
CREATE FUNCTION public.sgm_campo_relatar(p_campaign_code text, p_work_order_id uuid, p_os_id text, p_kind text, p_note text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.field_report(p_campaign_code, p_work_order_id, p_os_id, p_kind, p_note); $$;
CREATE FUNCTION public.sgm_conferencia_campo(p_campaign_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.field_review_list(p_campaign_id); $$;
CREATE FUNCTION public.sgm_conferir_relato(p_campaign_id uuid, p_report_id uuid, p_decision text, p_note text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.field_review(p_campaign_id, p_report_id, p_decision, p_note); $$;

DO $grants$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['sgm_internal.request_access(text,text,text,text[],text)','sgm_internal.decide_access(uuid,uuid,text,text,jsonb,text)','sgm_internal.today_br()','sgm_internal.person_label(uuid)','sgm_internal.field_actor()','sgm_internal.in_scope(uuid,uuid,text,text,text)','sgm_internal.field_list(text,date,date)','sgm_internal.field_report(text,uuid,text,text,text)','sgm_internal.field_review_list(uuid)','sgm_internal.field_review(uuid,uuid,text,text)',
        'public.sgm_campo_listar(text,date,date)','public.sgm_campo_relatar(text,uuid,text,text,text)',
        'public.sgm_conferencia_campo(uuid)','public.sgm_conferir_relato(uuid,uuid,text,text)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
    END LOOP;
END $grants$;

COMMIT;
