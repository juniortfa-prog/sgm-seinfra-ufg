-- SGM V55.104 — Melhorias da reunião de 17/12/2026.
-- 0) O apontamento deixa de exigir o vínculo atual (o histórico fica nos eventos).
-- 1) Observação da OS no Banco de OS (tabela sgm_os_observacoes, uma por OS, a mais recente vale).
-- 2) Campo: "Não consegui" tira a OS da OT e devolve ao Banco de OS com o motivo.
--    A OT que fica sem nenhuma OS é cancelada (decisão do gestor).
-- 3) Nova OS: listar as OT abertas do mesmo prédio/oficina/equipe e decidir o destino:
--    incluir numa delas ou ir para o Banco de OS com a observação "OS nova" (e o dia a planejar).
BEGIN;

-- 0) Histórico de vínculo: o apontamento de execução continua preso à OS e à OT (FKs próprias,
--    que já existem), mas não mais ao vínculo atual. Assim uma OS com apontamento ("Não consegui")
--    pode sair da OT e voltar ao Banco de OS; a saída fica registrada em sgm_operational_events.
ALTER TABLE public.sgm_execution_entries DROP CONSTRAINT IF EXISTS sgm_execution_entries_os_ot_link_fk;

CREATE TABLE IF NOT EXISTS public.sgm_os_observacoes (
    campaign_id uuid NOT NULL REFERENCES public.sgm_campaigns(id),
    os_id text NOT NULL,
    origem text NOT NULL CHECK (origem IN ('nao_consegui','os_nova')),
    observacao text NOT NULL CHECK (length(btrim(observacao)) BETWEEN 3 AND 600),
    planejar_para date,
    registrado_por uuid NOT NULL REFERENCES auth.users(id),
    registrado_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (campaign_id, os_id),
    FOREIGN KEY (campaign_id, os_id) REFERENCES public.sgm_orders(campaign_id, os_id)
);
ALTER TABLE public.sgm_os_observacoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sgm_os_observacoes FROM PUBLIC, anon, authenticated;

-- Tira uma OS de uma OT aberta (auditado). Se a OT ficar sem OS, cancela a OT e limpa o roteiro.
CREATE OR REPLACE FUNCTION sgm_internal.devolver_os_ao_banco(p_campaign_id uuid, p_work_order_id uuid, p_os_id text, p_motivo text, p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_ot public.sgm_work_orders%ROWTYPE; v_restantes int; v_route_id uuid; v_review text; v_cancelada boolean := false;
BEGIN
    SELECT * INTO v_ot FROM public.sgm_work_orders WHERE campaign_id = p_campaign_id AND id = p_work_order_id FOR UPDATE;
    IF NOT FOUND OR v_ot.state IN ('concluida','cancelada') THEN RETURN jsonb_build_object('devolvida', false); END IF;
    DELETE FROM public.sgm_work_order_orders WHERE campaign_id = p_campaign_id AND work_order_id = p_work_order_id AND os_id = p_os_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('devolvida', false); END IF;
    SELECT count(*) INTO v_restantes FROM public.sgm_work_order_orders WHERE campaign_id = p_campaign_id AND work_order_id = p_work_order_id;
    INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (p_campaign_id, 'VINCULO_OS_OT', p_os_id, 'desvincular_os',
        jsonb_build_object('work_order_id', p_work_order_id, 'state', v_ot.state, 'revision', v_ot.revision),
        jsonb_build_object('reason', p_motivo, 'os_restantes', v_restantes), p_actor);
    IF v_restantes = 0 THEN
        SELECT ri.route_id, r.review INTO v_route_id, v_review FROM public.sgm_route_items ri
          JOIN public.sgm_routes r ON r.campaign_id = ri.campaign_id AND r.id = ri.route_id
         WHERE ri.campaign_id = p_campaign_id AND ri.work_order_id = p_work_order_id FOR UPDATE OF ri;
        -- Roteiro aprovado (quando a aprovação é exigida) não muda: a OT só é cancelada e sai do Kanban.
        IF v_route_id IS NOT NULL AND v_review = 'aprovado' AND sgm_internal.approval_required(p_campaign_id) THEN
            v_route_id := NULL;
        END IF;
        IF v_route_id IS NOT NULL THEN
            DELETE FROM public.sgm_route_items WHERE campaign_id = p_campaign_id AND work_order_id = p_work_order_id;
            UPDATE public.sgm_routes SET revision = revision + 1, updated_at = now()
             WHERE campaign_id = p_campaign_id AND id = v_route_id RETURNING review INTO v_review;
            IF (v_review IS DISTINCT FROM 'aprovado' OR NOT sgm_internal.approval_required(p_campaign_id))
               AND NOT EXISTS (SELECT 1 FROM public.sgm_route_items WHERE campaign_id = p_campaign_id AND route_id = v_route_id) THEN
                DELETE FROM public.sgm_routes WHERE campaign_id = p_campaign_id AND id = v_route_id;
            END IF;
        END IF;
        UPDATE public.sgm_work_orders SET state = 'cancelada', revision = revision + 1, updated_at = now()
         WHERE campaign_id = p_campaign_id AND id = p_work_order_id;
        INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
        VALUES (p_campaign_id, 'OT', p_work_order_id::text, 'desfazer_ot',
            jsonb_build_object('state', v_ot.state, 'revision', v_ot.revision, 'route_id', v_route_id, 'os_ids', jsonb_build_array(p_os_id)),
            jsonb_build_object('state', 'cancelada', 'revision', v_ot.revision + 1, 'reason', 'OT esvaziada: ' || p_motivo), p_actor);
        v_cancelada := true;
    ELSE
        UPDATE public.sgm_work_orders SET revision = revision + 1, updated_at = now()
         WHERE campaign_id = p_campaign_id AND id = p_work_order_id;
    END IF;
    RETURN jsonb_build_object('devolvida', true, 'ot_cancelada', v_cancelada, 'os_restantes', v_restantes);
END $$;
REVOKE ALL ON FUNCTION sgm_internal.devolver_os_ao_banco(uuid,uuid,text,text,uuid) FROM PUBLIC, anon, authenticated;
-- Sem GRANT: só é chamada por dentro de field_report (SECURITY DEFINER); o ator vem de lá.

-- 2) Tela de campo: mesma regra da V55.50, e "Não consegui" agora devolve a OS ao Banco de OS.
CREATE OR REPLACE FUNCTION sgm_internal.field_report(p_campaign_code text, p_work_order_id uuid, p_os_id text, p_kind text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid; v_role text; v_c uuid; v_route public.sgm_routes%ROWTYPE; v_id uuid; v_at timestamptz;
    v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_ot_rev bigint; v_os_rev bigint; v_res jsonb; v_dev jsonb := NULL;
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
        RAISE EXCEPTION 'SGM: esta OS ja foi marcada' USING ERRCODE = '23505';
    END;
    INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (v_c, 'OS', p_os_id, 'relato_campo', NULL,
        jsonb_build_object('report_id', v_id, 'work_order_id', p_work_order_id, 'kind', p_kind, 'note', v_note, 'reported_at', v_at), v_actor);
    SELECT revision INTO v_ot_rev FROM public.sgm_work_orders WHERE campaign_id = v_c AND id = p_work_order_id;
    SELECT revision INTO v_os_rev FROM public.sgm_order_progress WHERE campaign_id = v_c AND os_id = p_os_id;
    PERFORM set_config('sgm.baixa_campo', to_char(transaction_timestamp(), 'YYYYMMDDHH24MISSUS'), true);
    v_res := sgm_internal.complete_os_batch(v_c, p_work_order_id,
        jsonb_build_array(jsonb_build_object('os_id', p_os_id, 'os_revision', coalesce(v_os_rev, 0))),
        sgm_internal.today_br(), CASE WHEN p_kind = 'executada' THEN 'concluida' ELSE 'nao_executada' END,
        concat_ws(' · ', v_note, 'Marcado na tela de campo'), NULL, left(sgm_internal.person_label(v_actor), 200), v_ot_rev, gen_random_uuid());
    PERFORM set_config('sgm.baixa_campo', '', true);
    UPDATE public.sgm_field_reports SET status = 'confirmado', reviewed_by = v_actor, reviewed_at = now(),
        review_note = 'Baixa direta pela tela de campo' WHERE id = v_id;
    -- V55.104: não executada volta ao Banco de OS, com o motivo como observação.
    IF p_kind = 'nao_executada' THEN
        v_dev := sgm_internal.devolver_os_ao_banco(v_c, p_work_order_id, p_os_id, 'Não consegui (campo): ' || v_note, v_actor);
        INSERT INTO public.sgm_os_observacoes(campaign_id, os_id, origem, observacao, planejar_para, registrado_por, registrado_em)
        VALUES (v_c, p_os_id, 'nao_consegui', left('Não consegui: ' || v_note || ' — ' || sgm_internal.person_label(v_actor), 600), NULL, v_actor, now())
        ON CONFLICT (campaign_id, os_id) DO UPDATE SET origem = EXCLUDED.origem, observacao = EXCLUDED.observacao,
            planejar_para = NULL, registrado_por = EXCLUDED.registrado_por, registrado_em = EXCLUDED.registrado_em;
    END IF;
    RETURN jsonb_build_object('report_id', v_id, 'status', 'confirmado', 'reported_at', v_at, 'outcome', v_res ->> 'outcome',
        'devolvida_ao_banco', coalesce((v_dev ->> 'devolvida')::boolean, false), 'ot_cancelada', coalesce((v_dev ->> 'ot_cancelada')::boolean, false));
END $function$;

-- 3) Nova OS: OT abertas do mesmo prédio, oficina e equipe.
CREATE OR REPLACE FUNCTION sgm_internal.os_nova_ots(p_campaign_id uuid, p_os_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_role text; v_o public.sgm_orders%ROWTYPE; v_team text; v_office text; v_building text;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') THEN
        RAISE EXCEPTION 'SGM: seu perfil não cadastra OS' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_o FROM public.sgm_orders WHERE campaign_id = p_campaign_id AND os_id = p_os_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: OS não encontrada' USING ERRCODE = '23503'; END IF;
    v_team := coalesce(nullif(v_o.reconciled_location ->> 'team', ''), v_o.original_os ->> 'team');
    v_office := coalesce(nullif(v_o.prepared_classification ->> 'tipo_de_oficina', ''), v_o.original_os ->> 'office');
    v_building := coalesce(nullif(v_o.reconciled_location ->> 'building', ''), v_o.original_os ->> 'building');
    RETURN (SELECT coalesce(jsonb_agg(x ORDER BY x ->> 'planned_for' NULLS LAST, x ->> 'title'), '[]'::jsonb) FROM (
        SELECT jsonb_build_object('work_order_id', wo.id, 'title', wo.title, 'location', wo.location_label, 'state', wo.state,
            'revision', wo.revision, 'planned_for', (SELECT r.planned_for FROM public.sgm_route_items ri
                JOIN public.sgm_routes r ON r.campaign_id = ri.campaign_id AND r.id = ri.route_id
               WHERE ri.campaign_id = wo.campaign_id AND ri.work_order_id = wo.id ORDER BY r.planned_for DESC LIMIT 1),
            'os_count', (SELECT count(*) FROM public.sgm_work_order_orders l WHERE l.campaign_id = wo.campaign_id AND l.work_order_id = wo.id)) x
          FROM public.sgm_work_orders wo
         WHERE wo.campaign_id = p_campaign_id AND wo.state IN ('rascunho','programada')
           AND wo.checked_at IS NULL AND wo.finalized_at IS NULL
           AND lower(btrim(wo.team)) = lower(btrim(coalesce(v_team, '')))
           AND lower(btrim(wo.office)) = lower(btrim(coalesce(v_office, '')))
           AND lower(btrim(wo.location_label)) = lower(btrim(coalesce(v_building, '')))) t);
END $$;

CREATE OR REPLACE FUNCTION sgm_internal.os_nova_destino(p_campaign_id uuid, p_os_id text, p_work_order_id uuid, p_planejar_para date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_role text; v_ok boolean; v_ot public.sgm_work_orders%ROWTYPE; v_n int; v_texto text;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor','supervisor','encarregado','secretaria_os') THEN
        RAISE EXCEPTION 'SGM: seu perfil não cadastra OS' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.sgm_order_registrations WHERE campaign_id = p_campaign_id AND os_id = p_os_id) THEN
        RAISE EXCEPTION 'SGM: só vale para OS cadastrada no SGM' USING ERRCODE = '22023';
    END IF;
    IF p_planejar_para IS NOT NULL AND (p_planejar_para < sgm_internal.today_br() OR p_planejar_para > sgm_internal.today_br() + 365) THEN
        RAISE EXCEPTION 'SGM: o dia a planejar deve ser de hoje até um ano à frente' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.sgm_work_order_orders WHERE campaign_id = p_campaign_id AND os_id = p_os_id)
       OR EXISTS (SELECT 1 FROM public.sgm_os_encerramentos WHERE campaign_id = p_campaign_id AND os_id = p_os_id)
       OR EXISTS (SELECT 1 FROM public.sgm_order_progress WHERE campaign_id = p_campaign_id AND os_id = p_os_id AND state = 'concluida') THEN
        RAISE EXCEPTION 'SGM: esta OS já está numa OT ou foi encerrada' USING ERRCODE = '23505';
    END IF;
    IF p_work_order_id IS NOT NULL THEN
        SELECT EXISTS (SELECT 1 FROM jsonb_array_elements(sgm_internal.os_nova_ots(p_campaign_id, p_os_id)) e
                        WHERE e ->> 'work_order_id' = p_work_order_id::text) INTO v_ok;
        IF NOT v_ok THEN RAISE EXCEPTION 'SGM: esta OT não está aberta para este prédio e oficina' USING ERRCODE = '23514'; END IF;
        SELECT * INTO v_ot FROM public.sgm_work_orders WHERE campaign_id = p_campaign_id AND id = p_work_order_id FOR UPDATE;
        SELECT count(*) INTO v_n FROM public.sgm_work_order_orders WHERE campaign_id = p_campaign_id AND work_order_id = p_work_order_id;
        IF v_n >= 100 THEN RAISE EXCEPTION 'SGM: limite de 100 OS por OT' USING ERRCODE = '22023'; END IF;
        INSERT INTO public.sgm_work_order_orders(campaign_id, os_id, work_order_id, linked_by) VALUES (p_campaign_id, p_os_id, p_work_order_id, v_actor);
        UPDATE public.sgm_work_orders SET revision = revision + 1, updated_at = now() WHERE campaign_id = p_campaign_id AND id = p_work_order_id;
        INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
        VALUES (p_campaign_id, 'OT', p_work_order_id::text, 'vincular_os_nova',
            jsonb_build_object('revision', v_ot.revision, 'os_count', v_n),
            jsonb_build_object('revision', v_ot.revision + 1, 'os_ids', jsonb_build_array(p_os_id), 'os_count', v_n + 1), v_actor);
        DELETE FROM public.sgm_os_observacoes WHERE campaign_id = p_campaign_id AND os_id = p_os_id;
        RETURN jsonb_build_object('destino', 'ot', 'work_order_id', p_work_order_id, 'title', v_ot.title);
    END IF;
    v_texto := 'OS nova' || CASE WHEN p_planejar_para IS NOT NULL THEN ' · planejar para ' || to_char(p_planejar_para, 'DD/MM/YYYY') ELSE '' END
        || ' — ' || sgm_internal.person_label(v_actor);
    INSERT INTO public.sgm_os_observacoes(campaign_id, os_id, origem, observacao, planejar_para, registrado_por, registrado_em)
    VALUES (p_campaign_id, p_os_id, 'os_nova', left(v_texto, 600), p_planejar_para, v_actor, now())
    ON CONFLICT (campaign_id, os_id) DO UPDATE SET origem = EXCLUDED.origem, observacao = EXCLUDED.observacao,
        planejar_para = EXCLUDED.planejar_para, registrado_por = EXCLUDED.registrado_por, registrado_em = EXCLUDED.registrado_em;
    INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (p_campaign_id, 'OS', p_os_id, 'os_nova_banco', NULL, jsonb_build_object('planejar_para', p_planejar_para), v_actor);
    RETURN jsonb_build_object('destino', 'banco', 'planejar_para', p_planejar_para);
END $$;

CREATE OR REPLACE FUNCTION public.sgm_os_nova_ots(p_campaign_id uuid, p_os_id text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.os_nova_ots(p_campaign_id, p_os_id); $$;
CREATE OR REPLACE FUNCTION public.sgm_os_nova_destino(p_campaign_id uuid, p_os_id text, p_work_order_id uuid, p_planejar_para date)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.os_nova_destino(p_campaign_id, p_os_id, p_work_order_id, p_planejar_para); $$;

-- 1) Banco de OS com a observação (mesma consulta da reprogramação, mais a observação).
create or replace function sgm_internal.read_bank_os(p_campaign_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_actor uuid; v_count integer; v_items jsonb;
begin
 v_actor:=auth.uid();
 if v_actor is null or coalesce(auth.jwt()->>'is_anonymous','false')<>'false'
    or not exists(select 1 from public.sgm_profiles p
      where p.user_id=v_actor and p.active is true) then
   raise exception 'SGM: acesso não autorizado ao Banco de OS' using errcode='42501';
 end if;
 if p_campaign_id is null or not exists(select 1 from public.sgm_campaigns c where c.id=p_campaign_id) then
   raise exception 'SGM: campanha não encontrada' using errcode='23503';
 end if;
 select count(*) into v_count from public.sgm_orders o
   left join public.sgm_order_progress pr on pr.campaign_id=o.campaign_id and pr.os_id=o.os_id
   left join public.sgm_os_encerramentos e on e.campaign_id=o.campaign_id and e.os_id=o.os_id
   where o.campaign_id=p_campaign_id and coalesce(pr.state,'pendente')<>'concluida' and e.os_id is null;
 with historicos as materialized (
   select ids.work_order_id,sgm_internal.agenda_history(p_campaign_id,ids.work_order_id) as historico
   from (select distinct wo.work_order_id from public.sgm_work_order_orders wo
         where wo.campaign_id=p_campaign_id) ids
 )
 select coalesce(jsonb_agg(jsonb_build_object(
   'os_id',o.os_id,
   'progress_state',coalesce(pr.state,'pendente'),
   'work_order_id',l.work_order_id,'work_order_state',wo.state,
   'work_order_title',wo.title,'work_order_team',wo.team,
   'work_order_office',wo.office,'work_order_location',wo.location_label,
   'linked_at',l.linked_at,
   'planned_for',ag.planned_for,
   'schedule_history',hist.historico,
   'days_late',case when ag.planned_for<sgm_internal.today_br()
     then (sgm_internal.today_br()-ag.planned_for) else 0 end,
   'observacao',obs.observacao,'observacao_origem',obs.origem,
   'observacao_em',obs.registrado_em,'planejar_para',obs.planejar_para
 ) order by o.source_position),'[]'::jsonb) into v_items
 from public.sgm_orders o
 left join public.sgm_order_progress pr on pr.campaign_id=o.campaign_id and pr.os_id=o.os_id
 left join public.sgm_os_encerramentos e on e.campaign_id=o.campaign_id and e.os_id=o.os_id
 left join public.sgm_work_order_orders l on l.campaign_id=o.campaign_id and l.os_id=o.os_id
 left join public.sgm_work_orders wo on wo.campaign_id=l.campaign_id and wo.id=l.work_order_id
 left join historicos hist on hist.work_order_id=l.work_order_id
 left join public.sgm_os_observacoes obs on obs.campaign_id=o.campaign_id and obs.os_id=o.os_id
 left join lateral (
   select r.planned_for
   from public.sgm_route_items ri
   join public.sgm_routes r on r.campaign_id=ri.campaign_id and r.id=ri.route_id
   where ri.campaign_id=l.campaign_id and ri.work_order_id=l.work_order_id
   order by r.planned_for desc limit 1
 ) ag on true
 where o.campaign_id=p_campaign_id and coalesce(pr.state,'pendente')<>'concluida' and e.os_id is null;
 return jsonb_build_object('campaign_id',p_campaign_id,'count',v_count,'items',v_items);
end
$fn$;

REVOKE ALL ON FUNCTION sgm_internal.os_nova_ots(uuid,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION sgm_internal.os_nova_destino(uuid,text,uuid,date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sgm_os_nova_ots(uuid,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sgm_os_nova_destino(uuid,text,uuid,date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.os_nova_ots(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.os_nova_destino(uuid,text,uuid,date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_os_nova_ots(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_os_nova_destino(uuid,text,uuid,date) TO authenticated;

COMMIT;

-- 7) Tela de campo: aba "Todas" mostra os serviços futuros (até 8 semanas a partir da segunda-feira).
--    Só muda o limite do período em field_list; o resto da função fica igual.
DO $campo$
DECLARE v_def text := pg_get_functiondef('sgm_internal.field_list(text,date,date)'::regprocedure);
BEGIN
    IF position('p_to > p_from + 13' IN v_def) = 0 THEN
        RAISE EXCEPTION 'SGM V55.104: field_list não está na versão esperada';
    END IF;
    v_def := replace(v_def, 'p_to > p_from + 13', 'p_to > p_from + 55');
    v_def := replace(v_def, 'periodo invalido (maximo 14 dias)', 'periodo invalido (maximo 8 semanas)');
    EXECUTE v_def;
END $campo$;
