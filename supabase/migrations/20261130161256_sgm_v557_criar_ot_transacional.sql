-- SGM / SEINFRA-UFG | V55.7 | Etapa 3D.1
-- Primeira operacao transacional: CRIAR OT com OS originais e auditoria.
-- Esta migracao NAO escreve nas tabelas historicas e NAO habilita DML web.
-- Executar primeiro EXCLUSIVAMENTE no PostgreSQL local de homologacao.
-- Nao utilizar no projeto remoto antes da homologacao e de revisao institucional.

BEGIN;

-- O processamento privilegiado permanece em esquema NAO exposto pelo PostgREST.
CREATE SCHEMA IF NOT EXISTS sgm_internal;
REVOKE ALL ON SCHEMA sgm_internal FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA sgm_internal TO authenticated;

-- A funcao so autoriza gestor ativo, a partir do JWT do proprio usuario.
-- SECURITY DEFINER e necessario porque as sete tabelas operacionais
-- permanecem fechadas para INSERT/UPDATE/DELETE de clientes web.
CREATE FUNCTION sgm_internal.create_work_order(
    p_campaign_id uuid,
    p_team text,
    p_office text,
    p_location_label text,
    p_title text,
    p_os_ids text[]
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $sgm_ot$
DECLARE
    v_actor uuid;
    v_role text;
    v_ot uuid;
    v_os_ids text[];
    v_n integer;
    v_team text;
    v_office text;
    v_location text;
    v_title text;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL
       OR COALESCE(auth.jwt() ->> 'is_anonymous', 'false') <> 'false'
    THEN
        RAISE EXCEPTION 'SGM: autenticacao nao autorizada'
            USING ERRCODE = '42501';
    END IF;

    SELECT p.role INTO v_role
      FROM public.sgm_profiles AS p
     WHERE p.user_id = v_actor AND p.active IS TRUE;

    -- Autorizacao conservadora da 3D.1: apenas Gestor pode criar OT.
    -- Supervisor/Encarregado/Secretaria serao tratados nas etapas seguintes.
    IF v_role IS DISTINCT FROM 'gestor' THEN
        RAISE EXCEPTION 'SGM: perfil sem permissao para criar OT'
            USING ERRCODE = '42501';
    END IF;

    v_team := btrim(p_team);
    v_office := btrim(p_office);
    v_location := btrim(p_location_label);
    v_title := btrim(p_title);

    IF COALESCE(length(v_team), 0) NOT BETWEEN 1 AND 100
       OR COALESCE(length(v_office), 0) NOT BETWEEN 1 AND 100
       OR COALESCE(length(v_location), 0) NOT BETWEEN 1 AND 240
       OR COALESCE(length(v_title), 0) NOT BETWEEN 1 AND 240
    THEN
        RAISE EXCEPTION 'SGM: equipe, oficina, localidade ou titulo invalido'
            USING ERRCODE = '22023';
    END IF;

    IF p_campaign_id IS NULL
       OR NOT EXISTS (
            SELECT 1 FROM public.sgm_campaigns c WHERE c.id = p_campaign_id
       )
    THEN
        RAISE EXCEPTION 'SGM: campanha nao encontrada'
            USING ERRCODE = '23503';
    END IF;

    IF p_os_ids IS NULL OR COALESCE(cardinality(p_os_ids), 0) NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'SGM: informe de 1 a 100 OS distintas'
            USING ERRCODE = '22023';
    END IF;

    SELECT array_agg(btrim(u.os_id) ORDER BY u.ord)
      INTO v_os_ids
      FROM unnest(p_os_ids) WITH ORDINALITY AS u(os_id, ord);

    IF EXISTS (
        SELECT 1 FROM unnest(v_os_ids) AS x(os_id)
         WHERE x.os_id IS NULL OR x.os_id = ''
    ) OR (
        SELECT COUNT(DISTINCT x.os_id) FROM unnest(v_os_ids) AS x(os_id)
    ) <> cardinality(v_os_ids) THEN
        RAISE EXCEPTION 'SGM: OS vazia ou repetida na selecao'
            USING ERRCODE = '22023';
    END IF;

    SELECT COUNT(*) INTO v_n
      FROM public.sgm_orders AS o
     WHERE o.campaign_id = p_campaign_id AND o.os_id = ANY(v_os_ids);
    IF v_n <> cardinality(v_os_ids) THEN
        RAISE EXCEPTION 'SGM: a selecao contem OS inexistente na campanha'
            USING ERRCODE = '23503';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.sgm_work_order_orders AS l
         WHERE l.campaign_id = p_campaign_id AND l.os_id = ANY(v_os_ids)
    ) THEN
        RAISE EXCEPTION 'SGM: uma ou mais OS ja estao vinculadas a uma OT'
            USING ERRCODE = '23505';
    END IF;

    -- As tres insercoes seguintes ocorrem em UMA transacao da chamada RPC.
    -- Se houver colisao concorrente no vinculo, a PK desfaz toda a criacao.
    INSERT INTO public.sgm_work_orders
        (campaign_id, team, office, location_label, title, state, created_by)
    VALUES
        (p_campaign_id, v_team, v_office, v_location, v_title, 'rascunho', v_actor)
    RETURNING id INTO v_ot;

    INSERT INTO public.sgm_work_order_orders
        (campaign_id, os_id, work_order_id, linked_by)
    SELECT p_campaign_id, x.os_id, v_ot, v_actor
      FROM unnest(v_os_ids) AS x(os_id);

    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> cardinality(v_os_ids) THEN
        RAISE EXCEPTION 'SGM: falha ao vincular todas as OS'
            USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.sgm_operational_events
        (campaign_id, entity_kind, entity_key, action, before_state,
         after_state, actor_user_id)
    VALUES (
        p_campaign_id,
        'OT',
        v_ot::text,
        'criar_ot',
        NULL,
        jsonb_build_object(
            'id', v_ot,
            'state', 'rascunho',
            'team', v_team,
            'office', v_office,
            'location_label', v_location,
            'title', v_title,
            'os_ids', to_jsonb(v_os_ids)
        ),
        v_actor
    );

    RETURN v_ot;
END;
$sgm_ot$;

-- Retirar o EXECUTE automatico concedido a PUBLIC em funcoes novas.
REVOKE ALL ON FUNCTION sgm_internal.create_work_order(uuid,text,text,text,text,text[])
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION sgm_internal.create_work_order(uuid,text,text,text,text,text[])
    TO authenticated;

-- Ponto de entrada leve, com privilégio do invocador, para o RPC/PostgREST.
-- O SECURITY DEFINER fica EXCLUSIVAMENTE em sgm_internal (nao exposto).
CREATE FUNCTION public.sgm_criar_ot(
    p_campaign_id uuid,
    p_team text,
    p_office text,
    p_location_label text,
    p_title text,
    p_os_ids text[]
) RETURNS uuid
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $rpc$
    SELECT sgm_internal.create_work_order(
        p_campaign_id, p_team, p_office, p_location_label, p_title, p_os_ids
    );
$rpc$;

REVOKE ALL ON FUNCTION public.sgm_criar_ot(uuid,text,text,text,text,text[])
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sgm_criar_ot(uuid,text,text,text,text,text[])
    TO authenticated;

-- Nenhum GRANT nas tabelas operacionais; os dados originais nao sao alterados.
COMMIT;
