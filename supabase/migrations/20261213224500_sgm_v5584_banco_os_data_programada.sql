-- V55.84: Banco de OS com data real do roteiro persistida no banco.
-- Alteracao apenas na leitura. Nenhuma OS, OT ou roteiro é modificado.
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
 select coalesce(jsonb_agg(jsonb_build_object(
   'os_id',o.os_id,
   'progress_state',coalesce(pr.state,'pendente'),
   'work_order_id',l.work_order_id,'work_order_state',wo.state,
   'work_order_title',wo.title,'work_order_team',wo.team,
   'work_order_office',wo.office,'work_order_location',wo.location_label,
   'linked_at',l.linked_at,
   'planned_for',ag.planned_for,
   'days_late',case when ag.planned_for<sgm_internal.today_br()
     then (sgm_internal.today_br()-ag.planned_for) else 0 end
 ) order by o.source_position),'[]'::jsonb) into v_items
 from public.sgm_orders o
 left join public.sgm_order_progress pr on pr.campaign_id=o.campaign_id and pr.os_id=o.os_id
 left join public.sgm_os_encerramentos e on e.campaign_id=o.campaign_id and e.os_id=o.os_id
 left join public.sgm_work_order_orders l on l.campaign_id=o.campaign_id and l.os_id=o.os_id
 left join public.sgm_work_orders wo on wo.campaign_id=l.campaign_id and wo.id=l.work_order_id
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
