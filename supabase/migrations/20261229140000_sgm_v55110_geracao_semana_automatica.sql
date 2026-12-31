-- SGM V55.110 — Geração automática da programação da semana (toda segunda-feira, 04:00 de Brasília).
-- Roda no próprio banco (pg_cron), sem depender de computador ligado.
--   1) Capacidade (frentes) por equipe e oficina em tabela própria, editável pelo Gestor no SGM.
--   2) sgm_internal.gerar_semana_automatica: completa a semana (segunda a sexta, sem feriados nacionais)
--      com OT já existentes em "A programar" e com OT novas das OS do Banco de OS, na ordem
--      1º Centros de Aulas/CEU, 2º emergências, 3º GUT, respeitando a capacidade:
--        * demais oficinas: uma OT por frente por dia;
--        * refrigeração: até 8 h por frente/dia (corretiva 4 h, preventiva 2 h).
--      Mantém o que já está programado. Usa as mesmas funções do Kanban (validações e auditoria),
--      em nome do Gestor responsável.
--   3) Relatório de cada execução (por equipe e oficina), lido pelo SGM e por quem acompanha.

-- 1) Capacidade -------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sgm_capacidade_frentes (
    campaign_id uuid NOT NULL REFERENCES public.sgm_campaigns(id) ON DELETE CASCADE,
    team text NOT NULL CHECK (team IN ('Equipe 1', 'Equipe 2')),
    office text NOT NULL CHECK (length(btrim(office)) BETWEEN 1 AND 100),
    frentes integer NOT NULL CHECK (frentes BETWEEN 0 AND 30),
    atualizado_por uuid REFERENCES auth.users(id),
    atualizado_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (campaign_id, team, office)
);
ALTER TABLE public.sgm_capacidade_frentes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sgm_capacidade_frentes FROM PUBLIC, anon, authenticated;

-- Preenche com os números de hoje (mesma regra do simulador: profissionais ÷ pessoas por frente).
INSERT INTO public.sgm_capacidade_frentes (campaign_id, team, office, frentes)
SELECT c.id, t.team, m.office,
       CASE WHEN m.office = 'Refrigeração' THEN 7
            ELSE floor(coalesce((SELECT sum((s ->> 'count')::int) FROM jsonb_array_elements(c.staff_catalog) s
                                  WHERE s ->> 'team' = t.team AND s ->> 'role' = m.role), 0) / m.pessoas)::int END
  FROM public.sgm_campaigns c
 CROSS JOIN (VALUES ('Equipe 1'), ('Equipe 2')) t(team)
 CROSS JOIN (VALUES ('Elétrica', 'eletricista seinfra', 2), ('Hidráulica', 'encanador', 1), ('Alvenaria', 'pedreiro', 1),
                    ('Marcenaria', 'marceneiro', 1), ('Serralheria', 'serralheiro', 1), ('Pintura/Gesso', 'pintor', 1),
                    ('Refrigeração', NULL, 2)) m(office, role, pessoas)
 WHERE c.code = 'v549-base-integral-2026-11-09'
ON CONFLICT (campaign_id, team, office) DO NOTHING;

-- 2) Relatório ---------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sgm_geracao_semana (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    campaign_id uuid NOT NULL REFERENCES public.sgm_campaigns(id) ON DELETE CASCADE,
    semana date NOT NULL,
    origem text NOT NULL CHECK (origem IN ('automatica', 'manual')),
    status text NOT NULL CHECK (status IN ('ok', 'com_alertas', 'erro')),
    resumo jsonb NOT NULL,
    executado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sgm_geracao_semana_campanha_idx ON public.sgm_geracao_semana (campaign_id, executado_em DESC);
ALTER TABLE public.sgm_geracao_semana ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sgm_geracao_semana FROM PUBLIC, anon, authenticated;

-- Feriados nacionais (mesma lista da tela) + Paixão de Cristo.
CREATE OR REPLACE FUNCTION sgm_internal.dia_util_programacao(p_dia date)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE a int := extract(year FROM p_dia); b int; c int; d int; e int; f int; g int; h int; i int; k int; l int; m int; v_pascoa date;
BEGIN
    IF extract(isodow FROM p_dia) IN (6, 7) THEN RETURN false; END IF;
    IF to_char(p_dia, 'MM-DD') IN ('01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25') THEN RETURN false; END IF;
    -- Páscoa (algoritmo de Meeus/Jones/Butcher); Paixão de Cristo = Páscoa - 2.
    b := a % 19; c := a / 100; d := a % 100; e := c / 4; f := c % 4; g := (c + 8) / 25; h := (c - g + 1) / 3;
    i := (19 * b + c - e - h + 15) % 30; k := d / 4; l := (32 + 2 * f + 2 * (d % 4) - i - k) % 7; m := (b + 11 * i + 22 * l) / 451;
    v_pascoa := make_date(a, (i + l - 7 * m + 114) / 31, ((i + l - 7 * m + 114) % 31) + 1);
    RETURN p_dia <> v_pascoa - 2;
END $$;

-- Horas de refrigeração por OS: preventiva 2 h, corretiva 4 h (mesma regra da tela).
CREATE OR REPLACE FUNCTION sgm_internal.horas_refrig(p_original jsonb, p_prepared jsonb)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT CASE WHEN coalesce(p_prepared ->> 'deferredPreventive', 'false') = 'true'
                  OR (lower(coalesce(p_original ->> 'desc', '') || ' ' || coalesce(p_original ->> 'service', ''))
                        ~ '(preventiv|higieniz|limpeza (do|da|dos|das|de) (ar.?condicionado|condicionador|aparelho|filtro|evaporador|condensador)|lavagem de (filtro|ar.?condicionado))'
                      AND lower(coalesce(p_original ->> 'desc', '')) !~ '(nao funciona|não funciona|nao liga|não liga|nao gela|não gela|defeito|falha|quebrad|queimad|vazando|pingando|inoperante|parado)')
                THEN 2 ELSE 4 END
$$;

-- 3) Geração -----------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION sgm_internal.gerar_semana_automatica(p_campaign_id uuid, p_segunda date, p_origem text DEFAULT 'automatica')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor uuid; v_c public.sgm_campaigns%ROWTYPE; v_ref date; v_corte date;
    v_dias date[] := '{}'; v_d date; v_hoje date := sgm_internal.today_br();
    v_cap record; v_ot record; v_grupo record; v_dia date; v_carga int; v_ok boolean;
    v_res jsonb := '{}'::jsonb; v_chave text; v_novo uuid; v_ids text[]; v_lote text[]; v_horas int; v_h int; v_id text;
    v_erros jsonb := '[]'::jsonb; v_status text := 'ok'; v_total_criadas int := 0; v_total_prog int := 0;
    v_rel jsonb;
BEGIN
    IF p_segunda IS NULL OR extract(isodow FROM p_segunda) <> 1 THEN
        RAISE EXCEPTION 'SGM: informe a segunda-feira da semana' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_c FROM public.sgm_campaigns WHERE id = p_campaign_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'SGM: campanha inexistente' USING ERRCODE = '23503'; END IF;

    -- Age em nome do Gestor responsável (as funções do Kanban conferem perfil e auditam).
    SELECT u.id INTO v_actor FROM auth.users u JOIN public.sgm_profiles p ON p.user_id = u.id
     WHERE lower(u.email) = 'junior_martins@ufg.br' AND p.role = 'gestor' AND p.active;
    IF v_actor IS NULL THEN RAISE EXCEPTION 'SGM: gestor responsável pela geração não encontrado' USING ERRCODE = '42501'; END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_actor, 'role', 'authenticated', 'is_anonymous', false)::text, true);

    -- Mesmo recorte da tela: OS abertas nos últimos 24 meses da base.
    v_ref := coalesce((v_c.original_metadata ->> 'refdate')::date, date '2026-11-09');
    v_corte := (v_ref - interval '24 months')::date;

    FOR i IN 0..4 LOOP
        v_d := p_segunda + i;
        IF v_d >= v_hoje AND sgm_internal.dia_util_programacao(v_d) THEN v_dias := v_dias || v_d; END IF;
    END LOOP;

    -- Ocupação atual por dia/equipe/oficina (OT ou horas, para refrigeração).
    SET LOCAL client_min_messages = warning;
    CREATE TEMP TABLE IF NOT EXISTS sgm_tmp_ocupacao (dia date, team text, office text, carga int, PRIMARY KEY (dia, team, office)) ON COMMIT DROP;
    TRUNCATE sgm_tmp_ocupacao;
    INSERT INTO sgm_tmp_ocupacao
    SELECT r.planned_for, r.team, r.office,
           sum(CASE WHEN r.office = 'Refrigeração'
                    THEN greatest(2, (SELECT coalesce(sum(sgm_internal.horas_refrig(o.original_os, o.prepared_classification)), 0)
                                        FROM public.sgm_work_order_orders l JOIN public.sgm_orders o ON o.campaign_id = l.campaign_id AND o.os_id = l.os_id
                                       WHERE l.campaign_id = ri.campaign_id AND l.work_order_id = ri.work_order_id))
                    ELSE 1 END)::int
      FROM public.sgm_routes r JOIN public.sgm_route_items ri ON ri.campaign_id = r.campaign_id AND ri.route_id = r.id
     WHERE r.campaign_id = p_campaign_id AND r.planned_for = ANY(v_dias)
     GROUP BY 1, 2, 3;

    -- Inicializa o relatório com todas as equipes/oficinas com capacidade.
    FOR v_cap IN SELECT team, office, frentes FROM public.sgm_capacidade_frentes WHERE campaign_id = p_campaign_id ORDER BY team, office LOOP
        v_res := v_res || jsonb_build_object(v_cap.team || '|' || v_cap.office, jsonb_build_object(
            'equipe', v_cap.team, 'oficina', v_cap.office, 'frentes', v_cap.frentes,
            'capacidade_semana', v_cap.frentes * cardinality(v_dias) * CASE WHEN v_cap.office = 'Refrigeração' THEN 8 ELSE 1 END,
            'ja_programado', coalesce((SELECT sum(carga) FROM sgm_tmp_ocupacao t WHERE t.team = v_cap.team AND t.office = v_cap.office), 0),
            'ot_existentes_programadas', 0, 'ot_novas', 0, 'os_programadas', 0, 'os_sem_capacidade', 0, 'erros', 0));
    END LOOP;

    -- a) OT já existentes em "A programar" (sem roteiro), mais prioritárias primeiro.
    FOR v_ot IN
        SELECT w.id, w.team, w.office, w.revision,
               (SELECT array_agg(l.os_id) FROM public.sgm_work_order_orders l WHERE l.campaign_id = w.campaign_id AND l.work_order_id = w.id) AS os_ids,
               (SELECT min(CASE WHEN o.prepared_classification ->> 'hierarchy' = 'H1' THEN 1
                                WHEN o.prepared_classification ->> 'hierarchy' = 'H2' OR coalesce(o.prepared_classification ->> 'emergencyLabel', '') <> '' THEN 2 ELSE 3 END)
                  FROM public.sgm_work_order_orders l JOIN public.sgm_orders o ON o.campaign_id = l.campaign_id AND o.os_id = l.os_id
                 WHERE l.campaign_id = w.campaign_id AND l.work_order_id = w.id) AS tier,
               (SELECT max(coalesce((o.prepared_classification ->> 'gut')::numeric, 0))
                  FROM public.sgm_work_order_orders l JOIN public.sgm_orders o ON o.campaign_id = l.campaign_id AND o.os_id = l.os_id
                 WHERE l.campaign_id = w.campaign_id AND l.work_order_id = w.id) AS gut
          FROM public.sgm_work_orders w
         WHERE w.campaign_id = p_campaign_id AND w.state IN ('rascunho', 'programada') AND w.checked_at IS NULL
           AND w.team IN ('Equipe 1', 'Equipe 2')
           AND EXISTS (SELECT 1 FROM public.sgm_work_order_orders l WHERE l.campaign_id = w.campaign_id AND l.work_order_id = w.id)
           AND NOT EXISTS (SELECT 1 FROM public.sgm_route_items ri JOIN public.sgm_routes r ON r.campaign_id = ri.campaign_id AND r.id = ri.route_id
                            WHERE ri.campaign_id = w.campaign_id AND ri.work_order_id = w.id AND r.planned_for >= v_hoje)
         ORDER BY tier, gut DESC NULLS LAST, w.created_at
    LOOP
        v_chave := v_ot.team || '|' || v_ot.office;
        IF NOT v_res ? v_chave THEN CONTINUE; END IF;
        v_carga := CASE WHEN v_ot.office = 'Refrigeração'
                        THEN greatest(2, (SELECT coalesce(sum(sgm_internal.horas_refrig(o.original_os, o.prepared_classification)), 0)
                                            FROM public.sgm_orders o WHERE o.campaign_id = p_campaign_id AND o.os_id = ANY(v_ot.os_ids)))
                        ELSE 1 END;
        v_ok := false;
        FOREACH v_dia IN ARRAY v_dias LOOP
            IF sgm_internal.cabe_no_dia(v_dia, v_ot.team, v_ot.office, v_carga, (v_res -> v_chave ->> 'frentes')::int) THEN
                BEGIN
                    PERFORM sgm_internal.move_work_order_to_day(p_campaign_id, v_ot.id, v_dia, v_ot.revision);
                    INSERT INTO sgm_tmp_ocupacao VALUES (v_dia, v_ot.team, v_ot.office, v_carga)
                        ON CONFLICT (dia, team, office) DO UPDATE SET carga = sgm_tmp_ocupacao.carga + EXCLUDED.carga;
                    v_res := jsonb_set(v_res, ARRAY[v_chave, 'ot_existentes_programadas'], to_jsonb((v_res -> v_chave ->> 'ot_existentes_programadas')::int + 1));
                    v_res := jsonb_set(v_res, ARRAY[v_chave, 'os_programadas'], to_jsonb((v_res -> v_chave ->> 'os_programadas')::int + cardinality(v_ot.os_ids)));
                    v_total_prog := v_total_prog + 1;
                EXCEPTION WHEN others THEN
                    v_erros := v_erros || jsonb_build_object('equipe', v_ot.team, 'oficina', v_ot.office, 'ot', left(v_ot.id::text, 8), 'erro', SQLERRM);
                    v_res := jsonb_set(v_res, ARRAY[v_chave, 'erros'], to_jsonb((v_res -> v_chave ->> 'erros')::int + 1));
                END;
                v_ok := true; EXIT;
            END IF;
        END LOOP;
        IF NOT v_ok THEN
            v_res := jsonb_set(v_res, ARRAY[v_chave, 'os_sem_capacidade'], to_jsonb((v_res -> v_chave ->> 'os_sem_capacidade')::int + cardinality(v_ot.os_ids)));
        END IF;
    END LOOP;

    -- b) OT novas a partir das OS do Banco de OS (sem OT), por prédio, na ordem de prioridade.
    FOR v_grupo IN
        WITH abertas AS (
            SELECT o.os_id, o.original_os, o.prepared_classification,
                   o.reconciled_location ->> 'team' AS team,
                   coalesce(nullif(o.prepared_classification ->> 'tipo_de_oficina', ''), o.original_os ->> 'office') AS office,
                   coalesce(nullif(btrim(o.reconciled_location ->> 'building'), ''), nullif(btrim(o.original_os ->> 'unit'), ''), 'Local a conferir') AS building,
                   CASE WHEN o.prepared_classification ->> 'hierarchy' = 'H1' THEN 1
                        WHEN o.prepared_classification ->> 'hierarchy' = 'H2' OR coalesce(o.prepared_classification ->> 'emergencyLabel', '') <> '' THEN 2 ELSE 3 END AS tier,
                   coalesce((o.prepared_classification ->> 'gut')::numeric, 0) AS gut,
                   obs.planejar_para, o.opened_on
              FROM public.sgm_orders o
              LEFT JOIN public.sgm_os_observacoes obs ON obs.campaign_id = o.campaign_id AND obs.os_id = o.os_id
             WHERE o.campaign_id = p_campaign_id
               AND (o.opened_on >= v_corte OR EXISTS (SELECT 1 FROM public.sgm_order_registrations g WHERE g.campaign_id = o.campaign_id AND g.os_id = o.os_id))
               AND NOT EXISTS (SELECT 1 FROM public.sgm_work_order_orders l WHERE l.campaign_id = o.campaign_id AND l.os_id = o.os_id)
               AND NOT EXISTS (SELECT 1 FROM public.sgm_order_progress pr WHERE pr.campaign_id = o.campaign_id AND pr.os_id = o.os_id AND pr.state = 'concluida')
               AND NOT EXISTS (SELECT 1 FROM public.sgm_os_encerramentos e WHERE e.campaign_id = o.campaign_id AND e.os_id = o.os_id)
               AND coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(o.original_os -> 'archive') = 'array' THEN o.original_os -> 'archive' END), 0) = 0
               AND coalesce(o.original_os ->> 'material', 'false') <> 'true'
               AND o.reconciled_location ->> 'team' IN ('Equipe 1', 'Equipe 2')
               AND coalesce(o.reconciled_location ->> 'situacao', '') <> 'REVISAR_LOCAL'
               -- Só campi/locais de Goiânia (viagens ficam para o planejamento de viagens).
               AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_c.territory_catalog -> 'localities') l
                            WHERE l ->> 'id' = o.reconciled_location ->> 'localidade_id'
                              AND (l ->> 'site' IN ('Campus I - Colemar', 'Campus II - Samambaia') OR l ->> 'city' ILIKE 'goi_nia%'))
        )
        SELECT team, office, building, min(tier) AS tier, max(gut) AS gut, max(planejar_para) AS planejar_para,
               array_agg(os_id ORDER BY tier, gut DESC, opened_on) AS os_ids,
               array_agg(CASE WHEN office = 'Refrigeração' THEN sgm_internal.horas_refrig(original_os, prepared_classification) ELSE 0 END
                         ORDER BY tier, gut DESC, opened_on) AS horas
          FROM abertas
         GROUP BY team, office, building
         ORDER BY min(tier), count(*) FILTER (WHERE tier <= 2) DESC, max(gut) DESC, count(*) DESC
    LOOP
        v_chave := v_grupo.team || '|' || v_grupo.office;
        IF NOT v_res ? v_chave OR (v_res -> v_chave ->> 'frentes')::int <= 0 THEN CONTINUE; END IF;
        IF v_grupo.planejar_para IS NOT NULL AND v_grupo.planejar_para > p_segunda + 4 THEN CONTINUE; END IF;
        -- Refrigeração: lotes de até 8 h (um dia de uma frente). Demais: um lote por prédio (até 100 OS).
        v_ids := v_grupo.os_ids;
        WHILE cardinality(v_ids) > 0 LOOP
            v_lote := '{}'; v_horas := 0;
            IF v_grupo.office = 'Refrigeração' THEN
                FOR k IN 1..cardinality(v_ids) LOOP
                    v_id := v_ids[k];
                    v_h := v_grupo.horas[array_position(v_grupo.os_ids, v_id)];
                    EXIT WHEN cardinality(v_lote) > 0 AND v_horas + v_h > 8;
                    v_lote := v_lote || v_id; v_horas := v_horas + v_h;
                END LOOP;
                v_carga := greatest(2, v_horas);
            ELSE
                v_lote := v_ids[1:100]; v_carga := 1;
            END IF;
            v_ids := v_ids[cardinality(v_lote) + 1 : cardinality(v_ids)];
            v_ok := false;
            FOREACH v_dia IN ARRAY v_dias LOOP
                CONTINUE WHEN v_grupo.planejar_para IS NOT NULL AND v_dia < v_grupo.planejar_para;
                IF sgm_internal.cabe_no_dia(v_dia, v_grupo.team, v_grupo.office, v_carga, (v_res -> v_chave ->> 'frentes')::int) THEN
                    BEGIN
                        v_novo := sgm_internal.create_work_order(p_campaign_id, v_grupo.team, v_grupo.office,
                            left(v_grupo.building, 240), left(v_grupo.office || ' · ' || v_grupo.building, 240), v_lote);
                        PERFORM sgm_internal.move_work_order_to_day(p_campaign_id, v_novo, v_dia,
                            (SELECT revision FROM public.sgm_work_orders WHERE campaign_id = p_campaign_id AND id = v_novo));
                        INSERT INTO sgm_tmp_ocupacao VALUES (v_dia, v_grupo.team, v_grupo.office, v_carga)
                            ON CONFLICT (dia, team, office) DO UPDATE SET carga = sgm_tmp_ocupacao.carga + EXCLUDED.carga;
                        v_res := jsonb_set(v_res, ARRAY[v_chave, 'ot_novas'], to_jsonb((v_res -> v_chave ->> 'ot_novas')::int + 1));
                        v_res := jsonb_set(v_res, ARRAY[v_chave, 'os_programadas'], to_jsonb((v_res -> v_chave ->> 'os_programadas')::int + cardinality(v_lote)));
                        v_total_criadas := v_total_criadas + 1;
                    EXCEPTION WHEN others THEN
                        v_erros := v_erros || jsonb_build_object('equipe', v_grupo.team, 'oficina', v_grupo.office, 'local', v_grupo.building, 'erro', SQLERRM);
                        v_res := jsonb_set(v_res, ARRAY[v_chave, 'erros'], to_jsonb((v_res -> v_chave ->> 'erros')::int + 1));
                    END;
                    v_ok := true; EXIT;
                END IF;
            END LOOP;
            IF NOT v_ok THEN
                -- Semana cheia para esta equipe/oficina: o resto do prédio fica no Banco de OS.
                v_res := jsonb_set(v_res, ARRAY[v_chave, 'os_sem_capacidade'],
                    to_jsonb((v_res -> v_chave ->> 'os_sem_capacidade')::int + cardinality(v_lote) + cardinality(v_ids)));
                EXIT;
            END IF;
        END LOOP;
    END LOOP;

    -- Conferência: equipe/oficina com capacidade e algum dia útil sem nada programado = alerta.
    FOR v_cap IN SELECT key, value FROM jsonb_each(v_res) LOOP
        v_res := jsonb_set(v_res, ARRAY[v_cap.key, 'dias_sem_programacao'], to_jsonb(ARRAY(
            SELECT to_char(d, 'DD/MM') FROM unnest(v_dias) d
             WHERE (v_cap.value ->> 'frentes')::int > 0
               AND NOT EXISTS (SELECT 1 FROM sgm_tmp_ocupacao t WHERE t.dia = d AND t.team = v_cap.value ->> 'equipe' AND t.office = v_cap.value ->> 'oficina'))));
        v_res := jsonb_set(v_res, ARRAY[v_cap.key, 'ocupado'],
            to_jsonb(coalesce((SELECT sum(carga) FROM sgm_tmp_ocupacao t WHERE t.team = v_cap.value ->> 'equipe' AND t.office = v_cap.value ->> 'oficina'), 0)));
    END LOOP;
    -- OS que continuam no Banco de OS (sem OT) por equipe/oficina, para conferir dia vazio com demanda parada.
    FOR v_cap IN SELECT key, value FROM jsonb_each(v_res) LOOP
        v_res := jsonb_set(v_res, ARRAY[v_cap.key, 'os_restantes_banco'], to_jsonb((
            SELECT count(*) FROM public.sgm_orders o
             WHERE o.campaign_id = p_campaign_id AND o.reconciled_location ->> 'team' = v_cap.value ->> 'equipe'
               AND coalesce(nullif(o.prepared_classification ->> 'tipo_de_oficina', ''), o.original_os ->> 'office') = v_cap.value ->> 'oficina'
               AND (o.opened_on >= v_corte OR EXISTS (SELECT 1 FROM public.sgm_order_registrations g WHERE g.campaign_id = o.campaign_id AND g.os_id = o.os_id))
               AND NOT EXISTS (SELECT 1 FROM public.sgm_work_order_orders l WHERE l.campaign_id = o.campaign_id AND l.os_id = o.os_id)
               AND NOT EXISTS (SELECT 1 FROM public.sgm_order_progress pr WHERE pr.campaign_id = o.campaign_id AND pr.os_id = o.os_id AND pr.state = 'concluida')
               AND NOT EXISTS (SELECT 1 FROM public.sgm_os_encerramentos e WHERE e.campaign_id = o.campaign_id AND e.os_id = o.os_id)
               -- Viagens (fora de Goiânia) têm planejamento próprio e não contam aqui.
               AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_c.territory_catalog -> 'localities') l
                                WHERE l ->> 'id' = o.reconciled_location ->> 'localidade_id'
                                  AND l ->> 'site' NOT IN ('Campus I - Colemar', 'Campus II - Samambaia') AND l ->> 'city' NOT ILIKE 'goi_nia%'))));
    END LOOP;
    -- Alerta: erro em alguma gravação, ou equipe/oficina com dia vazio enquanto há OS paradas no Banco de OS
    -- (aguardando material, local a conferir ou capacidade zerada).
    IF jsonb_array_length(v_erros) > 0 THEN v_status := 'com_alertas'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_each(v_res) x WHERE jsonb_array_length(x.value -> 'dias_sem_programacao') > 0
                AND (x.value ->> 'os_restantes_banco')::int > 0) THEN v_status := 'com_alertas'; END IF;

    v_rel := jsonb_build_object('semana', p_segunda, 'dias', to_jsonb(v_dias), 'ot_novas', v_total_criadas,
        'ot_existentes_programadas', v_total_prog, 'equipes', (SELECT coalesce(jsonb_agg(value ORDER BY key), '[]'::jsonb) FROM jsonb_each(v_res)),
        'erros', v_erros, 'executado_por', sgm_internal.person_label(v_actor));
    INSERT INTO public.sgm_geracao_semana (campaign_id, semana, origem, status, resumo) VALUES (p_campaign_id, p_segunda, p_origem, v_status, v_rel);
    RETURN v_rel || jsonb_build_object('status', v_status);
END $$;
REVOKE ALL ON FUNCTION sgm_internal.gerar_semana_automatica(uuid, date, text) FROM PUBLIC, anon, authenticated;

-- Capacidade restante no dia: demais oficinas = 1 OT por frente; refrigeração = 8 h por frente.
CREATE OR REPLACE FUNCTION sgm_internal.cabe_no_dia(p_dia date, p_team text, p_office text, p_carga int, p_frentes int)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE v_usado int;
BEGIN
    IF p_frentes IS NULL OR p_frentes <= 0 THEN RETURN false; END IF;
    SELECT carga INTO v_usado FROM pg_temp.sgm_tmp_ocupacao WHERE dia = p_dia AND team = p_team AND office = p_office;
    RETURN coalesce(v_usado, 0) + p_carga <= p_frentes * CASE WHEN p_office = 'Refrigeração' THEN 8 ELSE 1 END;
END $$;
REVOKE ALL ON FUNCTION sgm_internal.cabe_no_dia(date, text, text, int, int) FROM PUBLIC, anon, authenticated;

-- Tarefa de segunda-feira: gera a semana da campanha oficial e registra erro, se houver.
CREATE OR REPLACE FUNCTION sgm_internal.gerar_semana_job()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_c uuid; v_seg date := date_trunc('week', sgm_internal.today_br()::timestamp)::date;
BEGIN
    SELECT id INTO v_c FROM public.sgm_campaigns WHERE code = 'v549-base-integral-2026-11-09';
    IF v_c IS NULL THEN RETURN; END IF;
    BEGIN
        PERFORM sgm_internal.gerar_semana_automatica(v_c, v_seg, 'automatica');
    EXCEPTION WHEN others THEN
        INSERT INTO public.sgm_geracao_semana (campaign_id, semana, origem, status, resumo)
        VALUES (v_c, v_seg, 'automatica', 'erro', jsonb_build_object('semana', v_seg, 'erro', SQLERRM, 'equipes', '[]'::jsonb, 'erros', '[]'::jsonb));
    END;
END $$;
REVOKE ALL ON FUNCTION sgm_internal.gerar_semana_job() FROM PUBLIC, anon, authenticated;

-- 4) Leitura do relatório e edição da capacidade pelo SGM ----------------------------------------
CREATE OR REPLACE FUNCTION sgm_internal.geracao_semana_ultima(p_campaign_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_role text; v_r public.sgm_geracao_semana%ROWTYPE;
BEGIN
    SELECT role INTO v_role FROM public.sgm_profiles WHERE user_id = v_actor AND active;
    IF v_role IS NULL OR v_role NOT IN ('gestor', 'supervisor', 'encarregado') THEN
        RAISE EXCEPTION 'SGM: perfil sem acesso ao relatório da geração' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_r FROM public.sgm_geracao_semana WHERE campaign_id = p_campaign_id ORDER BY executado_em DESC LIMIT 1;
    RETURN jsonb_build_object(
        'relatorio', CASE WHEN v_r.id IS NULL THEN NULL ELSE jsonb_build_object('status', v_r.status, 'origem', v_r.origem,
                      'semana', v_r.semana, 'executado_em', v_r.executado_em, 'resumo', v_r.resumo) END,
        'capacidade', (SELECT coalesce(jsonb_agg(jsonb_build_object('equipe', team, 'oficina', office, 'frentes', frentes) ORDER BY team, office), '[]'::jsonb)
                         FROM public.sgm_capacidade_frentes WHERE campaign_id = p_campaign_id),
        'pode_editar', v_role = 'gestor');
END $$;
REVOKE ALL ON FUNCTION sgm_internal.geracao_semana_ultima(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.geracao_semana_ultima(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.sgm_geracao_semana_ultima(p_campaign_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.geracao_semana_ultima(p_campaign_id) $$;
REVOKE ALL ON FUNCTION public.sgm_geracao_semana_ultima(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_geracao_semana_ultima(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION sgm_internal.capacidade_salvar(p_campaign_id uuid, p_team text, p_office text, p_frentes int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := sgm_internal.actor_or_fail(); v_antes int;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.sgm_profiles WHERE user_id = v_actor AND active AND role = 'gestor') THEN
        RAISE EXCEPTION 'SGM: só o Gestor altera a capacidade' USING ERRCODE = '42501';
    END IF;
    IF p_team NOT IN ('Equipe 1', 'Equipe 2') OR p_frentes IS NULL OR p_frentes NOT BETWEEN 0 AND 30
       OR NOT EXISTS (SELECT 1 FROM public.sgm_capacidade_frentes WHERE campaign_id = p_campaign_id AND team = p_team AND office = p_office) THEN
        RAISE EXCEPTION 'SGM: capacidade inválida (0 a 30 frentes)' USING ERRCODE = '22023';
    END IF;
    SELECT frentes INTO v_antes FROM public.sgm_capacidade_frentes WHERE campaign_id = p_campaign_id AND team = p_team AND office = p_office FOR UPDATE;
    UPDATE public.sgm_capacidade_frentes SET frentes = p_frentes, atualizado_por = v_actor, atualizado_em = now()
     WHERE campaign_id = p_campaign_id AND team = p_team AND office = p_office;
    INSERT INTO public.sgm_operational_events(campaign_id, entity_kind, entity_key, action, before_state, after_state, actor_user_id)
    VALUES (p_campaign_id, 'CAPACIDADE', p_team || '|' || p_office, 'capacidade_frentes',
            jsonb_build_object('frentes', v_antes), jsonb_build_object('frentes', p_frentes), v_actor);
    RETURN jsonb_build_object('equipe', p_team, 'oficina', p_office, 'frentes', p_frentes);
END $$;
REVOKE ALL ON FUNCTION sgm_internal.capacidade_salvar(uuid, text, text, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.capacidade_salvar(uuid, text, text, int) TO authenticated;
CREATE OR REPLACE FUNCTION public.sgm_capacidade_salvar(p_campaign_id uuid, p_team text, p_office text, p_frentes int)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT sgm_internal.capacidade_salvar(p_campaign_id, p_team, p_office, p_frentes) $$;
REVOKE ALL ON FUNCTION public.sgm_capacidade_salvar(uuid, text, text, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_capacidade_salvar(uuid, text, text, int) TO authenticated;

-- 5) Agenda: toda segunda-feira às 07:00 UTC (04:00 em Brasília, sem horário de verão).
DO $agenda$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
        CREATE EXTENSION IF NOT EXISTS pg_cron;
        PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'sgm-geracao-semana';
        PERFORM cron.schedule('sgm-geracao-semana', '0 7 * * 1', 'SELECT sgm_internal.gerar_semana_job()');
        RAISE NOTICE 'SGM V55.110: geração automática agendada para toda segunda-feira às 04:00 (Brasília).';
    ELSE
        RAISE NOTICE 'SGM V55.110: pg_cron indisponível neste banco; a geração automática não foi agendada.';
    END IF;
END $agenda$;
