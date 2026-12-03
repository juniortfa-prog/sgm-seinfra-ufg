-- SGM SEINFRA/UFG | V55.7 | Etapa 3C.2
-- Correcao: um apontamento deve referenciar uma OS vinculada a sua OT.
-- Executar SOMENTE em homologacao local antes de considerar implantacao remota.
-- Criar um NOVO arquivo de migracao pelo Supabase CLI e copiar este conteudo.
-- Nao editar a migracao 3B ja aplicada.

BEGIN;

-- Verifica dados preexistentes antes de instalar a restricao.
-- Uma associacao divergente faz a migracao falhar integralmente.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM public.sgm_execution_entries e
          LEFT JOIN public.sgm_work_order_orders l
            ON l.campaign_id = e.campaign_id
           AND l.os_id = e.os_id
           AND l.work_order_id = e.work_order_id
         WHERE l.os_id IS NULL
    ) THEN
        RAISE EXCEPTION 'SGM: ha apontamentos com OS/OT divergentes; revisar antes de aplicar a FK';
    END IF;
END;
$$;

-- A FK composta exige uma chave unica correspondente na tabela de vinculos.
-- A PK existente (campaign_id, os_id) continua impedindo OS em duas OT.
ALTER TABLE public.sgm_work_order_orders
    ADD CONSTRAINT sgm_work_order_orders_execution_ref_uq
    UNIQUE (campaign_id, os_id, work_order_id);

-- Nao basta OS e OT existirem separadamente: o trio deve estar vinculado.
ALTER TABLE public.sgm_execution_entries
    ADD CONSTRAINT sgm_execution_entries_os_ot_link_fk
    FOREIGN KEY (campaign_id, os_id, work_order_id)
    REFERENCES public.sgm_work_order_orders(campaign_id, os_id, work_order_id)
    ON UPDATE RESTRICT
    ON DELETE RESTRICT;

-- NOTA FUNCIONAL: enquanto houver apontamentos para o vinculo, o PostgreSQL
-- impedira exclusao ou troca da OT vinculada a essa OS. Isso preserva
-- rastreabilidade; futura reagrupacao deve considerar historico de vinculos.
-- Nenhum GRANT, POLICY, RPC ou acesso web e criado nesta migracao.
-- Tabelas historicas e dados originais permanecem sem alteracoes.
COMMIT;
