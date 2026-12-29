-- Execute na raiz do projeto, somente em PostgreSQL local. Tudo é revertido ao final.
\set ON_ERROR_STOP on
BEGIN;
DO $f$
DECLARE g uuid; c uuid := gen_random_uuid(); ot uuid := gen_random_uuid(); seg date;
BEGIN
  INSERT INTO auth.users(id,email) VALUES (gen_random_uuid(),'junior_martins@ufg.br') ON CONFLICT DO NOTHING;
  SELECT id INTO g FROM auth.users WHERE email='junior_martins@ufg.br';
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true) ON CONFLICT (user_id) DO UPDATE SET role='gestor', active=true;
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog,territory_catalog)
  VALUES (c,'qa-v55110-'||gen_random_uuid(),9,'{"refdate":"2026-11-09"}','[]','[]',
   '{"localities":[{"id":"L1","site":"Campus II - Samambaia","city":"Goiânia - GO"},{"id":"L2","site":"Campus Firminópolis","city":"Firminópolis - GO"}],"buildings":[],"blocks":[]}');
  INSERT INTO public.sgm_capacidade_frentes(campaign_id,team,office,frentes) VALUES (c,'Equipe 2','Refrigeração',1),(c,'Equipe 2','Hidráulica',1),(c,'Equipe 2','Elétrica',0);
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance)
  SELECT c,'R'||i,i,date '2026-11-01',jsonb_build_object('id','R'||i,'office','Refrigeração','desc','ar não gela'),
         jsonb_build_object('tipo_de_oficina','Refrigeração','hierarchy',CASE WHEN i<=2 THEN 'H1' ELSE 'H3' END,'gut',10),
         jsonb_build_object('team','Equipe 2','localidade_id','L1','building',CASE WHEN i<=2 THEN 'Centro de Aulas A' ELSE 'ICB 2' END,'situacao','UNIDADE_IDENTIFICADA'),true
    FROM generate_series(1,6) i;
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance) VALUES
   (c,'H1',10,date '2026-11-01','{"id":"H1","office":"Hidráulica"}','{"tipo_de_oficina":"Hidráulica","hierarchy":"H3","gut":5}','{"team":"Equipe 2","localidade_id":"L1","building":"Reitoria","situacao":"UNIDADE_IDENTIFICADA"}',true),
   (c,'V1',11,date '2026-11-01','{"id":"V1","office":"Hidráulica"}','{"tipo_de_oficina":"Hidráulica","hierarchy":"H3","gut":5}','{"team":"Equipe 2","localidade_id":"L2","building":"Firminópolis","situacao":"UNIDADE_IDENTIFICADA"}',true),
   (c,'X1',12,date '2026-11-01','{"id":"X1","office":"Hidráulica"}','{"tipo_de_oficina":"Hidráulica","hierarchy":"H3","gut":50}','{"team":"Equipe 2","localidade_id":"L1","building":"ICB 1","situacao":"UNIDADE_IDENTIFICADA"}',true);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by) VALUES (ot,c,'Equipe 2','Hidráulica','ICB 1','Hidráulica · ICB 1','rascunho',g);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by) VALUES (c,'X1',ot,g);
  seg := date_trunc('week', current_date + 7)::date;   -- próxima segunda
  PERFORM set_config('qa.c',c::text,true),set_config('qa.seg',seg::text,true),set_config('qa.ot',ot::text,true);
END $f$;
DO $t$
DECLARE c uuid := current_setting('qa.c'); seg date := current_setting('qa.seg')::date; r jsonb; e jsonb;
BEGIN
  r := sgm_internal.gerar_semana_automatica(c, seg, 'manual');
  IF r->>'status' <> 'ok' THEN RAISE EXCEPTION 'Status: %', r; END IF;
  SELECT x INTO e FROM jsonb_array_elements(r->'equipes') x WHERE x->>'oficina'='Refrigeração';
  -- 6 corretivas (4 h) = 3 OT de 8 h; Centro de Aulas primeiro.
  IF (e->>'ot_novas')::int <> 3 OR (e->>'os_programadas')::int <> 6 THEN RAISE EXCEPTION 'Refrigeração: %', e; END IF;
  SELECT x INTO e FROM jsonb_array_elements(r->'equipes') x WHERE x->>'oficina'='Hidráulica';
  -- OT existente (ICB 1) programada; Reitoria nova; Firminópolis (viagem) fora.
  IF (e->>'ot_existentes_programadas')::int <> 1 OR (e->>'ot_novas')::int <> 1 THEN RAISE EXCEPTION 'Hidráulica: %', e; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sgm_route_items WHERE campaign_id=c AND work_order_id=current_setting('qa.ot')::uuid) THEN RAISE EXCEPTION 'OT existente sem dia'; END IF;
  IF EXISTS (SELECT 1 FROM public.sgm_work_order_orders WHERE campaign_id=c AND os_id='V1') THEN RAISE EXCEPTION 'Viagem entrou'; END IF;
  -- Centro de Aulas no primeiro dia útil da semana.
  IF (SELECT min(r2.planned_for) FROM public.sgm_work_order_orders l JOIN public.sgm_route_items ri ON ri.campaign_id=l.campaign_id AND ri.work_order_id=l.work_order_id
        JOIN public.sgm_routes r2 ON r2.campaign_id=ri.campaign_id AND r2.id=ri.route_id WHERE l.campaign_id=c AND l.os_id='R1') <> (SELECT min(d) FROM unnest(ARRAY(SELECT jsonb_array_elements_text(r->'dias')::date)) d)
     THEN RAISE EXCEPTION 'Centro de Aulas não ficou no primeiro dia'; END IF;
  -- Segunda execução só completa: nada novo.
  r := sgm_internal.gerar_semana_automatica(c, seg, 'manual');
  IF (r->>'ot_novas')::int <> 0 OR (r->>'ot_existentes_programadas')::int <> 0 THEN RAISE EXCEPTION 'Duplicou: %', r; END IF;
  IF (SELECT count(*) FROM public.sgm_geracao_semana WHERE campaign_id=c) <> 2 THEN RAISE EXCEPTION 'Relatório'; END IF;
  RAISE WARNING 'OK: V55.110 geração automática';
END $t$;
ROLLBACK;
