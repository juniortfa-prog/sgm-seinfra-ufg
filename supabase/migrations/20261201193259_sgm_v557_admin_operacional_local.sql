-- SGM V55.7 / 3D.19 / EXCLUSIVAMENTE HOMOLOGACAO POSTGRESQL LOCAL.
-- Contas ficticias ja existentes. Nao cria auth.users, nao altera role.
-- Tabelas operacionais permanecem sem DML web. Todas as alteracoes auditadas.
BEGIN;
CREATE TABLE public.sgm_admin_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 campaign_id uuid NOT NULL REFERENCES public.sgm_campaigns(id),
 target_user_id uuid NOT NULL REFERENCES auth.users(id),
 actor_user_id uuid NOT NULL REFERENCES auth.users(id),
 action text NOT NULL CHECK(action IN ('alterar_atividade_perfil','alterar_atividade_escopo')),
 before_state jsonb NOT NULL,
 after_state jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sgm_admin_events_camp_idx ON public.sgm_admin_events(campaign_id,created_at DESC);
ALTER TABLE public.sgm_admin_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sgm_admin_events FROM PUBLIC,anon,authenticated;
REVOKE ALL ON SEQUENCE public.sgm_admin_events_id_seq FROM PUBLIC,anon,authenticated;

CREATE FUNCTION sgm_internal.admin_actor_local(p_campaign_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
DECLARE v_actor uuid:=auth.uid();
BEGIN
 IF v_actor IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' THEN
  RAISE EXCEPTION 'SGM: autenticacao exigida' USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.sgm_profiles WHERE user_id=v_actor AND active IS TRUE AND role='gestor') THEN
  RAISE EXCEPTION 'SGM: somente gestor ativo pode administrar' USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sgm_campaigns c WHERE c.id=p_campaign_id
               AND c.code='sgm-homologacao-ficticia-v557') THEN
  RAISE EXCEPTION 'SGM: esta administracao e somente para homologacao local' USING ERRCODE='42501';
 END IF;
 RETURN v_actor;
END;$body$;
REVOKE ALL ON FUNCTION sgm_internal.admin_actor_local(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION sgm_internal.admin_list_accounts_local(p_campaign_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
DECLARE v_actor uuid; v_users jsonb; v_events jsonb;
BEGIN
 v_actor:=sgm_internal.admin_actor_local(p_campaign_id);
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'user_id',p.user_id,'email',u.email,'role',p.role,'active',p.active,
   'scopes',(SELECT coalesce(jsonb_agg(jsonb_build_object(
       'team',s.team,'office',s.office,'active',s.active,
       'valid_from',s.valid_from,'valid_to',s.valid_to)
       ORDER BY s.team,s.office),'[]'::jsonb)
    FROM public.sgm_operational_scopes s WHERE s.user_id=p.user_id AND s.campaign_id=p_campaign_id)
   ) ORDER BY p.role,u.email),'[]'::jsonb)
 INTO v_users
 FROM public.sgm_profiles p JOIN auth.users u ON u.id=p.user_id
 WHERE lower(u.email) IN ('sgm-piloto@example.test','sgm-supervisor@example.test','sgm-encarregado@example.test');
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'action',t.action,'target_email',tu.email,'actor_email',au.email,
  'before_state',t.before_state,'after_state',t.after_state,'created_at',t.created_at)
  ORDER BY t.created_at DESC,t.id DESC),'[]'::jsonb) INTO v_events
 FROM (SELECT * FROM public.sgm_admin_events WHERE campaign_id=p_campaign_id
       ORDER BY created_at DESC,id DESC LIMIT 30) t
 LEFT JOIN auth.users tu ON tu.id=t.target_user_id
 LEFT JOIN auth.users au ON au.id=t.actor_user_id;
 RETURN jsonb_build_object('campaign_id',p_campaign_id,'users',v_users,'events',v_events,
                           'mode','homologacao_local');
END;$body$;

CREATE FUNCTION sgm_internal.admin_set_profile_active_local(
 p_campaign_id uuid,p_target_user_id uuid,p_expected_active boolean,p_new_active boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
DECLARE v_actor uuid; v_email text; v_role text; v_active boolean;
BEGIN
 v_actor:=sgm_internal.admin_actor_local(p_campaign_id);
 IF p_target_user_id IS NULL OR p_expected_active IS NULL OR p_new_active IS NULL
    OR p_expected_active=p_new_active OR p_target_user_id=v_actor THEN
  RAISE EXCEPTION 'SGM: operacao administrativa invalida' USING ERRCODE='22023';
 END IF;
 SELECT p.role,p.active,u.email INTO v_role,v_active,v_email
 FROM public.sgm_profiles p JOIN auth.users u ON u.id=p.user_id
 WHERE p.user_id=p_target_user_id FOR UPDATE OF p;
 IF v_role NOT IN ('supervisor','encarregado') OR v_email IS NULL
    OR lower(v_email) NOT IN ('sgm-supervisor@example.test','sgm-encarregado@example.test') THEN
  RAISE EXCEPTION 'SGM: somente contas ficticias operacionais podem ser alteradas' USING ERRCODE='42501';
 END IF;
 IF v_active IS DISTINCT FROM p_expected_active THEN
  RAISE EXCEPTION 'SGM: estado do perfil desatualizado; atualize a consulta' USING ERRCODE='40001';
 END IF;
 UPDATE public.sgm_profiles SET active=p_new_active WHERE user_id=p_target_user_id;
 INSERT INTO public.sgm_admin_events(campaign_id,target_user_id,actor_user_id,action,before_state,after_state)
 VALUES(p_campaign_id,p_target_user_id,v_actor,'alterar_atividade_perfil',
   jsonb_build_object('role',v_role,'active',v_active),
   jsonb_build_object('role',v_role,'active',p_new_active));
 RETURN jsonb_build_object('user_id',p_target_user_id,'active',p_new_active,'updated',true);
END;$body$;

CREATE FUNCTION sgm_internal.admin_set_scope_active_local(
 p_campaign_id uuid,p_target_user_id uuid,p_team text,p_office text,
 p_expected_active boolean,p_new_active boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
DECLARE v_actor uuid; v_role text; v_email text; v_active boolean;
BEGIN
 v_actor:=sgm_internal.admin_actor_local(p_campaign_id);
 IF p_target_user_id IS NULL OR p_team IS NULL OR p_office IS NULL OR
    p_expected_active IS NULL OR p_new_active IS NULL OR p_expected_active=p_new_active THEN
  RAISE EXCEPTION 'SGM: parametros de escopo invalidos' USING ERRCODE='22023';
 END IF;
 SELECT p.role,u.email INTO v_role,v_email FROM public.sgm_profiles p
 JOIN auth.users u ON u.id=p.user_id WHERE p.user_id=p_target_user_id;
 IF v_role NOT IN ('supervisor','encarregado') OR
    lower(coalesce(v_email,'')) NOT IN ('sgm-supervisor@example.test','sgm-encarregado@example.test') THEN
  RAISE EXCEPTION 'SGM: alvo fora das contas ficticias autorizadas' USING ERRCODE='42501';
 END IF;
 SELECT s.active INTO v_active FROM public.sgm_operational_scopes s
 WHERE s.campaign_id=p_campaign_id AND s.user_id=p_target_user_id
   AND s.team=p_team AND s.office=p_office FOR UPDATE;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'SGM: escopo nao encontrado; cadastro novo exige procedimento proprio' USING ERRCODE='23503';
 END IF;
 IF v_active IS DISTINCT FROM p_expected_active THEN
  RAISE EXCEPTION 'SGM: escopo desatualizado; atualize a consulta' USING ERRCODE='40001';
 END IF;
 UPDATE public.sgm_operational_scopes SET active=p_new_active,assigned_by=v_actor,assigned_at=now()
 WHERE campaign_id=p_campaign_id AND user_id=p_target_user_id AND team=p_team AND office=p_office;
 INSERT INTO public.sgm_admin_events(campaign_id,target_user_id,actor_user_id,action,before_state,after_state)
 VALUES(p_campaign_id,p_target_user_id,v_actor,'alterar_atividade_escopo',
   jsonb_build_object('team',p_team,'office',p_office,'active',v_active),
   jsonb_build_object('team',p_team,'office',p_office,'active',p_new_active));
 RETURN jsonb_build_object('user_id',p_target_user_id,'team',p_team,'office',p_office,
                           'active',p_new_active,'updated',true);
END;$body$;

REVOKE ALL ON FUNCTION sgm_internal.admin_list_accounts_local(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION sgm_internal.admin_set_profile_active_local(uuid,uuid,boolean,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION sgm_internal.admin_set_scope_active_local(uuid,uuid,text,text,boolean,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.admin_list_accounts_local(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.admin_set_profile_active_local(uuid,uuid,boolean,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.admin_set_scope_active_local(uuid,uuid,text,text,boolean,boolean) TO authenticated;

CREATE FUNCTION public.sgm_admin_listar_contas(p_campaign_id uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $rpc$
 SELECT sgm_internal.admin_list_accounts_local(p_campaign_id);$rpc$;
CREATE FUNCTION public.sgm_admin_alterar_perfil_ativo(p_campaign_id uuid,
 p_target_user_id uuid,p_expected_active boolean,p_new_active boolean) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $rpc$
 SELECT sgm_internal.admin_set_profile_active_local(p_campaign_id,p_target_user_id,p_expected_active,p_new_active);$rpc$;
CREATE FUNCTION public.sgm_admin_alterar_escopo_ativo(p_campaign_id uuid,
 p_target_user_id uuid,p_team text,p_office text,p_expected_active boolean,p_new_active boolean) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $rpc$
 SELECT sgm_internal.admin_set_scope_active_local(p_campaign_id,p_target_user_id,p_team,p_office,p_expected_active,p_new_active);$rpc$;
REVOKE ALL ON FUNCTION public.sgm_admin_listar_contas(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.sgm_admin_alterar_perfil_ativo(uuid,uuid,boolean,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.sgm_admin_alterar_escopo_ativo(uuid,uuid,text,text,boolean,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_admin_listar_contas(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_admin_alterar_perfil_ativo(uuid,uuid,boolean,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_admin_alterar_escopo_ativo(uuid,uuid,text,text,boolean,boolean) TO authenticated;
COMMIT;
