-- SGM · atualização de perfil e escopos de usuário existente (homologação).
-- Instalar apenas no fluxo de liberação com CI aprovada e verificação de privilégios.
-- Somente gestor autenticado altera usuários que não são gestores.
-- Perfis disponíveis: supervisor, encarregado, colaborador, secretaria_os, tecnico.
-- Preserva trilha de auditoria no sgm_access_events.
ALTER TABLE public.sgm_access_events
  DROP CONSTRAINT IF EXISTS sgm_access_events_action_check;
ALTER TABLE public.sgm_access_events
  ADD CONSTRAINT sgm_access_events_action_check CHECK
    (action IN ('solicitar','aprovar','recusar','desativar','reativar',
                'redefinir_senha','trocar_senha','ver_como','alterar_perfil_escopos'));

CREATE OR REPLACE FUNCTION sgm_internal.alterar_perfil_escopos(
  p_campaign_id uuid,
  p_user_id uuid,
  p_role text,
  p_scopes jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $body$
DECLARE
  v_actor uuid := sgm_internal.gestor_or_fail();
  v_atual public.sgm_profiles%ROWTYPE;
  v_email text;
  v_antes jsonb;
  v_scopes jsonb := coalesce(p_scopes, '[]'::jsonb);
  v_scope jsonb;
  v_total integer;
  v_distintos integer;
BEGIN
  IF p_user_id IS NULL OR p_user_id = v_actor THEN
    RAISE EXCEPTION 'SGM: nao e permitido modificar o proprio acesso' USING ERRCODE = '42501';
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('supervisor','encarregado','colaborador','secretaria_os','tecnico')
     OR jsonb_typeof(v_scopes) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'SGM: perfil ou escopos invalidos' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.sgm_campaigns WHERE id = p_campaign_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SGM: campanha invalida' USING ERRCODE = '23503';
  END IF;
  SELECT * INTO v_atual FROM public.sgm_profiles
    WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SGM: usuario nao cadastrado' USING ERRCODE = '23503';
  END IF;
  IF v_atual.role = 'gestor' THEN
    RAISE EXCEPTION 'SGM: acesso gestor nao pode ser modificado nesta tela' USING ERRCODE = '42501';
  END IF;
  SELECT email INTO v_email FROM auth.users WHERE id = p_user_id;
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'SGM: e-mail do usuario indisponivel' USING ERRCODE = '23503';
  END IF;
  IF v_email !~* '^[^@[:space:]]+@ufg[.]br$'
    AND p_role NOT IN ('colaborador','tecnico','supervisor') THEN
    RAISE EXCEPTION 'SGM: e-mail particular admite somente colaborador, tecnico ou supervisor' USING ERRCODE = '42501';
  END IF;
  SELECT count(*), count(DISTINCT (s->>'team', s->>'office'))
    INTO v_total, v_distintos FROM jsonb_array_elements(v_scopes) s;
  IF v_total > 40 OR v_total <> v_distintos THEN
    RAISE EXCEPTION 'SGM: escopos repetidos ou excessivos' USING ERRCODE = '22023';
  END IF;
  IF p_role = 'tecnico' AND v_total <> 0 THEN
    RAISE EXCEPTION 'SGM: tecnico usa area, nao equipe e oficina' USING ERRCODE = '22023';
  END IF;
  IF p_role <> 'tecnico' AND v_total = 0 THEN
    RAISE EXCEPTION 'SGM: selecione pelo menos uma equipe e uma oficina' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_scopes) s
    WHERE jsonb_typeof(s) <> 'object'
      OR s->>'team' NOT IN ('Equipe 1','Equipe 2')
      OR s->>'team' IS NULL
      OR s->>'office' IS NULL
      OR NOT sgm_internal.valid_office(s->>'office')
  ) THEN
    RAISE EXCEPTION 'SGM: equipe ou oficina invalida' USING ERRCODE = '22023';
  END IF;
  SELECT jsonb_build_object(
    'role',v_atual.role, 'active',v_atual.active,
    'scopes',coalesce(jsonb_agg(
      jsonb_build_object('team',s.team,'office',s.office)
      ORDER BY s.team,s.office
    ) FILTER (WHERE s.user_id IS NOT NULL),'[]'::jsonb))
  INTO v_antes
  FROM public.sgm_operational_scopes s
  WHERE s.campaign_id = p_campaign_id
    AND s.user_id = p_user_id AND s.active;
  -- Encerrar vínculos de ronda quando a pessoa deixar o perfil Técnico.
  IF v_atual.role = 'tecnico' AND p_role <> 'tecnico' THEN
    UPDATE public.sgm_area_tecnicos SET fim = now(), encerrado_por = v_actor
      WHERE user_id = p_user_id AND fim IS NULL;
  END IF;
  UPDATE public.sgm_profiles SET role = p_role WHERE user_id = p_user_id;
  UPDATE public.sgm_operational_scopes
    SET active = false, valid_to = current_date
    WHERE campaign_id = p_campaign_id AND user_id = p_user_id AND active;
  FOR v_scope IN SELECT value FROM jsonb_array_elements(v_scopes) LOOP
    INSERT INTO public.sgm_operational_scopes(
      campaign_id,user_id,team,office,valid_from,valid_to,active,assigned_by
    ) VALUES (
      p_campaign_id,p_user_id,v_scope->>'team',v_scope->>'office',current_date,
      NULL,true,v_actor
    )
    ON CONFLICT (campaign_id,user_id,team,office) DO UPDATE
      SET active=true,valid_to=NULL,valid_from=current_date,
          assigned_by=v_actor,assigned_at=now();
  END LOOP;
  INSERT INTO public.sgm_access_events(
    target_user_id,actor_user_id,action,before_state,after_state
  ) VALUES (
    p_user_id,v_actor,'alterar_perfil_escopos',v_antes,
    jsonb_build_object('role',p_role,'scopes',v_scopes,'active',v_atual.active)
  );
  RETURN jsonb_build_object(
    'user_id',p_user_id,'role',p_role,
    'scopes',v_total,'active',v_atual.active,'changed',true
  );
END;
$body$;

-- Wrapper de entrada, com validação obrigatória dentro da função interna.
CREATE OR REPLACE FUNCTION public.sgm_alterar_perfil_escopos(
  p_campaign_id uuid, p_user_id uuid, p_role text, p_scopes jsonb
) RETURNS jsonb LANGUAGE sql SET search_path TO ''
AS $body$
  SELECT sgm_internal.alterar_perfil_escopos(
    p_campaign_id,p_user_id,p_role,p_scopes
  );
$body$;

REVOKE ALL ON FUNCTION public.sgm_alterar_perfil_escopos(uuid,uuid,text,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sgm_alterar_perfil_escopos(uuid,uuid,text,jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.sgm_alterar_perfil_escopos(uuid,uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION sgm_internal.alterar_perfil_escopos(uuid,uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sgm_internal.alterar_perfil_escopos(uuid,uuid,text,jsonb) TO authenticated;
-- Autorização efetiva ocorre no primeiro comando da função interna: gestor_or_fail().
