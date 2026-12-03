-- SGM SEINFRA/UFG — V55.7 — Etapa 3B
-- MODELO PARA MIGRACAO CONTROLADA. Testar em ambiente isolado antes de producao.
-- Projeto alvo: sgm-seinfra-ufg (whjvmlcdomtmmgdzdheu).
-- Carga historica existente e mantida sem alteracoes.
-- Tabelas novas ficam SEM acesso da Data API (sem GRANT/politicas para web).
-- Nao habilita escrita pelo navegador. Nao cria RPC de escrita.

begin;

-- A OT e uma entidade nova. A OS historica nao e modificada.
create table public.sgm_work_orders (
    id uuid primary key default gen_random_uuid(),
    campaign_id uuid not null references public.sgm_campaigns(id),
    team text not null check (btrim(team) <> ''),
    office text not null check (btrim(office) <> ''),
    location_label text not null check (btrim(location_label) <> ''),
    title text not null check (btrim(title) <> ''),
    state text not null default 'rascunho'
        check (state in ('rascunho','programada','em_execucao','concluida','cancelada')),
    revision bigint not null default 1 check (revision > 0),
    created_by uuid not null references auth.users(id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (campaign_id, id)
);

-- Uma OS possui no maximo uma OT atual. Alteracoes futuras devem ser
-- transacionais e registrar um evento antes de substituir o vinculo.
create table public.sgm_work_order_orders (
    campaign_id uuid not null,
    os_id text not null,
    work_order_id uuid not null,
    linked_by uuid not null references auth.users(id),
    linked_at timestamptz not null default now(),
    primary key (campaign_id, os_id),
    foreign key (campaign_id, os_id)
        references public.sgm_orders(campaign_id, os_id),
    foreign key (campaign_id, work_order_id)
        references public.sgm_work_orders(campaign_id, id)
);
create index sgm_work_order_orders_ot_idx
    on public.sgm_work_order_orders(campaign_id, work_order_id);

-- Roteiro compartilhado por equipe/oficina/data. Revisao e aprovacao
-- deverao ser controladas pelo servico transacional da proxima etapa.
create table public.sgm_routes (
    id uuid primary key default gen_random_uuid(),
    campaign_id uuid not null references public.sgm_campaigns(id),
    planned_for date not null,
    team text not null check (btrim(team) <> ''),
    office text not null check (btrim(office) <> ''),
    review text not null default 'rascunho'
        check (review in ('rascunho','revisar','aprovado')),
    revision bigint not null default 1 check (revision > 0),
    approved_by uuid references auth.users(id),
    approved_at timestamptz,
    created_by uuid not null references auth.users(id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check ((approved_by is null) = (approved_at is null)),
    check ((review = 'aprovado') = (approved_by is not null)),
    unique (campaign_id, id)
);
create index sgm_routes_calendar_idx
    on public.sgm_routes(campaign_id, planned_for, team, office);

-- Fonte unica de verdade para posicao ATUAL da OT no Kanban/Agenda.
-- Mover cartao exige UPDATE deste registro, nunca INSERT duplicado.
create table public.sgm_route_items (
    campaign_id uuid not null,
    work_order_id uuid not null,
    route_id uuid not null,
    sequence integer not null check (sequence > 0),
    start_at time without time zone,
    end_at time without time zone,
    placed_by uuid not null references auth.users(id),
    placed_at timestamptz not null default now(),
    primary key (campaign_id, work_order_id),
    unique (campaign_id, route_id, sequence),
    foreign key (campaign_id, work_order_id)
        references public.sgm_work_orders(campaign_id, id),
    foreign key (campaign_id, route_id)
        references public.sgm_routes(campaign_id, id),
    check (start_at is null or end_at is null or start_at < end_at)
);
create index sgm_route_items_route_idx
    on public.sgm_route_items(campaign_id, route_id, sequence);

-- Estado atual por OS, separado de sgm_orders.original_os.
create table public.sgm_order_progress (
    campaign_id uuid not null,
    os_id text not null,
    state text not null default 'pendente'
        check (state in ('pendente','programada','em_execucao','concluida','nao_executada')),
    note text,
    closed_by uuid references auth.users(id),
    closed_at timestamptz,
    updated_by uuid not null references auth.users(id),
    updated_at timestamptz not null default now(),
    revision bigint not null default 1 check (revision > 0),
    primary key (campaign_id, os_id),
    foreign key (campaign_id, os_id)
        references public.sgm_orders(campaign_id, os_id),
    check ((state = 'concluida') =
           (closed_by is not null and closed_at is not null))
);
create index sgm_order_progress_state_idx
    on public.sgm_order_progress(campaign_id, state);

-- Uma OT pode receber atendimentos parciais em dias diferentes.
-- A posicao atual continua unica em sgm_route_items. Cada atendimento
-- conserva referencia a OS, OT, dia e autor. Reabrir nao apaga apontamentos.
create table public.sgm_execution_entries (
    id bigint generated always as identity primary key,
    campaign_id uuid not null,
    work_order_id uuid not null,
    os_id text not null,
    work_day date not null,
    started_at time without time zone,
    ended_at time without time zone,
    outcome text not null check (outcome in
        ('visita','parcial','concluida','nao_executada')),
    note text,
    recorded_by uuid not null references auth.users(id),
    recorded_at timestamptz not null default now(),
    foreign key (campaign_id, work_order_id)
        references public.sgm_work_orders(campaign_id, id),
    foreign key (campaign_id, os_id)
        references public.sgm_orders(campaign_id, os_id),
    check (started_at is null or ended_at is null or started_at < ended_at)
);
create index sgm_execution_entries_os_date_idx
    on public.sgm_execution_entries(campaign_id, os_id, work_day desc, id desc);
create index sgm_execution_entries_ot_date_idx
    on public.sgm_execution_entries(campaign_id, work_order_id, work_day desc, id desc);

-- Auditoria append-only por operacoes futuras, com os estados anterior
-- e posterior. A imutabilidade logica/atomicidade sera aplicada no backend;
-- nesta etapa nao ha caminho de escrita exposto ao usuario autenticado.
create table public.sgm_operational_events (
    id bigint generated always as identity primary key,
    campaign_id uuid not null references public.sgm_campaigns(id),
    entity_kind text not null check (entity_kind in
        ('OT','VINCULO_OS_OT','ROTEIRO','AGENDA','OS','EXECUCAO','TERRITORIO')),
    entity_key text not null check (btrim(entity_key) <> ''),
    action text not null check (btrim(action) <> ''),
    before_state jsonb,
    after_state jsonb,
    actor_user_id uuid not null references auth.users(id),
    recorded_at timestamptz not null default now(),
    transaction_id bigint not null default txid_current()
);
create index sgm_operational_events_entity_idx
    on public.sgm_operational_events(campaign_id, entity_kind, entity_key, recorded_at desc);

-- RLS e revogacao explicita na MESMA transacao que cria os objetos.
-- SEM politica: permissao zero para usuarios web ate integrar operacoes.
alter table public.sgm_work_orders enable row level security;
alter table public.sgm_work_order_orders enable row level security;
alter table public.sgm_routes enable row level security;
alter table public.sgm_route_items enable row level security;
alter table public.sgm_order_progress enable row level security;
alter table public.sgm_execution_entries enable row level security;
alter table public.sgm_operational_events enable row level security;

revoke all privileges on table
    public.sgm_work_orders,
    public.sgm_work_order_orders,
    public.sgm_routes,
    public.sgm_route_items,
    public.sgm_order_progress,
    public.sgm_execution_entries,
    public.sgm_operational_events
    from public, anon, authenticated;

revoke all privileges on sequence
    public.sgm_execution_entries_id_seq,
    public.sgm_operational_events_id_seq
    from public, anon, authenticated;

-- Nenhum GRANT ou POLICY de leitura/escrita sera instalado agora.
-- Tabelas historicas e perfis NAO SAO ALTERADOS.
commit;
