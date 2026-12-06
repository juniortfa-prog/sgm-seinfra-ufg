-- SGM / SEINFRA-UFG | Zerar a OPERAÇÃO de uma campanha (depois dos testes)
-- Apaga: OT, roteiros, vínculos OS↔OT, registros de execução, baixas (progresso das OS),
-- relatos de campo e a auditoria operacional DA CAMPANHA indicada.
-- MANTÉM: a base de OS (3.366), a campanha, a data de início, usuários, perfis e escopos.
-- Use no Supabase → SQL Editor (roda como dono do banco). Faça o backup antes.
-- 1º rode só o bloco "CONFERIR"; depois rode o bloco "ZERAR" inteiro.

-- ===== CONFERIR (não altera nada) =====
WITH c AS (SELECT id FROM public.sgm_campaigns WHERE code = 'v549-base-integral-2026-11-09')
SELECT 'OT' AS item, count(*) FROM public.sgm_work_orders WHERE campaign_id = (SELECT id FROM c)
UNION ALL SELECT 'roteiros', count(*) FROM public.sgm_routes WHERE campaign_id = (SELECT id FROM c)
UNION ALL SELECT 'registros de execução', count(*) FROM public.sgm_execution_entries WHERE campaign_id = (SELECT id FROM c)
UNION ALL SELECT 'OS com andamento/baixa', count(*) FROM public.sgm_order_progress WHERE campaign_id = (SELECT id FROM c)
UNION ALL SELECT 'relatos de campo', count(*) FROM public.sgm_field_reports WHERE campaign_id = (SELECT id FROM c)
UNION ALL SELECT 'eventos de auditoria', count(*) FROM public.sgm_operational_events WHERE campaign_id = (SELECT id FROM c)
UNION ALL SELECT 'OS da base (fica)', count(*) FROM public.sgm_orders WHERE campaign_id = (SELECT id FROM c);

-- ===== ZERAR (rode este bloco inteiro de uma vez) =====
BEGIN;
DO $zerar$
DECLARE c uuid;
BEGIN
  SELECT id INTO c FROM public.sgm_campaigns WHERE code = 'v549-base-integral-2026-11-09';
  IF c IS NULL THEN RAISE EXCEPTION 'Campanha não encontrada'; END IF;
  DELETE FROM public.sgm_field_reports      WHERE campaign_id = c;
  DELETE FROM public.sgm_execution_entries  WHERE campaign_id = c;
  DELETE FROM public.sgm_order_progress     WHERE campaign_id = c;
  -- roteiro aprovado é protegido por gatilho; liberado só dentro desta transação
  ALTER TABLE public.sgm_route_items DISABLE TRIGGER sgm_route_items_guard_aprovado;
  DELETE FROM public.sgm_route_items        WHERE campaign_id = c;
  ALTER TABLE public.sgm_route_items ENABLE TRIGGER sgm_route_items_guard_aprovado;
  DELETE FROM public.sgm_routes             WHERE campaign_id = c;
  DELETE FROM public.sgm_work_order_orders  WHERE campaign_id = c;
  DELETE FROM public.sgm_work_orders        WHERE campaign_id = c;
  DELETE FROM public.sgm_operational_events WHERE campaign_id = c;
  RAISE NOTICE 'Operação da campanha zerada. A base de OS foi mantida.';
END $zerar$;
COMMIT;
