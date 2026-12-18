-- Execute somente em PostgreSQL local. A fixture fictícia é revertida ao final.
-- Cobre V55.22: cadastro do Colaborador com e-mail externo, escopo, lista de campo,
-- relato com autor/horário, conclusão direta (V55.50), conclusão de várias OT e bloqueio da base completa.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '30s';
DO $fixture$
DECLARE
  g uuid := gen_random_uuid(); col uuid := gen_random_uuid(); enc uuid := gen_random_uuid(); out uuid := gen_random_uuid(); sec uuid := gen_random_uuid();
  c uuid := gen_random_uuid(); ot uuid := gen_random_uuid(); ot2 uuid := gen_random_uuid();
  r uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  code text := 'qa-campo-' || gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email) VALUES (g,'gestor.campo@ufg.br'),(col,'joao.encanador@gmail.com'),(enc,'enc.campo@ufg.br'),(out,'maria@gmail.com'),(sec,'sec.campo@ufg.br');
  INSERT INTO public.sgm_profiles VALUES (g,'gestor',true),(enc,'encarregado',true),(sec,'secretaria_os',true);
  INSERT INTO public.sgm_campaigns(id,code,expected_count,original_metadata,sites_catalog,staff_catalog)
    VALUES (c,code,4,'{}','[]','[]');
  INSERT INTO public.sgm_orders(campaign_id,os_id,source_position,opened_on,original_os,prepared_classification,reconciled_location,in_v549_24m_balance)
    SELECT c,os_id,ord-1,hoje-10,jsonb_build_object('id',os_id,'req',os_id||'/2026','desc','Vaso entupido '||os_id,'service','Desentupimento','local','CA D'),
      '{"priority":"Alta","gut":48}','{}',false
    FROM unnest(ARRAY['F1','F2','F3','F4']) WITH ORDINALITY AS os(os_id,ord);
  INSERT INTO public.sgm_work_orders(id,campaign_id,team,office,location_label,title,state,created_by) VALUES
    (ot,c,'Equipe 2','Hidráulica','Centro de Aula D','OT campo','programada',g),
    (ot2,c,'Equipe 1','Elétrica','Reitoria','OT outra equipe','programada',g);
  INSERT INTO public.sgm_work_order_orders(campaign_id,os_id,work_order_id,linked_by) VALUES
    (c,'F1',ot,g),(c,'F2',ot,g),(c,'F3',ot,g),(c,'F4',ot2,g);
  INSERT INTO public.sgm_routes(id,campaign_id,planned_for,team,office,review,created_by) VALUES
    (r,c,hoje,'Equipe 2','Hidráulica','rascunho',g),(r2,c,hoje,'Equipe 1','Elétrica','rascunho',g);
  INSERT INTO public.sgm_route_items(campaign_id,work_order_id,route_id,sequence,placed_by) VALUES (c,ot,r,1,g),(c,ot2,r2,1,g);
  UPDATE public.sgm_routes SET review='aprovado',approved_by=g,approved_at=now(),revision=2 WHERE campaign_id=c;
  INSERT INTO public.sgm_operational_scopes(campaign_id,user_id,team,office,valid_from,assigned_by)
    VALUES (c,enc,'Equipe 2','Hidráulica',hoje-1,g),(c,sec,'Equipe 2','Hidráulica',hoje,g);
  PERFORM set_config('qa.c',c::text,true),set_config('qa.code',code,true),set_config('qa.g',g::text,true),
    set_config('qa.col',col::text,true),set_config('qa.enc',enc::text,true),set_config('qa.out',out::text,true),set_config('qa.sec',sec::text,true),
    set_config('qa.ot',ot::text,true),set_config('qa.ot2',ot2::text,true);
END $fixture$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE c uuid := current_setting('qa.c'); code text := current_setting('qa.code');
  ot uuid := current_setting('qa.ot'); ot2 uuid := current_setting('qa.ot2'); r jsonb; req uuid; rep uuid; n int;
  hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  -- E-mail externo: só pode pedir Colaborador.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.out'))::text,true);
  BEGIN PERFORM public.sgm_solicitar_acesso('Maria Externa','encarregado','Equipe 2',ARRAY['Hidráulica'],null);
    RAISE EXCEPTION 'Externo pediu encarregado';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.col'))::text,true);
  r := public.sgm_solicitar_acesso('João Encanador','colaborador','Equipe 2',ARRAY['Hidráulica'],null);
  IF r->>'status' <> 'pendente' THEN RAISE EXCEPTION 'Pedido colaborador: %', r; END IF;
  BEGIN PERFORM public.sgm_campo_listar(code,hoje,hoje); RAISE EXCEPTION 'Sem perfil listou campo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Gestor: não pode dar perfil de gestão a e-mail externo; aprova como Colaborador.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.g'))::text,true);
  SELECT (e->>'request_id')::uuid INTO req FROM jsonb_array_elements(public.sgm_listar_acessos(c)->'pending') e WHERE e->>'full_name'='João Encanador';
  BEGIN PERFORM public.sgm_decidir_acesso(c,req,'aprovar','encarregado','[{"team":"Equipe 2","office":"Hidráulica"}]',null);
    RAISE EXCEPTION 'Deu encarregado a e-mail externo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.sgm_decidir_acesso(c,req,'aprovar','colaborador','[{"team":"Equipe 2","office":"Hidráulica"}]',null);

  -- Colaborador: não lê a base completa, nem a programação, nem a fila de conferência.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.col'))::text,true);
  SELECT count(*) INTO n FROM public.sgm_orders WHERE campaign_id=c;
  IF n <> 0 THEN RAISE EXCEPTION 'Colaborador leu % OS da base', n; END IF;
  SELECT count(*) INTO n FROM public.sgm_campaigns WHERE id=c;
  IF n <> 0 THEN RAISE EXCEPTION 'Colaborador leu a campanha'; END IF;
  BEGIN PERFORM public.sgm_consultar_programacao(c,hoje,hoje); RAISE EXCEPTION 'Colaborador leu programação';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.sgm_conferencia_campo(c); RAISE EXCEPTION 'Colaborador viu conferência';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Lista de campo: só a equipe/oficina dele.
  r := public.sgm_campo_listar(code,hoje,hoje+6);
  IF jsonb_array_length(r->'items') <> 3 OR r->'items'->0->>'req' <> 'F1/2026' OR r->>'name' <> 'João Encanador'
     OR jsonb_array_length(r->'scopes') <> 1 THEN RAISE EXCEPTION 'Lista campo: %', r; END IF;
  BEGIN PERFORM public.sgm_campo_listar(code,hoje,hoje+70); RAISE EXCEPTION 'Aceitou período longo';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  -- Relatos (V55.50): o que o colaborador marca vale na hora, sem conferência.
  BEGIN PERFORM public.sgm_campo_relatar(code,ot2,'F4','executada',null); RAISE EXCEPTION 'Relatou fora do escopo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.sgm_campo_relatar(code,ot,'F2','nao_executada',''); RAISE EXCEPTION 'Impedimento sem motivo';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.sgm_campo_relatar(code,ot,'F1','executada',null);
  IF r->>'status' <> 'confirmado' OR r->>'outcome' <> 'concluida' THEN RAISE EXCEPTION 'Baixa direta F1: %', r; END IF;
  PERFORM public.sgm_campo_relatar(code,ot,'F2','nao_executada','Banheiro trancado');
  BEGIN PERFORM public.sgm_campo_relatar(code,ot,'F1','executada',null); RAISE EXCEPTION 'Relato duplicado';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- V55.96: o colaborador também pode concluir OT inteiras (testado em sgm_finalizar_ot_livre_local.sql).
  r := public.sgm_campo_listar(code,hoje,hoje);
  -- V55.104: "Não consegui" tira a OS da OT; ela some da lista de campo e volta ao Banco de OS.
  IF jsonb_array_length(r->'items') <> 1 OR r->'items'->0->>'os_id' <> 'F3' THEN RAISE EXCEPTION 'Após baixa direta: %', r; END IF;

  -- Fila de conferência fica vazia.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.enc'))::text,true);
  IF jsonb_array_length(public.sgm_conferencia_campo(c)) <> 0 THEN RAISE EXCEPTION 'Fila de conferência não vazia'; END IF;

  -- Secretaria conclui várias OT de uma vez (V55.96: inclusive de outra equipe).
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.sec'))::text,true);
  BEGIN PERFORM public.sgm_concluir_ots(c, ARRAY[ot], hoje+1, null, null); RAISE EXCEPTION 'Data futura aceita';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.sgm_concluir_ots(c, ARRAY[ot, ot2], hoje, 'Secretaria Teste', null);
  IF (r->>'ots')::int <> 2 OR (r->>'os')::int <> 2 OR (r->>'puladas')::int <> 0 THEN RAISE EXCEPTION 'Lote de OT: %', r; END IF;
  r := public.sgm_concluir_ots(c, ARRAY[ot], hoje, null, null);
  IF (r->>'ots')::int <> 0 OR (r->>'puladas')::int <> 1 THEN RAISE EXCEPTION 'OT concluída duas vezes: %', r; END IF;
END $checks$;

RESET ROLE;
DO $audit$
DECLARE c uuid := current_setting('qa.c');
BEGIN
  IF (SELECT state FROM public.sgm_order_progress WHERE campaign_id=c AND os_id='F1') <> 'concluida' THEN RAISE EXCEPTION 'F1 não concluída'; END IF;
  IF (SELECT responsible_label FROM public.sgm_execution_entries WHERE campaign_id=c AND os_id='F1' ORDER BY id DESC LIMIT 1) <> 'João Encanador' THEN
    RAISE EXCEPTION 'Responsável não gravado'; END IF;
  IF (SELECT note FROM public.sgm_execution_entries WHERE campaign_id=c AND os_id='F1' ORDER BY id DESC LIMIT 1) <> 'Marcado na tela de campo' THEN
    RAISE EXCEPTION 'Origem da baixa não gravada'; END IF;
  IF (SELECT closed_by FROM public.sgm_order_progress WHERE campaign_id=c AND os_id='F1') <> current_setting('qa.col')::uuid THEN RAISE EXCEPTION 'Baixa não está no nome do colaborador'; END IF;
  IF (SELECT state FROM public.sgm_work_orders WHERE campaign_id=c AND id=current_setting('qa.ot')::uuid) <> 'concluida' THEN RAISE EXCEPTION 'OT não concluída'; END IF;
  IF (SELECT state FROM public.sgm_work_orders WHERE campaign_id=c AND id=current_setting('qa.ot2')::uuid) <> 'concluida' THEN RAISE EXCEPTION 'V55.96: OT de outra equipe não concluída pela secretaria'; END IF;
  IF (SELECT closed_by FROM public.sgm_order_progress WHERE campaign_id=c AND os_id='F3') <> current_setting('qa.sec')::uuid THEN RAISE EXCEPTION 'Lote não está no nome da secretaria'; END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=c AND action='relato_campo') <> 2 THEN RAISE EXCEPTION 'Auditoria relato'; END IF;
  -- V55.104: F2 fora da OT, com observação no Banco de OS e o apontamento preservado.
  IF EXISTS (SELECT 1 FROM public.sgm_work_order_orders WHERE campaign_id=c AND os_id='F2') THEN RAISE EXCEPTION 'F2 continua na OT'; END IF;
  IF (SELECT origem FROM public.sgm_os_observacoes WHERE campaign_id=c AND os_id='F2') <> 'nao_consegui'
     OR (SELECT observacao FROM public.sgm_os_observacoes WHERE campaign_id=c AND os_id='F2') NOT LIKE 'Não consegui: Banheiro trancado%' THEN RAISE EXCEPTION 'Observação de F2'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sgm_execution_entries WHERE campaign_id=c AND os_id='F2' AND outcome='nao_executada') THEN RAISE EXCEPTION 'Apontamento de F2 perdido'; END IF;
  IF (SELECT count(*) FROM public.sgm_operational_events WHERE campaign_id=c AND action='desvincular_os' AND entity_key='F2') <> 1 THEN RAISE EXCEPTION 'Auditoria da devolução'; END IF;
  IF has_table_privilege('authenticated','public.sgm_field_reports','SELECT')
     OR has_function_privilege('anon','public.sgm_campo_listar(text,date,date)','EXECUTE') THEN RAISE EXCEPTION 'Exposição indevida'; END IF;
  RAISE NOTICE 'sgm_colaborador_campo_local: todas as verificações passaram';
END $audit$;
ROLLBACK;
