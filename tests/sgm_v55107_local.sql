-- Execute na raiz do projeto, somente em PostgreSQL local. Tudo é revertido ao final.
\set ON_ERROR_STOP on
BEGIN;
DO $fixture$
DECLARE g uuid; c uuid := gen_random_uuid(); ot uuid := gen_random_uuid(); ot2 uuid := gen_random_uuid(); r uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (gen_random_uuid(),'junior_martins@ufg.br') ON CONFLICT DO NOTHING;
  SELECT id INTO g FROM auth.users WHERE email='junior_martins@ufg.br';
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true) ON CONFLICT (user_id) DO UPDATE SET role='gestor', active=true;
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog) VALUES (c,'qa-v55107-'||gen_random_uuid(),1,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance)
  VALUES (c,'X1',0,current_date,'{"id":"X1"}','{}','{}',true);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by) VALUES
   (ot,c,'Equipe 2','Elétrica','CA Caraíba','Elétrica · CA Caraíba','em_execucao',g),
   (ot2,c,'Equipe 2','Elétrica','CA Caraíba','OT ok','programada',g);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by) VALUES (c,'X1',ot2,g);
  INSERT INTO public.sgm_routes(id,campaign_id,planned_for,team,office,review,created_by) VALUES (r,c,current_date-1,'Equipe 2','Elétrica','rascunho',g);
  INSERT INTO public.sgm_route_items(campaign_id,work_order_id,route_id,sequence,placed_by) VALUES (c,ot,r,3,g),(c,ot2,r,4,g);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.ot',ot::text,true),set_config('qa.ot2',ot2::text,true);
END $fixture$;
\i supabase/migrations/20261229100000_sgm_v55107_ot_sem_os.sql
DO $a$
DECLARE c uuid := current_setting('qa.c');
BEGIN
  IF EXISTS (SELECT 1 FROM public.sgm_route_items WHERE campaign_id=c AND work_order_id=current_setting('qa.ot')::uuid) THEN RAISE EXCEPTION 'OT vazia ficou no roteiro'; END IF;
  IF (SELECT state FROM public.sgm_work_orders WHERE id=current_setting('qa.ot')::uuid) <> 'cancelada' THEN RAISE EXCEPTION 'OT vazia não cancelada'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sgm_route_items WHERE campaign_id=c AND work_order_id=current_setting('qa.ot2')::uuid) THEN RAISE EXCEPTION 'OT com OS saiu do roteiro'; END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=c AND action='corrigir_ot_sem_os') <> 1 THEN RAISE EXCEPTION 'Auditoria'; END IF;
  RAISE NOTICE 'OK: V55.107 OT sem OS';
END $a$;
ROLLBACK;
