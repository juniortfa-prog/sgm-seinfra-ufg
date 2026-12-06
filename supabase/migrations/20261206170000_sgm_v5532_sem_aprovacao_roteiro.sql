-- SGM / SEINFRA-UFG | V55.32 | Roteiros sem etapa de aprovação (decisão do gestor, 06/12/2026)
-- Parâmetro por campanha: route_approval_required. Na campanha real = false:
--  * gerar, mover e desfazer OT não exigem reabrir roteiro;
--  * execução, baixa, tela de campo e conferência valem para qualquer roteiro programado.
-- As funções de aprovar/reabrir continuam existindo (campanhas com aprovação seguem iguais).

BEGIN;

ALTER TABLE public.sgm_campaign_settings ADD COLUMN route_approval_required boolean NOT NULL DEFAULT true;

CREATE FUNCTION sgm_internal.approval_required(p_campaign_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT coalesce((SELECT route_approval_required FROM public.sgm_campaign_settings WHERE campaign_id = p_campaign_id), true) $$;

CREATE FUNCTION sgm_internal.route_released(p_review text, p_campaign_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT p_review = 'aprovado' OR NOT sgm_internal.approval_required(p_campaign_id) $$;

REVOKE ALL ON FUNCTION sgm_internal.approval_required(uuid), sgm_internal.route_released(text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.approval_required(uuid), sgm_internal.route_released(text,uuid) TO authenticated;

UPDATE public.sgm_campaign_settings s SET route_approval_required = false
  FROM public.sgm_campaigns c WHERE c.id = s.campaign_id AND c.code = 'v549-base-integral-2026-11-09';

CREATE OR REPLACE FUNCTION sgm_internal.guard_approved_route_items()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_origin uuid;
    v_destination uuid;
    v_campaign uuid;
    v_route uuid;
    v_review text;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_campaign := NEW.campaign_id;
        v_destination := NEW.route_id;
    ELSIF TG_OP = 'DELETE' THEN
        v_campaign := OLD.campaign_id;
        v_origin := OLD.route_id;
    ELSE
        IF NEW.campaign_id IS DISTINCT FROM OLD.campaign_id THEN
            RAISE EXCEPTION 'SGM: campanha de posicao nao pode mudar' USING ERRCODE='23514';
        END IF;
        v_campaign := NEW.campaign_id;
        v_origin := OLD.route_id;
        v_destination := NEW.route_id;
    END IF;

    FOR v_route IN
        SELECT DISTINCT x.id FROM unnest(ARRAY[v_origin, v_destination]) AS x(id)
        WHERE x.id IS NOT NULL ORDER BY x.id
    LOOP
        -- FOR SHARE serializa esta escrita com a aprovacao (FOR UPDATE).
        -- Caso a aprovacao venca a corrida, esta consulta revalida review.
        SELECT review INTO v_review
        FROM public.sgm_routes
        WHERE campaign_id=v_campaign AND id=v_route
        FOR SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'SGM: roteiro da posicao nao localizado' USING ERRCODE='23503';
        END IF;
        IF v_review='aprovado' AND sgm_internal.approval_required(v_campaign) THEN
            RAISE EXCEPTION 'SGM: itens de roteiro aprovado sao imutaveis'
                USING ERRCODE='23514';
        END IF;
    END LOOP;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION sgm_internal.move_work_order_to_day(p_campaign_id uuid, p_work_order_id uuid, p_planned_for date, p_expected_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_ot public.sgm_work_orders%ROWTYPE;
    v_route public.sgm_routes%ROWTYPE;
    v_route_id uuid;
    v_created boolean := false;
    v_result jsonb;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles
      WHERE user_id = v_actor AND active IS TRUE;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado') THEN
        RAISE EXCEPTION 'SGM: perfil sem permissao para movimentar OT'
            USING ERRCODE = '42501';
    END IF;
    IF p_campaign_id IS NULL OR p_work_order_id IS NULL OR p_planned_for IS NULL
       OR p_expected_revision IS NULL OR p_expected_revision < 1 THEN
        RAISE EXCEPTION 'SGM: parametros da movimentacao invalidos'
            USING ERRCODE = '22023';
    END IF;
    IF extract(isodow FROM p_planned_for) IN (6,7) THEN
        RAISE EXCEPTION 'SGM: sabado e domingo nao sao dias de programacao'
            USING ERRCODE = '22023';
    END IF;
    IF p_planned_for < current_date THEN
        RAISE EXCEPTION 'SGM: nao e permitido programar em data passada'
            USING ERRCODE = '23514';
    END IF;

    -- Mesma ordem de locks de place_work_order: OT primeiro.
    SELECT * INTO v_ot FROM public.sgm_work_orders
     WHERE campaign_id = p_campaign_id AND id = p_work_order_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SGM: OT nao encontrada nesta campanha' USING ERRCODE = '23503';
    END IF;
    IF v_ot.revision <> p_expected_revision THEN
        RAISE EXCEPTION 'SGM: revisao desatualizada; recarregue a OT'
            USING ERRCODE = '40001';
    END IF;

    -- Indice unico: um roteiro por campanha/dia/equipe/oficina.
    SELECT * INTO v_route FROM public.sgm_routes
     WHERE campaign_id = p_campaign_id AND planned_for = p_planned_for
       AND team = v_ot.team AND office = v_ot.office
     FOR UPDATE;
    IF FOUND THEN
        IF v_route.review = 'aprovado' AND sgm_internal.approval_required(p_campaign_id) THEN
            RAISE EXCEPTION 'SGM: o roteiro deste dia esta aprovado; reabra-o para incluir a OT'
                USING ERRCODE = '23514';
        END IF;
        v_route_id := v_route.id;
    ELSE
        IF v_role = 'encarregado' THEN
            RAISE EXCEPTION 'SGM: dia sem roteiro; somente supervisor ou gestor cria roteiro'
                USING ERRCODE = '42501';
        END IF;
        BEGIN
            -- create_route aplica perfil, escopo do supervisor e auditoria.
            v_route_id := sgm_internal.create_route(
                p_campaign_id, p_planned_for, v_ot.team, v_ot.office);
            v_created := true;
        EXCEPTION WHEN unique_violation THEN
            -- Outra sessao criou o roteiro do dia ao mesmo tempo.
            SELECT * INTO v_route FROM public.sgm_routes
             WHERE campaign_id = p_campaign_id AND planned_for = p_planned_for
               AND team = v_ot.team AND office = v_ot.office
             FOR UPDATE;
            IF v_route.review = 'aprovado' AND sgm_internal.approval_required(p_campaign_id) THEN
                RAISE EXCEPTION 'SGM: o roteiro deste dia esta aprovado; reabra-o para incluir a OT'
                    USING ERRCODE = '23514';
            END IF;
            v_route_id := v_route.id;
        END;
    END IF;

    -- place_work_order revalida escopo, origem aprovada, OT encerrada,
    -- regra semanal do encarregado, revisao e grava o evento AGENDA.
    v_result := sgm_internal.place_work_order(
        p_campaign_id, p_work_order_id, v_route_id, p_expected_revision);
    RETURN v_result || jsonb_build_object(
        'planned_for', p_planned_for, 'route_created', v_created);
END;
$function$;

CREATE OR REPLACE FUNCTION sgm_internal.place_work_order(p_campaign_id uuid, p_work_order_id uuid, p_route_id uuid, p_expected_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_ot public.sgm_work_orders%ROWTYPE;
    v_route public.sgm_routes%ROWTYPE;
    v_old_route uuid;
    v_old_sequence integer;
    v_next_sequence integer;
    v_new_revision bigint;
    v_new_state text;
    v_old_date date;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;

    SELECT role INTO v_role FROM public.sgm_profiles
      WHERE user_id = v_actor AND active IS TRUE;
    IF v_role NOT IN ('gestor','supervisor','encarregado') OR v_role IS NULL THEN
        RAISE EXCEPTION 'SGM: perfil sem permissao para movimentar OT'
            USING ERRCODE = '42501';
    END IF;

    IF p_campaign_id IS NULL OR p_work_order_id IS NULL OR p_route_id IS NULL
       OR p_expected_revision IS NULL OR p_expected_revision < 1 THEN
        RAISE EXCEPTION 'SGM: parametros da movimentacao invalidos'
            USING ERRCODE = '22023';
    END IF;

    -- Ordem de locks: OT primeiro; roteiro destino depois.
    -- Requisicoes para a mesma OT serializam; revision e o controle otimista.
    SELECT * INTO v_ot FROM public.sgm_work_orders
     WHERE campaign_id = p_campaign_id AND id = p_work_order_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SGM: OT nao encontrada nesta campanha' USING ERRCODE='23503';
    END IF;
    IF v_ot.revision <> p_expected_revision THEN
        RAISE EXCEPTION 'SGM: revisao desatualizada; recarregue a OT'
            USING ERRCODE = '40001';
    END IF;
    IF v_ot.state IN ('concluida','cancelada') THEN
        RAISE EXCEPTION 'SGM: OT concluida ou cancelada nao pode ser movimentada'
            USING ERRCODE = '23514';
    END IF;

    -- Bloqueia o roteiro de destino para serializar a geracao de sequence.
    SELECT * INTO v_route FROM public.sgm_routes
     WHERE campaign_id = p_campaign_id AND id = p_route_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SGM: roteiro nao encontrado nesta campanha'
            USING ERRCODE = '23503';
    END IF;
    IF v_route.review = 'aprovado' AND sgm_internal.approval_required(p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: roteiro aprovado esta bloqueado para alteracoes'
            USING ERRCODE = '23514';
    END IF;
    IF v_route.team IS DISTINCT FROM v_ot.team OR v_route.office IS DISTINCT FROM v_ot.office THEN
        RAISE EXCEPTION 'SGM: equipe/oficina da OT diferem do roteiro'
            USING ERRCODE = '22023';
    END IF;

    -- Supervisor e Encarregado atuam somente em equipe/oficina/data atribuida.
    IF v_role IN ('supervisor','encarregado') AND NOT EXISTS (
        SELECT 1 FROM public.sgm_operational_scopes s
        WHERE s.campaign_id = p_campaign_id AND s.user_id = v_actor
          AND s.team = v_route.team AND s.office = v_route.office
          AND s.active IS TRUE AND v_route.planned_for >= s.valid_from
          AND (s.valid_to IS NULL OR v_route.planned_for <= s.valid_to)
    ) THEN
        RAISE EXCEPTION 'SGM: destino fora do escopo operacional'
            USING ERRCODE = '42501';
    END IF;

    SELECT route_id, sequence INTO v_old_route, v_old_sequence
      FROM public.sgm_route_items
     WHERE campaign_id = p_campaign_id AND work_order_id = p_work_order_id
     FOR UPDATE;

    IF v_old_route IS NOT NULL THEN
        SELECT planned_for INTO v_old_date
          FROM public.sgm_routes
         WHERE campaign_id = p_campaign_id AND id = v_old_route;
        -- Roteiros aprovados nao podem ser esvaziados por movimentacao.
        IF EXISTS (
            SELECT 1 FROM public.sgm_routes r
            WHERE r.campaign_id = p_campaign_id AND r.id = v_old_route
              AND r.review = 'aprovado' AND sgm_internal.approval_required(r.campaign_id)
        ) THEN
            RAISE EXCEPTION 'SGM: roteiro de origem aprovado e imutavel'
                USING ERRCODE = '23514';
        END IF;
        IF v_role IN ('supervisor','encarregado') AND NOT EXISTS (
            SELECT 1 FROM public.sgm_operational_scopes s
            WHERE s.campaign_id = p_campaign_id AND s.user_id = v_actor
              AND s.team = v_ot.team AND s.office = v_ot.office AND s.active IS TRUE
              AND v_old_date >= s.valid_from
              AND (s.valid_to IS NULL OR v_old_date <= s.valid_to)
        ) THEN
            RAISE EXCEPTION 'SGM: origem fora do escopo operacional'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- Encarregado somente remaneja OT ja posicionada na propria semana.
    -- Nao cria a primeira programacao nem remaneja atendimento retroativo.
    IF v_role = 'encarregado' AND (
        v_old_route IS NULL OR v_old_date < current_date
        OR v_route.planned_for < current_date
        OR date_trunc('week',v_old_date::timestamp)
           <> date_trunc('week',v_route.planned_for::timestamp)
    ) THEN
        RAISE EXCEPTION 'SGM: encarregado so remaneja OT da mesma semana futura'
            USING ERRCODE = '42501';
    END IF;

    IF v_old_route = p_route_id THEN
        RETURN jsonb_build_object(
            'work_order_id',p_work_order_id,'route_id',p_route_id,
            'sequence',v_old_sequence,'revision',v_ot.revision,
            'changed',false);
    END IF;

    SELECT coalesce(max(sequence),0)+1 INTO v_next_sequence
      FROM public.sgm_route_items
     WHERE campaign_id = p_campaign_id AND route_id = p_route_id;

    INSERT INTO public.sgm_route_items
        (campaign_id,work_order_id,route_id,sequence,placed_by)
    VALUES (p_campaign_id,p_work_order_id,p_route_id,v_next_sequence,v_actor)
    ON CONFLICT (campaign_id,work_order_id)
    DO UPDATE SET route_id = EXCLUDED.route_id,
                  sequence = EXCLUDED.sequence,
                  placed_by = EXCLUDED.placed_by,
                  placed_at = now(),
                  start_at = NULL,
                  end_at = NULL;

    UPDATE public.sgm_work_orders
       SET revision = revision+1,
           state = CASE WHEN state='rascunho' THEN 'programada' ELSE state END,
           updated_at = now()
     WHERE campaign_id=p_campaign_id AND id=p_work_order_id
    RETURNING revision,state INTO v_new_revision,v_new_state;

    INSERT INTO public.sgm_operational_events
        (campaign_id,entity_kind,entity_key,action,before_state,after_state,
         actor_user_id)
    VALUES (p_campaign_id,'AGENDA',p_work_order_id::text,
            CASE WHEN v_old_route IS NULL THEN 'posicionar_ot' ELSE 'mover_ot' END,
            jsonb_build_object('route_id',v_old_route,'sequence',v_old_sequence,
                               'revision',v_ot.revision,'state',v_ot.state),
            jsonb_build_object('route_id',p_route_id,'sequence',v_next_sequence,
                               'revision',v_new_revision,'state',v_new_state),
            v_actor);

    RETURN jsonb_build_object(
        'work_order_id',p_work_order_id,'route_id',p_route_id,
        'sequence',v_next_sequence,'revision',v_new_revision,'changed',true);
END;
$function$;

CREATE OR REPLACE FUNCTION sgm_internal.cancel_work_orders(p_campaign_id uuid, p_items jsonb, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_reason text := btrim(coalesce(p_reason, ''));
    v_item jsonb;
    v_id uuid;
    v_rev bigint;
    v_ot public.sgm_work_orders%ROWTYPE;
    v_route public.sgm_routes%ROWTYPE;
    v_route_id uuid;
    v_os jsonb;
    v_routes uuid[] := '{}';
    v_removed integer := 0;
    v_n integer;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active IS TRUE;
    IF v_role IS DISTINCT FROM 'gestor' THEN
        RAISE EXCEPTION 'SGM: somente o gestor desfaz OT' USING ERRCODE = '42501';
    END IF;
    IF p_campaign_id IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 300 THEN
        RAISE EXCEPTION 'SGM: informe de 1 a 300 OT para desfazer' USING ERRCODE = '22023';
    END IF;
    IF length(v_reason) NOT BETWEEN 10 AND 500 THEN
        RAISE EXCEPTION 'SGM: informe o motivo (10 a 500 caracteres)' USING ERRCODE = '22023';
    END IF;
    SELECT count(*) - count(DISTINCT x ->> 'work_order_id') INTO v_n FROM jsonb_array_elements(p_items) x;
    IF v_n <> 0 THEN
        RAISE EXCEPTION 'SGM: OT repetida no pedido' USING ERRCODE = '22023';
    END IF;

    -- Ordem estável de locks (por id) evita impasse entre gestores simultâneos.
    FOR v_item IN SELECT x FROM jsonb_array_elements(p_items) x ORDER BY x ->> 'work_order_id' LOOP
        BEGIN
            v_id := (v_item ->> 'work_order_id')::uuid;
            v_rev := (v_item ->> 'revision')::bigint;
        EXCEPTION WHEN others THEN
            RAISE EXCEPTION 'SGM: item invalido no pedido' USING ERRCODE = '22023';
        END;
        SELECT * INTO v_ot FROM public.sgm_work_orders
         WHERE campaign_id = p_campaign_id AND id = v_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'SGM: OT nao encontrada nesta campanha' USING ERRCODE = '23503';
        END IF;
        IF v_ot.revision IS DISTINCT FROM v_rev THEN
            RAISE EXCEPTION 'SGM: a OT foi alterada por outra pessoa; recarregue' USING ERRCODE = '40001';
        END IF;
        IF v_ot.state NOT IN ('rascunho','programada') OR v_ot.checked_at IS NOT NULL THEN
            RAISE EXCEPTION 'SGM: so e possivel desfazer OT que ainda nao comecou' USING ERRCODE = '23514';
        END IF;
        IF EXISTS (SELECT 1 FROM public.sgm_execution_entries e
                    WHERE e.campaign_id = p_campaign_id AND e.work_order_id = v_id) THEN
            RAISE EXCEPTION 'SGM: OT com atendimento registrado nao pode ser desfeita' USING ERRCODE = '23514';
        END IF;

        v_route_id := NULL;
        SELECT route_id INTO v_route_id FROM public.sgm_route_items
         WHERE campaign_id = p_campaign_id AND work_order_id = v_id FOR UPDATE;
        IF v_route_id IS NOT NULL THEN
            SELECT * INTO v_route FROM public.sgm_routes
             WHERE campaign_id = p_campaign_id AND id = v_route_id FOR UPDATE;
            IF v_route.review = 'aprovado' AND sgm_internal.approval_required(p_campaign_id) THEN
                RAISE EXCEPTION 'SGM: a OT esta em roteiro aprovado; reabra o roteiro antes' USING ERRCODE = '23514';
            END IF;
            DELETE FROM public.sgm_route_items WHERE campaign_id = p_campaign_id AND work_order_id = v_id;
            UPDATE public.sgm_routes SET revision = revision + 1, updated_at = now()
             WHERE campaign_id = p_campaign_id AND id = v_route_id;
            IF NOT v_route_id = ANY(v_routes) THEN v_routes := v_routes || v_route_id; END IF;
        END IF;

        SELECT coalesce(jsonb_agg(os_id ORDER BY os_id), '[]'::jsonb) INTO v_os
          FROM public.sgm_work_order_orders WHERE campaign_id = p_campaign_id AND work_order_id = v_id;
        DELETE FROM public.sgm_work_order_orders WHERE campaign_id = p_campaign_id AND work_order_id = v_id;

        UPDATE public.sgm_work_orders SET state = 'cancelada', revision = revision + 1, updated_at = now()
         WHERE campaign_id = p_campaign_id AND id = v_id;

        INSERT INTO public.sgm_operational_events
            (campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
        VALUES (p_campaign_id, 'OT', v_id::text, 'desfazer_ot',
            jsonb_build_object('state', v_ot.state, 'revision', v_ot.revision, 'route_id', v_route_id,
                'os_ids', v_os, 'team', v_ot.team, 'office', v_ot.office, 'location_label', v_ot.location_label),
            jsonb_build_object('state', 'cancelada', 'revision', v_ot.revision + 1, 'reason', v_reason),
            v_actor);
        v_removed := v_removed + 1;
    END LOOP;

    -- Roteiros esvaziados (e não aprovados) deixam de existir.
    FOR v_route IN SELECT * FROM public.sgm_routes r
                    WHERE r.campaign_id = p_campaign_id AND r.id = ANY(v_routes)
                      AND (r.review <> 'aprovado' OR NOT sgm_internal.approval_required(r.campaign_id))
                      AND NOT EXISTS (SELECT 1 FROM public.sgm_route_items i
                                       WHERE i.campaign_id = r.campaign_id AND i.route_id = r.id)
    LOOP
        DELETE FROM public.sgm_routes WHERE campaign_id = p_campaign_id AND id = v_route.id;
        INSERT INTO public.sgm_operational_events
            (campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
        VALUES (p_campaign_id, 'ROTEIRO', v_route.id::text, 'remover_roteiro_vazio',
            jsonb_build_object('planned_for', v_route.planned_for, 'team', v_route.team,
                'office', v_route.office, 'review', v_route.review, 'revision', v_route.revision),
            jsonb_build_object('reason', v_reason), v_actor);
    END LOOP;

    RETURN jsonb_build_object('campaign_id', p_campaign_id, 'cancelled', v_removed,
        'routes_touched', cardinality(v_routes));
END;
$function$;

CREATE OR REPLACE FUNCTION sgm_internal.close_os(p_campaign_id uuid, p_work_order_id uuid, p_os_id text, p_note text, p_expected_ot_revision bigint, p_expected_os_revision bigint, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_actor uuid := auth.uid();
 v_role text;
 v_ot public.sgm_work_orders%ROWTYPE;
 v_route public.sgm_routes%ROWTYPE;
 v_os public.sgm_order_progress%ROWTYPE;
 v_last public.sgm_execution_entries%ROWTYPE;
 v_duplicate public.sgm_operational_events%ROWTYPE;
 v_note text := NULLIF(btrim(p_note),'');
 v_new_ot_revision bigint;
 v_new_os_revision bigint;
 v_new_ot_state text;
 v_closed_at timestamptz;
BEGIN
 IF v_actor IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' THEN
   RAISE EXCEPTION 'SGM: autenticacao obrigatoria' USING ERRCODE='42501';
 END IF;
 SELECT role INTO v_role FROM public.sgm_profiles
  WHERE user_id=v_actor AND active IS TRUE;
 IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado') THEN
   RAISE EXCEPTION 'SGM: perfil sem autorizacao de baixa' USING ERRCODE='42501';
 END IF;
 IF p_campaign_id IS NULL OR p_work_order_id IS NULL OR p_request_id IS NULL
   OR p_os_id IS NULL OR length(btrim(p_os_id)) NOT BETWEEN 1 AND 120
   OR length(p_note)>2000
   OR p_expected_ot_revision IS NULL OR p_expected_ot_revision<1
   OR p_expected_os_revision IS NULL OR p_expected_os_revision<1 THEN
   RAISE EXCEPTION 'SGM: parametros de baixa invalidos' USING ERRCODE='22023';
 END IF;

 -- MESMA ordem de bloqueios do apontamento de execucao: OT primeiro.
 SELECT * INTO v_ot FROM public.sgm_work_orders
  WHERE campaign_id=p_campaign_id AND id=p_work_order_id FOR UPDATE;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'SGM: OT inexistente' USING ERRCODE='23503';
 END IF;
 IF NOT EXISTS (
   SELECT 1 FROM public.sgm_work_order_orders l
   WHERE l.campaign_id=p_campaign_id AND l.work_order_id=p_work_order_id
     AND l.os_id=p_os_id
 ) THEN
   RAISE EXCEPTION 'SGM: OS nao vinculada a esta OT' USING ERRCODE='23503';
 END IF;
 SELECT r.* INTO v_route FROM public.sgm_route_items ri
 JOIN public.sgm_routes r ON r.campaign_id=ri.campaign_id AND r.id=ri.route_id
 WHERE ri.campaign_id=p_campaign_id AND ri.work_order_id=p_work_order_id;
 IF NOT FOUND OR NOT sgm_internal.route_released(v_route.review, p_campaign_id) THEN
   RAISE EXCEPTION 'SGM: baixa exige roteiro aprovado' USING ERRCODE='23514';
 END IF;
 IF sgm_internal.earliest_work_day(p_campaign_id, v_route.planned_for)>current_date THEN
   RAISE EXCEPTION 'SGM: roteiro futuro nao permite baixa' USING ERRCODE='23514';
 END IF;
 IF v_role<>'gestor' AND NOT EXISTS (
   SELECT 1 FROM public.sgm_operational_scopes s
   WHERE s.campaign_id=p_campaign_id AND s.user_id=v_actor
     AND s.team=v_route.team AND s.office=v_route.office AND s.active IS TRUE
     AND v_route.planned_for BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
     AND current_date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
 ) THEN
   RAISE EXCEPTION 'SGM: baixa fora do escopo operacional' USING ERRCODE='42501';
 END IF;

 -- Verificar repeticao autorizada ANTES da revisao. Nunca gera nova auditoria.
 SELECT * INTO v_duplicate FROM public.sgm_operational_events e
 WHERE e.campaign_id=p_campaign_id AND e.entity_kind='OS'
   AND e.action='encerrar_os' AND e.after_state->>'request_id'=p_request_id::text;
 IF FOUND THEN
   IF v_duplicate.actor_user_id IS DISTINCT FROM v_actor
      OR v_duplicate.entity_key IS DISTINCT FROM p_os_id
      OR v_duplicate.after_state->>'work_order_id' IS DISTINCT FROM p_work_order_id::text
      OR v_duplicate.after_state->>'note' IS DISTINCT FROM v_note
      OR (v_duplicate.before_state->>'ot_revision')::bigint IS DISTINCT FROM p_expected_ot_revision
      OR (v_duplicate.before_state->>'os_revision')::bigint IS DISTINCT FROM p_expected_os_revision THEN
     RAISE EXCEPTION 'SGM: request_id reutilizado com conteudo divergente'
       USING ERRCODE='23505';
   END IF;
   RETURN jsonb_build_object('changed',false,'os_id',p_os_id,
     'work_order_id',p_work_order_id,'closed',true,
     'ot_state',v_duplicate.after_state->>'ot_state',
     'ot_revision',(v_duplicate.after_state->>'ot_revision')::bigint,
     'os_revision',(v_duplicate.after_state->>'os_revision')::bigint,
     'closed_at',v_duplicate.after_state->>'closed_at');
 END IF;

 IF v_ot.state IN ('concluida','cancelada') THEN
   RAISE EXCEPTION 'SGM: OT encerrada nao pode receber baixa' USING ERRCODE='23514';
 END IF;
 IF v_ot.revision<>p_expected_ot_revision THEN
   RAISE EXCEPTION 'SGM: revisao da OT desatualizada' USING ERRCODE='40001';
 END IF;
 SELECT * INTO v_os FROM public.sgm_order_progress
  WHERE campaign_id=p_campaign_id AND os_id=p_os_id FOR UPDATE;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'SGM: OS ainda sem apontamento de execucao'
     USING ERRCODE='23514';
 END IF;
 IF v_os.state='concluida' THEN
   RAISE EXCEPTION 'SGM: OS ja encerrada' USING ERRCODE='23514';
 END IF;
 IF v_os.revision<>p_expected_os_revision THEN
   RAISE EXCEPTION 'SGM: revisao da OS desatualizada' USING ERRCODE='40001';
 END IF;
 SELECT * INTO v_last FROM public.sgm_execution_entries e
 WHERE e.campaign_id=p_campaign_id AND e.work_order_id=p_work_order_id
   AND e.os_id=p_os_id ORDER BY e.recorded_at DESC,e.id DESC LIMIT 1;
 IF NOT FOUND OR v_last.outcome<>'concluida' THEN
   RAISE EXCEPTION 'SGM: ultima execucao deve estar marcada como atendimento realizado'
     USING ERRCODE='23514';
 END IF;

 UPDATE public.sgm_order_progress
 SET state='concluida',note=v_note,closed_by=v_actor,closed_at=now(),
     updated_by=v_actor,updated_at=now(),revision=revision+1
 WHERE campaign_id=p_campaign_id AND os_id=p_os_id
 RETURNING revision,closed_at INTO v_new_os_revision,v_closed_at;

 -- Uma OT com varias OS permanece em execucao ate a ultima OS receber baixa.
 v_new_ot_state:=CASE WHEN NOT EXISTS (
   SELECT 1 FROM public.sgm_work_order_orders l
   LEFT JOIN public.sgm_order_progress p
     ON p.campaign_id=l.campaign_id AND p.os_id=l.os_id
   WHERE l.campaign_id=p_campaign_id AND l.work_order_id=p_work_order_id
     AND p.state IS DISTINCT FROM 'concluida'
 ) THEN 'concluida' ELSE 'em_execucao' END;
 UPDATE public.sgm_work_orders SET state=v_new_ot_state,revision=revision+1,updated_at=now()
 WHERE campaign_id=p_campaign_id AND id=p_work_order_id
 RETURNING revision INTO v_new_ot_revision;

 INSERT INTO public.sgm_operational_events
 (campaign_id,entity_kind,entity_key,action,before_state,after_state,actor_user_id)
 VALUES (p_campaign_id,'OS',p_os_id,'encerrar_os',
   jsonb_build_object('state',v_os.state,'ot_revision',v_ot.revision,
     'os_revision',v_os.revision,'last_execution_id',v_last.id),
   jsonb_build_object('state','concluida','work_order_id',p_work_order_id,
     'note',v_note,'request_id',p_request_id,'closed_at',v_closed_at,
     'os_revision',v_new_os_revision,'ot_revision',v_new_ot_revision,
     'ot_state',v_new_ot_state),v_actor);
 RETURN jsonb_build_object('changed',true,'os_id',p_os_id,
   'work_order_id',p_work_order_id,'closed',true,'closed_at',v_closed_at,
   'os_revision',v_new_os_revision,'ot_revision',v_new_ot_revision,
   'ot_state',v_new_ot_state);
END;
$function$;

CREATE OR REPLACE FUNCTION sgm_internal.complete_os_batch(p_campaign_id uuid, p_work_order_id uuid, p_items jsonb, p_work_day date, p_outcome text, p_note text, p_hours numeric, p_responsible text, p_expected_ot_revision bigint, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_role text;
  v_note text := nullif(btrim(p_note),'');
  v_responsible text := nullif(btrim(p_responsible),'');
  v_payload jsonb;
  v_previous public.sgm_operational_events%ROWTYPE;
  v_route public.sgm_routes%ROWTYPE;
  v_revision bigint;
  v_os_revision bigint;
  v_item record;
  v_entry jsonb;
  v_closed jsonb;
  v_result jsonb;
BEGIN
  SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id=v_actor AND active;
  IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado')
     OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' THEN
    RAISE EXCEPTION 'SGM: perfil sem autorizacao operacional' USING ERRCODE='42501';
  END IF;
  IF p_campaign_id IS NULL OR p_work_order_id IS NULL OR p_request_id IS NULL
     OR p_work_day IS NULL OR p_expected_ot_revision IS NULL OR p_expected_ot_revision<1
     OR p_outcome IS NULL OR p_outcome NOT IN
        ('concluida','nao_executada','nao_localizada','cancelamento_solicitado')
     OR (p_outcome<>'concluida' AND v_note IS NULL)
     OR length(p_note)>2000 OR length(p_responsible)>200
     OR (p_hours IS NOT NULL AND p_hours NOT BETWEEN 0 AND 100000)
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'SGM: parametros de lote invalidos' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 500 OR EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_items) AS i(os_id text, os_revision bigint)
    WHERE i.os_id IS NULL OR length(btrim(i.os_id)) NOT BETWEEN 1 AND 120
       OR i.os_revision IS NULL OR i.os_revision<0
  ) OR jsonb_array_length(p_items) <> (
    SELECT count(DISTINCT i.os_id) FROM jsonb_to_recordset(p_items) AS i(os_id text)
  ) THEN
    RAISE EXCEPTION 'SGM: selecao de OS invalida ou duplicada' USING ERRCODE='22023';
  END IF;

  -- A mesma ordem de bloqueios das RPCs individuais evita intercalar uma baixa com o lote.
  SELECT revision INTO v_revision FROM public.sgm_work_orders
    WHERE campaign_id=p_campaign_id AND id=p_work_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SGM: OT inexistente' USING ERRCODE='23503';
  END IF;
  SELECT r.* INTO v_route FROM public.sgm_route_items ri
  JOIN public.sgm_routes r ON r.campaign_id=ri.campaign_id AND r.id=ri.route_id
  WHERE ri.campaign_id=p_campaign_id AND ri.work_order_id=p_work_order_id;
  IF NOT FOUND OR NOT sgm_internal.route_released(v_route.review, p_campaign_id) OR sgm_internal.earliest_work_day(p_campaign_id, v_route.planned_for)>current_date THEN
    RAISE EXCEPTION 'SGM: lote exige roteiro aprovado e vigente' USING ERRCODE='23514';
  END IF;
  IF v_role<>'gestor' AND NOT EXISTS (
    SELECT 1 FROM public.sgm_operational_scopes s
    WHERE s.campaign_id=p_campaign_id AND s.user_id=v_actor AND s.active
      AND s.team=v_route.team AND s.office=v_route.office
      AND v_route.planned_for BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
      AND p_work_day BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
      AND current_date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
  ) THEN
    RAISE EXCEPTION 'SGM: lote fora do escopo operacional' USING ERRCODE='42501';
  END IF;

  v_payload := jsonb_build_object('items',p_items,'work_day',p_work_day,'outcome',p_outcome,
    'note',v_note,'hours',p_hours,'responsible',v_responsible,'ot_revision',p_expected_ot_revision);
  SELECT * INTO v_previous FROM public.sgm_operational_events
    WHERE campaign_id=p_campaign_id AND entity_kind='OT' AND action='registrar_lote_os'
      AND after_state->>'request_id'=p_request_id::text;
  IF FOUND THEN
    IF v_previous.actor_user_id IS DISTINCT FROM v_actor
       OR v_previous.entity_key IS DISTINCT FROM p_work_order_id::text
       OR v_previous.after_state->'payload' IS DISTINCT FROM v_payload THEN
      RAISE EXCEPTION 'SGM: request_id reutilizado com conteudo divergente' USING ERRCODE='23505';
    END IF;
    RETURN (v_previous.after_state->'result') || '{"changed":false}'::jsonb;
  END IF;
  IF v_revision<>p_expected_ot_revision THEN
    RAISE EXCEPTION 'SGM: revisao da OT desatualizada' USING ERRCODE='40001';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_to_recordset(p_items) AS i(os_id text, os_revision bigint)
    ORDER BY i.os_id
  LOOP
    SELECT revision INTO v_os_revision FROM public.sgm_order_progress
      WHERE campaign_id=p_campaign_id AND os_id=v_item.os_id FOR UPDATE;
    IF coalesce(v_os_revision,0)<>v_item.os_revision THEN
      RAISE EXCEPTION 'SGM: revisao da OS desatualizada' USING ERRCODE='40001';
    END IF;
    v_entry := sgm_internal.record_execution(p_campaign_id,p_work_order_id,v_item.os_id,
      p_work_day,CASE WHEN p_outcome='concluida' THEN 'concluida' ELSE 'nao_executada' END,
      v_note,NULL,NULL,v_revision,gen_random_uuid());
    UPDATE public.sgm_execution_entries e
    SET labor_hours=coalesce(p_hours,previous.labor_hours),
        responsible_label=coalesce(v_responsible,previous.responsible_label),
        operational_situation=p_outcome
    FROM (SELECT
        (SELECT labor_hours FROM public.sgm_execution_entries
         WHERE campaign_id=p_campaign_id AND work_order_id=p_work_order_id AND os_id=v_item.os_id
           AND labor_hours IS NOT NULL ORDER BY id DESC LIMIT 1) AS labor_hours,
        (SELECT responsible_label FROM public.sgm_execution_entries
         WHERE campaign_id=p_campaign_id AND work_order_id=p_work_order_id AND os_id=v_item.os_id
           AND responsible_label IS NOT NULL ORDER BY id DESC LIMIT 1) AS responsible_label
    ) previous
    WHERE e.id=(v_entry->>'entry_id')::bigint;
    v_revision := (v_entry->>'work_order_revision')::bigint;
    IF p_outcome='concluida' THEN
      v_closed := sgm_internal.close_os(p_campaign_id,p_work_order_id,v_item.os_id,v_note,
        v_revision,coalesce(v_os_revision,0)+1,gen_random_uuid());
      v_revision := (v_closed->>'ot_revision')::bigint;
    END IF;
  END LOOP;
  v_result := jsonb_build_object('changed',true,'work_order_id',p_work_order_id,
    'count',jsonb_array_length(p_items),'outcome',p_outcome,'ot_revision',v_revision);
  INSERT INTO public.sgm_operational_events
    (campaign_id,entity_kind,entity_key,action,before_state,after_state,actor_user_id)
  VALUES (p_campaign_id,'OT',p_work_order_id::text,'registrar_lote_os',
    jsonb_build_object('ot_revision',p_expected_ot_revision),
    jsonb_build_object('request_id',p_request_id,'payload',v_payload,'result',v_result),v_actor);
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION sgm_internal.record_execution(p_campaign_id uuid, p_work_order_id uuid, p_os_id text, p_work_day date, p_outcome text, p_note text, p_started_at time without time zone, p_ended_at time without time zone, p_expected_revision bigint, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_ot public.sgm_work_orders%ROWTYPE;
    v_route public.sgm_routes%ROWTYPE;
    v_existing public.sgm_execution_entries%ROWTYPE;
    v_state text;
    v_old_state text;
    v_progress_revision bigint;
    v_entry_id bigint;
    v_ot_revision bigint;
    v_note text := NULLIF(btrim(p_note), '');
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao obrigatoria' USING ERRCODE='42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles
      WHERE user_id=v_actor AND active IS TRUE;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado') THEN
        RAISE EXCEPTION 'SGM: perfil sem permissao para apontar execucao' USING ERRCODE='42501';
    END IF;
    IF p_campaign_id IS NULL OR p_work_order_id IS NULL OR p_request_id IS NULL
       OR p_os_id IS NULL OR length(btrim(p_os_id)) NOT BETWEEN 1 AND 120
       OR p_work_day IS NULL OR p_outcome IS NULL
       OR p_outcome NOT IN ('visita','parcial','concluida','nao_executada')
       OR p_expected_revision IS NULL OR p_expected_revision < 1
       OR length(coalesce(p_note,'')) > 2000
       OR (p_outcome IN ('parcial','nao_executada') AND v_note IS NULL)
       OR (p_ended_at IS NOT NULL AND p_started_at IS NULL)
       OR (p_started_at IS NOT NULL AND p_ended_at IS NOT NULL
           AND p_started_at >= p_ended_at) THEN
        RAISE EXCEPTION 'SGM: parametros de apontamento invalidos' USING ERRCODE='22023';
    END IF;
    IF p_work_day > current_date THEN
        RAISE EXCEPTION 'SGM: nao registrar execucao em data futura' USING ERRCODE='23514';
    END IF;

    -- OT bloqueada para serializar apontamentos e revisoes concorrentes.
    SELECT * INTO v_ot FROM public.sgm_work_orders
       WHERE campaign_id=p_campaign_id AND id=p_work_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SGM: OT nao encontrada' USING ERRCODE='23503';
    END IF;
    IF v_ot.state IN ('concluida','cancelada') THEN
        RAISE EXCEPTION 'SGM: OT encerrada nao recebe apontamentos' USING ERRCODE='23514';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.sgm_work_order_orders l
        WHERE l.campaign_id=p_campaign_id AND l.os_id=p_os_id
          AND l.work_order_id=p_work_order_id
    ) THEN
        RAISE EXCEPTION 'SGM: OS nao esta vinculada a esta OT' USING ERRCODE='23503';
    END IF;
    SELECT r.* INTO v_route FROM public.sgm_route_items ri
    JOIN public.sgm_routes r
      ON r.campaign_id=ri.campaign_id AND r.id=ri.route_id
    WHERE ri.campaign_id=p_campaign_id AND ri.work_order_id=p_work_order_id;
    IF NOT FOUND OR NOT sgm_internal.route_released(v_route.review, p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: execucao exige roteiro aprovado' USING ERRCODE='23514';
    END IF;
    -- Registro posterior e permitido, mas somente dentro da janela definida.
    IF p_work_day < sgm_internal.earliest_work_day(p_campaign_id, v_route.planned_for)
       OR p_work_day > v_route.planned_for + 30 THEN
        RAISE EXCEPTION 'SGM: data de apontamento fora da janela de atendimento'
            USING ERRCODE='23514';
    END IF;
    IF v_role <> 'gestor' AND NOT EXISTS (
        SELECT 1 FROM public.sgm_operational_scopes s
        WHERE s.campaign_id=p_campaign_id AND s.user_id=v_actor
          AND s.team=v_route.team AND s.office=v_route.office AND s.active IS TRUE
          AND v_route.planned_for BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
          AND p_work_day BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
    ) THEN
        RAISE EXCEPTION 'SGM: roteiro ou data fora do seu escopo operacional'
            USING ERRCODE='42501';
    END IF;

    -- Retry identico: devolve o apontamento ja gravado, sem novo evento.
    -- A verificacao de identidade/escopo acima ocorre ANTES da idempotencia.
    SELECT * INTO v_existing FROM public.sgm_execution_entries
     WHERE campaign_id=p_campaign_id AND request_id=p_request_id;
    IF FOUND THEN
        IF v_existing.recorded_by IS DISTINCT FROM v_actor
           OR v_existing.work_order_id IS DISTINCT FROM p_work_order_id
           OR v_existing.os_id IS DISTINCT FROM p_os_id
           OR v_existing.work_day IS DISTINCT FROM p_work_day
           OR v_existing.outcome IS DISTINCT FROM p_outcome
           OR v_existing.note IS DISTINCT FROM v_note
           OR v_existing.started_at IS DISTINCT FROM p_started_at
           OR v_existing.ended_at IS DISTINCT FROM p_ended_at THEN
            RAISE EXCEPTION 'SGM: identificador de requisicao reutilizado com dados diferentes'
                USING ERRCODE='23505';
        END IF;
        RETURN jsonb_build_object('entry_id',v_existing.id,
            'work_order_id',p_work_order_id,'os_id',p_os_id,
            'outcome',p_outcome,'changed',false,'work_order_revision',v_ot.revision,
            'os_closed',false);
    END IF;
    IF v_ot.revision <> p_expected_revision THEN
        RAISE EXCEPTION 'SGM: revisao de OT desatualizada' USING ERRCODE='40001';
    END IF;

    SELECT state INTO v_old_state FROM public.sgm_order_progress
      WHERE campaign_id=p_campaign_id AND os_id=p_os_id FOR UPDATE;
    IF v_old_state='concluida' THEN
        RAISE EXCEPTION 'SGM: OS ja encerrada nao recebe apontamento' USING ERRCODE='23514';
    END IF;
    -- 'concluida' aqui identifica resultado do ATENDIMENTO, nao baixa da OS.
    v_state := CASE WHEN p_outcome='nao_executada' THEN 'nao_executada'
                    ELSE 'em_execucao' END;

    INSERT INTO public.sgm_execution_entries
      (campaign_id,work_order_id,os_id,work_day,started_at,ended_at,
       outcome,note,recorded_by,request_id)
    VALUES (p_campaign_id,p_work_order_id,p_os_id,p_work_day,
      p_started_at,p_ended_at,p_outcome,v_note,v_actor,p_request_id)
    RETURNING id INTO v_entry_id;

    INSERT INTO public.sgm_order_progress
      (campaign_id,os_id,state,note,updated_by)
    VALUES (p_campaign_id,p_os_id,v_state,v_note,v_actor)
    ON CONFLICT (campaign_id,os_id) DO UPDATE SET
        state=excluded.state,note=excluded.note,updated_by=excluded.updated_by,
        updated_at=now(),revision=public.sgm_order_progress.revision+1;

    UPDATE public.sgm_work_orders
      SET state='em_execucao',revision=revision+1,updated_at=now()
      WHERE campaign_id=p_campaign_id AND id=p_work_order_id
      RETURNING revision INTO v_ot_revision;

    INSERT INTO public.sgm_operational_events
      (campaign_id,entity_kind,entity_key,action,before_state,after_state,actor_user_id)
    VALUES (p_campaign_id,'EXECUCAO',v_entry_id::text,'registrar_apontamento',
      jsonb_build_object('os_state',v_old_state,'work_order_revision',v_ot.revision),
      jsonb_build_object('work_order_id',p_work_order_id,'os_id',p_os_id,
        'work_day',p_work_day,'outcome',p_outcome,'os_state',v_state,
        'entry_id',v_entry_id,'request_id',p_request_id,
        'work_order_revision',v_ot_revision,'os_closed',false),v_actor);

    RETURN jsonb_build_object('entry_id',v_entry_id,
      'work_order_id',p_work_order_id,'os_id',p_os_id,
      'outcome',p_outcome,'changed',true,
      'work_order_revision',v_ot_revision,'os_closed',false);
END;
$function$;

CREATE OR REPLACE FUNCTION sgm_internal.list_execution_targets(p_campaign_id uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_role text;
  v_result jsonb;
BEGIN
  IF v_actor IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' THEN
    RAISE EXCEPTION 'SGM: autenticacao obrigatoria' USING ERRCODE='42501';
  END IF;
  SELECT role INTO v_role FROM public.sgm_profiles
   WHERE user_id=v_actor AND active IS TRUE;
  IF v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') OR v_role IS NULL THEN
    RAISE EXCEPTION 'SGM: usuario sem escopo de execucao' USING ERRCODE='42501';
  END IF;
  IF p_campaign_id IS NULL OR p_from IS NULL OR p_to IS NULL
     OR p_from > p_to OR p_to > p_from + 30 THEN
    RAISE EXCEPTION 'SGM: periodo de consulta invalido (maximo 31 dias)'
      USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sgm_campaigns WHERE id=p_campaign_id) THEN
    RAISE EXCEPTION 'SGM: campanha nao encontrada' USING ERRCODE='23503';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
     'route_id',r.id, 'day',r.planned_for,
     'team',r.team, 'office',r.office,
     'work_order_id',wo.id,'revision',wo.revision,
     'title',wo.title,'location',wo.location_label,
     'os_id',l.os_id,'os_state',coalesce(p.state,'pendente'),
     'os_revision',coalesce(p.revision,0),
     'last_outcome',e.outcome,'last_work_day',e.work_day,
     'last_recorded_at',e.recorded_at, 'last_note',e.note, 'last_hours',e.labor_hours,
     'last_responsible',e.responsible_label, 'last_situation',e.operational_situation
  ) ORDER BY r.planned_for,r.team,r.office,ri.sequence,l.os_id),'[]'::jsonb)
  INTO v_result
  FROM public.sgm_routes r
  JOIN public.sgm_route_items ri
    ON ri.campaign_id=r.campaign_id AND ri.route_id=r.id
  JOIN public.sgm_work_orders wo
    ON wo.campaign_id=ri.campaign_id AND wo.id=ri.work_order_id
  JOIN public.sgm_work_order_orders l
    ON l.campaign_id=wo.campaign_id AND l.work_order_id=wo.id
  LEFT JOIN public.sgm_order_progress p
    ON p.campaign_id=l.campaign_id AND p.os_id=l.os_id
  LEFT JOIN LATERAL (
    SELECT ex.outcome,ex.work_day,ex.recorded_at,ex.note,ex.labor_hours,ex.responsible_label,ex.operational_situation
    FROM public.sgm_execution_entries ex
    WHERE ex.campaign_id=l.campaign_id AND ex.os_id=l.os_id
    ORDER BY ex.recorded_at DESC,ex.id DESC LIMIT 1
  ) e ON true
  WHERE r.campaign_id=p_campaign_id AND sgm_internal.route_released(r.review, r.campaign_id)
    AND r.planned_for BETWEEN p_from AND p_to
    AND (v_role='gestor' OR EXISTS (
       SELECT 1 FROM public.sgm_operational_scopes s
       WHERE s.campaign_id=r.campaign_id AND s.user_id=v_actor
         AND s.team=r.team AND s.office=r.office AND s.active IS TRUE AND (v_role<>'secretaria_os' OR current_date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date))
         AND r.planned_for BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
    ));
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION sgm_internal.field_list(p_campaign_code text, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
               FROM public.sgm_routes r WHERE r.campaign_id = v_c AND sgm_internal.route_released(r.review, r.campaign_id)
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
       WHERE r.campaign_id = v_c AND sgm_internal.route_released(r.review, r.campaign_id) AND r.planned_for BETWEEN p_from AND p_to
         AND wo.state <> 'cancelada' AND coalesce(p.state, 'pendente') <> 'concluida'
         AND sgm_internal.in_scope(v_c, v_actor, v_role, r.team, r.office)));
END $function$;

CREATE OR REPLACE FUNCTION sgm_internal.field_report(p_campaign_code text, p_work_order_id uuid, p_os_id text, p_kind text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    IF NOT FOUND OR NOT sgm_internal.route_released(v_route.review, v_c) THEN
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
END $function$;

CREATE OR REPLACE FUNCTION sgm_internal.transition_ot(p_campaign_id uuid, p_work_order_id uuid, p_action text, p_label text, p_reference text, p_expected_revision bigint, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_role text;
  v_ot public.sgm_work_orders%ROWTYPE;
  v_route public.sgm_routes%ROWTYPE;
  v_duplicate public.sgm_operational_events%ROWTYPE;
  v_label text := nullif(btrim(p_label),'');
  v_reference text := nullif(btrim(p_reference),'');
  v_before jsonb;
  v_after jsonb;
  v_payload jsonb;
  v_result jsonb;
BEGIN
  SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id=v_actor AND active;
  IF v_role IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false')<>'false' THEN
    RAISE EXCEPTION 'SGM: perfil ativo autenticado exigido' USING ERRCODE='42501';
  END IF;
  IF p_campaign_id IS NULL OR p_work_order_id IS NULL OR p_request_id IS NULL
     OR p_expected_revision IS NULL OR p_expected_revision<1
     OR p_action IS NULL OR p_action NOT IN
       ('conferir_ot','desfazer_conferencia_ot','finalizar_ot','desfazer_finalizacao_ot')
     OR length(p_label)>150 OR length(p_reference)>120
     OR (p_action IN ('conferir_ot','finalizar_ot') AND v_label IS NULL)
     OR ((p_action='finalizar_ot') IS DISTINCT FROM (v_reference IS NOT NULL))
     OR (p_action IN ('desfazer_conferencia_ot','desfazer_finalizacao_ot') AND v_label IS NOT NULL) THEN
    RAISE EXCEPTION 'SGM: parametros da transicao invalidos' USING ERRCODE='22023';
  END IF;
  IF (p_action IN ('conferir_ot','desfazer_conferencia_ot') AND v_role NOT IN ('gestor','supervisor'))
     OR (p_action IN ('finalizar_ot','desfazer_finalizacao_ot') AND v_role NOT IN ('gestor','secretaria_os')) THEN
    RAISE EXCEPTION 'SGM: perfil sem permissao para esta etapa' USING ERRCODE='42501';
  END IF;

  SELECT * INTO v_ot FROM public.sgm_work_orders
    WHERE campaign_id=p_campaign_id AND id=p_work_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SGM: OT inexistente' USING ERRCODE='23503'; END IF;
  SELECT r.* INTO v_route FROM public.sgm_route_items ri
    JOIN public.sgm_routes r ON r.campaign_id=ri.campaign_id AND r.id=ri.route_id
    WHERE ri.campaign_id=p_campaign_id AND ri.work_order_id=p_work_order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'SGM: OT sem roteiro' USING ERRCODE='23514'; END IF;
  IF v_role<>'gestor' AND NOT EXISTS (
    SELECT 1 FROM public.sgm_operational_scopes s
    WHERE s.campaign_id=p_campaign_id AND s.user_id=v_actor AND s.active
      AND s.team=v_route.team AND s.office=v_route.office
      AND v_route.planned_for BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
      AND current_date BETWEEN s.valid_from AND coalesce(s.valid_to,'infinity'::date)
  ) THEN RAISE EXCEPTION 'SGM: OT fora do escopo' USING ERRCODE='42501'; END IF;

  v_payload := jsonb_build_object('label',v_label,'reference',v_reference,'revision',p_expected_revision);
  SELECT * INTO v_duplicate FROM public.sgm_operational_events
    WHERE campaign_id=p_campaign_id AND entity_kind='OT'
      AND action IN ('conferir_ot','desfazer_conferencia_ot','finalizar_ot','desfazer_finalizacao_ot')
      AND after_state->>'request_id'=p_request_id::text;
  IF FOUND THEN
    IF v_duplicate.actor_user_id IS DISTINCT FROM v_actor
       OR v_duplicate.entity_key IS DISTINCT FROM p_work_order_id::text
       OR v_duplicate.action IS DISTINCT FROM p_action
       OR v_duplicate.after_state->'payload' IS DISTINCT FROM v_payload THEN
      RAISE EXCEPTION 'SGM: request_id reutilizado com conteudo divergente' USING ERRCODE='23505';
    END IF;
    RETURN (v_duplicate.after_state->'result') || '{"changed":false}'::jsonb;
  END IF;
  IF v_ot.revision<>p_expected_revision THEN
    RAISE EXCEPTION 'SGM: revisao da OT desatualizada' USING ERRCODE='40001';
  END IF;
  IF NOT sgm_internal.route_released(v_route.review, p_campaign_id) OR sgm_internal.earliest_work_day(p_campaign_id, v_route.planned_for)>current_date OR v_ot.state<>'concluida'
     OR NOT EXISTS (SELECT 1 FROM public.sgm_work_order_orders
       WHERE campaign_id=p_campaign_id AND work_order_id=p_work_order_id)
     OR EXISTS (
       SELECT 1 FROM public.sgm_work_order_orders l
       LEFT JOIN public.sgm_order_progress p ON p.campaign_id=l.campaign_id AND p.os_id=l.os_id
       WHERE l.campaign_id=p_campaign_id AND l.work_order_id=p_work_order_id
         AND p.state IS DISTINCT FROM 'concluida'
     ) THEN RAISE EXCEPTION 'SGM: OT exige roteiro aprovado e todas as OS concluidas' USING ERRCODE='23514'; END IF;

  v_before := jsonb_build_object('revision',v_ot.revision,'checked_by',v_ot.checked_by,
    'checked_at',v_ot.checked_at,'checked_label',v_ot.checked_label,
    'finalized_by',v_ot.finalized_by,'finalized_at',v_ot.finalized_at,
    'finalized_label',v_ot.finalized_label,'final_reference',v_ot.final_reference);
  CASE p_action
    WHEN 'conferir_ot' THEN
      IF v_ot.checked_at IS NOT NULL THEN
        RAISE EXCEPTION 'SGM: OT ja conferida' USING ERRCODE='23514';
      END IF;
      v_ot.checked_by:=v_actor; v_ot.checked_at:=clock_timestamp(); v_ot.checked_label:=v_label;
    WHEN 'desfazer_conferencia_ot' THEN
      IF v_ot.checked_at IS NULL OR v_ot.finalized_at IS NOT NULL THEN
        RAISE EXCEPTION 'SGM: desfaca a finalizacao antes da conferencia' USING ERRCODE='23514';
      END IF;
      v_ot.checked_by:=NULL; v_ot.checked_at:=NULL; v_ot.checked_label:=NULL;
    WHEN 'finalizar_ot' THEN
      IF v_ot.checked_at IS NULL OR v_ot.finalized_at IS NOT NULL THEN
        RAISE EXCEPTION 'SGM: OT deve estar conferida e aguardar finalizacao' USING ERRCODE='23514';
      END IF;
      v_ot.finalized_by:=v_actor; v_ot.finalized_at:=clock_timestamp();
      v_ot.finalized_label:=v_label; v_ot.final_reference:=v_reference;
    WHEN 'desfazer_finalizacao_ot' THEN
      IF v_ot.finalized_at IS NULL THEN
        RAISE EXCEPTION 'SGM: OT ainda nao finalizada' USING ERRCODE='23514';
      END IF;
      v_ot.finalized_by:=NULL; v_ot.finalized_at:=NULL;
      v_ot.finalized_label:=NULL; v_ot.final_reference:=NULL;
  END CASE;
  UPDATE public.sgm_work_orders SET checked_by=v_ot.checked_by,checked_at=v_ot.checked_at,
    checked_label=v_ot.checked_label,finalized_by=v_ot.finalized_by,finalized_at=v_ot.finalized_at,
    finalized_label=v_ot.finalized_label,final_reference=v_ot.final_reference,
    revision=revision+1,updated_at=clock_timestamp()
    WHERE campaign_id=p_campaign_id AND id=p_work_order_id RETURNING revision INTO v_ot.revision;
  v_after := jsonb_build_object('revision',v_ot.revision,'checked_by',v_ot.checked_by,
    'checked_at',v_ot.checked_at,'checked_label',v_ot.checked_label,
    'finalized_by',v_ot.finalized_by,'finalized_at',v_ot.finalized_at,
    'finalized_label',v_ot.finalized_label,'final_reference',v_ot.final_reference);
  v_result := jsonb_build_object('changed',true,'work_order_id',p_work_order_id,
    'action',p_action,'revision',v_ot.revision);
  INSERT INTO public.sgm_operational_events
    (campaign_id,entity_kind,entity_key,action,before_state,after_state,actor_user_id)
    VALUES(p_campaign_id,'OT',p_work_order_id::text,p_action,v_before,
      v_after || jsonb_build_object('request_id',p_request_id,'payload',v_payload,'result',v_result),v_actor);
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION sgm_internal.read_campaign_settings(p_campaign_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_row public.sgm_campaign_settings%ROWTYPE;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL OR coalesce(auth.jwt() ->> 'is_anonymous','false') <> 'false' THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada' USING ERRCODE = '42501';
    END IF;
    SELECT role INTO v_role FROM public.sgm_profiles
     WHERE user_id = v_actor AND active IS TRUE;
    IF v_role IS NULL THEN
        RAISE EXCEPTION 'SGM: perfil ativo nao encontrado' USING ERRCODE = '42501';
    END IF;
    IF p_campaign_id IS NULL OR NOT EXISTS
       (SELECT 1 FROM public.sgm_campaigns WHERE id = p_campaign_id) THEN
        RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '23503';
    END IF;
    SELECT * INTO v_row FROM public.sgm_campaign_settings
     WHERE campaign_id = p_campaign_id;
    RETURN jsonb_build_object(
        'campaign_id', p_campaign_id,
        'service_start', v_row.service_start,
        'start_confirmed', coalesce(v_row.start_confirmed, false),
        'revision', coalesce(v_row.revision, 0),
        'updated_at', v_row.updated_at,
        'can_edit', v_role = 'gestor',
        'approval_required', coalesce(v_row.route_approval_required, true));
END;
$function$;

COMMIT;
