-- SGM V55.82: reabertura auditada com revisão otimista.
-- Nenhuma OS/OT é alterada ao instalar esta migração; só executa em chamada de Gestor.
create or replace function sgm_internal.reabrir_finalizada(
 p_campaign_id uuid,p_entity text,p_entity_id text,p_motivo text,
 p_expected_revision bigint,p_request_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 v_actor uuid := sgm_internal.gestor_or_fail();
 v_motivo text := btrim(coalesce(p_motivo,''));
 v_ot public.sgm_work_orders%rowtype;
 v_os public.sgm_order_progress%rowtype;
 v_work_order uuid;
 v_route boolean;
 v_count integer := 0;
 v_new_state text;
 v_item record;
 v_previous public.sgm_operational_events%rowtype;
 v_result jsonb;
begin
 if p_entity not in ('OS','OT') or p_campaign_id is null or p_entity_id is null
    or length(btrim(p_entity_id)) not between 1 and 120
    or length(v_motivo) not between 5 and 500
    or p_expected_revision is null or p_expected_revision < 1 or p_request_id is null then
   raise exception 'SGM: dados da reabertura invalidos' using errcode='22023';
 end if;
 if p_entity='OT' then
   if p_entity_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
     raise exception 'SGM: identificador de OT invalido' using errcode='22023';
   end if;
   v_work_order := p_entity_id::uuid;
 else
   select l.work_order_id into v_work_order from public.sgm_work_order_orders l
     where l.campaign_id=p_campaign_id and l.os_id=p_entity_id;
   if v_work_order is null then
     raise exception 'SGM: esta OS nao pertence a uma OT. Use a reabertura pela ficha quando aplicavel'
       using errcode='23503';
   end if;
 end if;
 -- OT primeiro, OS depois, mesma ordem das RPCs de baixa.
 select * into v_ot from public.sgm_work_orders
   where id=v_work_order and campaign_id=p_campaign_id for update;
 if not found then raise exception 'SGM: OT nao encontrada' using errcode='23503'; end if;
 -- Duplicação de requisição: não repetir efeitos nem criar nova auditoria.
 select * into v_previous from public.sgm_operational_events e
   where e.campaign_id=p_campaign_id and e.entity_kind=p_entity
     and e.entity_key=p_entity_id and e.action='reabrir_finalizada'
     and e.after_state->>'request_id'=p_request_id::text
   limit 1;
 if found then
   if v_previous.actor_user_id is distinct from v_actor
     or v_previous.after_state->>'motivo' is distinct from v_motivo
     or (v_previous.before_state->>'revision')::bigint is distinct from p_expected_revision then
      raise exception 'SGM: identificador de requisicao reutilizado' using errcode='23505';
   end if;
   return (v_previous.after_state->'result') || '{"changed":false}'::jsonb;
 end if;
 if v_ot.revision<>p_expected_revision then
   raise exception 'SGM: OT modificada. Recarregue antes de reabrir' using errcode='40001';
 end if;
 if v_ot.checked_at is not null or v_ot.finalized_at is not null then
   raise exception 'SGM: OT conferida ou finalizada administrativamente. Desfaca essas etapas antes da reabertura'
     using errcode='23514';
 end if;
 select exists(select 1 from public.sgm_route_items ri
    where ri.campaign_id=p_campaign_id and ri.work_order_id=v_work_order) into v_route;
 if p_entity='OT' then
   if v_ot.state not in ('concluida','cancelada') then
     raise exception 'SGM: a OT ja esta aberta' using errcode='23514';
   end if;
   if not exists (select 1 from public.sgm_work_order_orders l
     where l.campaign_id=p_campaign_id and l.work_order_id=v_work_order) then
     raise exception 'SGM: OT sem OS. Selecione uma OT com OS vinculadas' using errcode='23514';
   end if;
   -- Para OT concluída, todas as OS devem estar oficialmente concluídas.
   if v_ot.state='concluida' and exists (
     select 1 from public.sgm_work_order_orders l
       left join public.sgm_order_progress p on p.campaign_id=l.campaign_id and p.os_id=l.os_id
     where l.campaign_id=p_campaign_id and l.work_order_id=v_work_order
       and p.state is distinct from 'concluida'
   ) then raise exception 'SGM: OT concluida com OS em situacao divergente' using errcode='23514'; end if;
   if exists (select 1 from public.sgm_work_order_orders l
     join public.sgm_os_encerramentos e on e.campaign_id=l.campaign_id and e.os_id=l.os_id
     where l.campaign_id=p_campaign_id and l.work_order_id=v_work_order) then
     raise exception 'SGM: OT possui OS encerrada pela ficha. Revise antes de reabrir' using errcode='23514';
   end if;
   if v_ot.state='concluida' then
     for v_item in select l.os_id from public.sgm_work_order_orders l
       where l.campaign_id=p_campaign_id and l.work_order_id=v_work_order order by l.os_id
     loop
       select * into v_os from public.sgm_order_progress
         where campaign_id=p_campaign_id and os_id=v_item.os_id for update;
       if not found or v_os.state<>'concluida' then
          raise exception 'SGM: revisao de OS nao confere com a OT' using errcode='40001'; end if;
       update public.sgm_order_progress
         set state='programada', closed_by=null, closed_at=null,
           note=concat_ws(' | ',nullif(note,''),'Reaberta: '||left(v_motivo,300)),
           updated_by=v_actor,updated_at=now(),revision=revision+1
         where campaign_id=p_campaign_id and os_id=v_item.os_id;
       insert into public.sgm_operational_events(
         campaign_id,entity_kind,entity_key,action,before_state,after_state,actor_user_id)
       values(p_campaign_id,'OS',v_item.os_id,'reabrir_os_em_ot',
         jsonb_build_object('state',v_os.state,'revision',v_os.revision,'closed_by',v_os.closed_by,'closed_at',v_os.closed_at),
         jsonb_build_object('state','programada','motivo',v_motivo,'work_order_id',v_work_order,'request_id',p_request_id),v_actor);
       v_count := v_count+1;
     end loop;
   end if;
 else
   if v_ot.state='cancelada' then
     raise exception 'SGM: reabra primeiro a OT cancelada' using errcode='23514'; end if;
   select * into v_os from public.sgm_order_progress
      where campaign_id=p_campaign_id and os_id=p_entity_id for update;
   if not found or v_os.state<>'concluida' then
     raise exception 'SGM: OS nao esta concluida por OT' using errcode='23514'; end if;
   if exists(select 1 from public.sgm_os_encerramentos
       where campaign_id=p_campaign_id and os_id=p_entity_id) then
     raise exception 'SGM: esta OS tem encerramento pela ficha. Use reabertura apropriada'
       using errcode='23514'; end if;
   update public.sgm_order_progress
     set state='programada', closed_by=null, closed_at=null,
       note=concat_ws(' | ',nullif(note,''),'Reaberta: '||left(v_motivo,300)),
       updated_by=v_actor,updated_at=now(),revision=revision+1
     where campaign_id=p_campaign_id and os_id=p_entity_id;
   v_count := 1;
 end if;
 v_new_state := case when v_route then 'programada' else 'rascunho' end;
 update public.sgm_work_orders
   set state=v_new_state, revision=revision+1,updated_at=now()
   where campaign_id=p_campaign_id and id=v_work_order;
 v_result := jsonb_build_object('changed',true,'entity',p_entity,'entity_id',p_entity_id,
   'work_order_id',v_work_order,'os_reabertas',v_count,'ot_state',v_new_state);
 insert into public.sgm_operational_events(
   campaign_id,entity_kind,entity_key,action,before_state,after_state,actor_user_id)
 values(p_campaign_id,p_entity,p_entity_id,'reabrir_finalizada',
   jsonb_build_object('revision',p_expected_revision,'state',v_ot.state),
   jsonb_build_object('request_id',p_request_id,'motivo',v_motivo,'result',v_result),v_actor);
 return v_result;
end
$fn$;

create or replace function public.sgm_reabrir_finalizada(
 p_campaign_id uuid,p_entity text,p_entity_id text,p_motivo text,
 p_expected_revision bigint,p_request_id uuid
) returns jsonb language sql security invoker set search_path='' as $fn$
 select sgm_internal.reabrir_finalizada(p_campaign_id,p_entity,p_entity_id,p_motivo,p_expected_revision,p_request_id);
$fn$;
revoke all on function public.sgm_reabrir_finalizada(uuid,text,text,text,bigint,uuid) from public,anon;
grant execute on function public.sgm_reabrir_finalizada(uuid,text,text,text,bigint,uuid) to authenticated;
