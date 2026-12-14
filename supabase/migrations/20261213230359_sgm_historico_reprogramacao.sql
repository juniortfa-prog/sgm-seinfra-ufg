-- Preserva as datas no próprio evento, mesmo se um roteiro vazio for excluído depois.
BEGIN;

CREATE FUNCTION sgm_internal.snapshot_agenda_dates() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $fn$
BEGIN
  NEW.before_state := coalesce(NEW.before_state,'{}'::jsonb) || jsonb_build_object(
    'planned_for',(SELECT r.planned_for FROM public.sgm_routes r
      WHERE r.campaign_id=NEW.campaign_id AND r.id=(NEW.before_state->>'route_id')::uuid));
  NEW.after_state := coalesce(NEW.after_state,'{}'::jsonb) || jsonb_build_object(
    'planned_for',(SELECT r.planned_for FROM public.sgm_routes r
      WHERE r.campaign_id=NEW.campaign_id AND r.id=(NEW.after_state->>'route_id')::uuid));
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION sgm_internal.snapshot_agenda_dates() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER sgm_snapshot_agenda_dates
BEFORE INSERT ON public.sgm_operational_events
FOR EACH ROW WHEN (NEW.entity_kind='AGENDA' AND NEW.action IN ('posicionar_ot','mover_ot'))
EXECUTE FUNCTION sgm_internal.snapshot_agenda_dates();

CREATE INDEX sgm_eventos_historico_agenda_idx
ON public.sgm_operational_events(campaign_id,entity_key,id)
WHERE entity_kind='AGENDA' AND action IN ('posicionar_ot','mover_ot');

CREATE FUNCTION sgm_internal.agenda_history(p_campaign_id uuid,p_work_order_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $fn$
  WITH datas AS (
    SELECT e.id,e.action,e.recorded_at,
      coalesce((e.before_state->>'planned_for')::date,origem.planned_for) AS anterior,
      coalesce((e.after_state->>'planned_for')::date,destino.planned_for) AS nova
    FROM public.sgm_operational_events e
    LEFT JOIN public.sgm_routes origem ON origem.campaign_id=e.campaign_id
      AND origem.id=(e.before_state->>'route_id')::uuid
    LEFT JOIN public.sgm_routes destino ON destino.campaign_id=e.campaign_id
      AND destino.id=(e.after_state->>'route_id')::uuid
    WHERE e.campaign_id=p_campaign_id AND e.entity_key=p_work_order_id::text
      AND e.entity_kind='AGENDA' AND e.action IN ('posicionar_ot','mover_ot')
  )
  SELECT jsonb_build_object(
    'original_planned_for',(SELECT CASE WHEN action='posicionar_ot' THEN nova END FROM datas ORDER BY id LIMIT 1),
    'reschedule_count',count(*) FILTER (WHERE action='mover_ot' AND anterior<>nova),
    'incomplete',count(*)=0 OR bool_or(nova IS NULL OR (action='mover_ot' AND anterior IS NULL))
      OR (array_agg(action ORDER BY id))[1]<>'posicionar_ot',
    'changes',coalesce(jsonb_agg(jsonb_build_object(
      'from',anterior,'to',nova,'recorded_at',recorded_at,
      'days_late_at_change',CASE WHEN anterior IS NOT NULL
        THEN greatest(0,(recorded_at AT TIME ZONE 'America/Sao_Paulo')::date-anterior) END
    ) ORDER BY id) FILTER (WHERE action='mover_ot' AND (anterior IS DISTINCT FROM nova
      OR anterior IS NULL OR nova IS NULL)),'[]'::jsonb)
  ) FROM datas;
$fn$;
REVOKE ALL ON FUNCTION sgm_internal.agenda_history(uuid,uuid) FROM PUBLIC, anon, authenticated;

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
     then (sgm_internal.today_br()-ag.planned_for) else 0 end
 ) order by o.source_position),'[]'::jsonb) into v_items
 from public.sgm_orders o
 left join public.sgm_order_progress pr on pr.campaign_id=o.campaign_id and pr.os_id=o.os_id
 left join public.sgm_os_encerramentos e on e.campaign_id=o.campaign_id and e.os_id=o.os_id
 left join public.sgm_work_order_orders l on l.campaign_id=o.campaign_id and l.os_id=o.os_id
 left join public.sgm_work_orders wo on wo.campaign_id=l.campaign_id and wo.id=l.work_order_id
 left join historicos hist on hist.work_order_id=l.work_order_id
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

COMMIT;
