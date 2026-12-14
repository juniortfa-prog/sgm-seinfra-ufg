-- SGM V55.83 — ranking oficial de encerramentos, exclusivamente leitura.
-- Conta cada OS ainda concluída/encerrada uma única vez e recupera o autor
-- real do evento de auditoria, inclusive baixas antigas fora da janela de 30 dias.
create or replace function sgm_internal.ranking_encerramentos(p_campaign_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare v_actor uuid := sgm_internal.actor_or_fail(); v_result jsonb;
begin
  if not exists(select 1 from public.sgm_profiles
    where user_id=v_actor and active) then
    raise exception 'SGM: perfil sem autorização para consultar resultados'
      using errcode='42501';
  end if;
  if p_campaign_id is null or not exists(select 1 from public.sgm_campaigns
    where id=p_campaign_id) then
    raise exception 'SGM: campanha inválida' using errcode='22023';
  end if;
  with fechamento as (
    select e.entity_key as os_id,e.actor_user_id,e.action,e.recorded_at,e.id,
      row_number() over(partition by e.entity_key order by e.recorded_at desc,e.id desc) as pos
    from public.sgm_operational_events e
    where e.campaign_id=p_campaign_id and e.entity_kind='OS'
      and e.action in ('encerrar_os','encerrar_os_ficha')
  ), atuais as (
    select f.os_id,f.action,f.actor_user_id,f.recorded_at,
      coalesce(o.reconciled_location->>'team',o.prepared_classification->>'equipe_de_referencia','Sem equipe') as equipe,
      coalesce(o.prepared_classification->>'tipo_de_oficina','Sem oficina') as oficina,
      case when e.tipo='sem_execucao' then 'sem_execucao' else 'concluida' end as resultado
    from fechamento f
    join public.sgm_orders o on o.campaign_id=p_campaign_id and o.os_id=f.os_id
    left join public.sgm_os_encerramentos e on e.campaign_id=p_campaign_id and e.os_id=f.os_id
    left join public.sgm_order_progress p on p.campaign_id=p_campaign_id and p.os_id=f.os_id
    where f.pos=1 and (e.os_id is not null or p.state='concluida')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'os_id',a.os_id,'equipe',a.equipe,'oficina',a.oficina,
    'usuario',coalesce(nullif(sgm_internal.person_label(a.actor_user_id),''),'Não identificado'),
    'resultado',a.resultado,'registrado_em',a.recorded_at,
    'acao',a.action) order by a.recorded_at desc,a.os_id),'[]'::jsonb)
  into v_result from atuais a;
  return v_result;
end
$fn$;

create or replace function public.sgm_ranking_encerramentos(p_campaign_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$
  select sgm_internal.ranking_encerramentos(p_campaign_id);
$fn$;
revoke all on function public.sgm_ranking_encerramentos(uuid) from public,anon;
grant execute on function public.sgm_ranking_encerramentos(uuid) to authenticated;
