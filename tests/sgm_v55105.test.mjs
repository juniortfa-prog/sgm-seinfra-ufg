// V55.105 — Refrigeração: fila completa na programação da semana e divisão de OT acima de 8 h.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dividirOt } from '../src/sgm_operacao_ot.mjs';

const ler = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const ponte = ler('src/sgm_operacao_ponte.mjs');
const host = ler('src/sgm_operacao.mjs');
const mig = ler('supabase/migrations/20261218130000_sgm_v55105_dividir_ot.sql');
const C = '11111111-1111-4111-8111-111111111111', OT = '22222222-2222-4222-8222-222222222222';

test('programação da semana: refrigeração sai do plano antigo e usa todas as OS abertas sem OT', () => {
  assert.match(ponte, /if\(ehRefrig\(job\.office\)\)continue;/);
  assert.match(ponte, /ehRefrig\(row\.office\)&&isPlanningRow\(row\)&&row\.date>=cut\(\)&&canSchedule\(row\)/); // V55.108
  // Preventivas entram junto (opção B): a fila nova não exclui v543DeferredRefrig.
  const fila = ponte.slice(ponte.indexOf('V55.105 — Refrigeração: todas as OS'), ponte.indexOf('Inclui também as OT que o cálculo legado'));
  assert.doesNotMatch(fila, /v543DeferredRefrig/);
  assert.match(fila, /horas\+hh>JORNADA_REFRIG/);
  assert.match(ponte, /if\(a\.ordem!=null&&b\.ordem!=null\)return a\.ordem-b\.ordem;/);
});

test('Kanban: aviso acima de 8 h e botão Dividir liberado no bloqueio de botões', () => {
  assert.match(ponte, /uma frente faz 8 h por dia/);
  assert.match(ponte, /\[data-sgm-gerar-semana\],\[data-sgm-dividir-ot\]'\)/);
  assert.match(ponte, /type: 'SGM_OP_DIVIDIR_OT', workOrderId: otId, expectedRevision: d\.info\.revision, lotes/);
  assert.match(host, /SGM_OP_DIVIDIR_OT: 'kanban'/);
});

test('dividirOt valida antes de chamar o banco e repassa a revisão', async () => {
  const chamadas = [];
  const client = { rpc: async (n, a) => { chamadas.push([n, a]); return { data: { ficaram: 2, novas: ['x'] }, error: null }; } };
  await assert.rejects(dividirOt(client, C, { workOrderId: 'x', expectedRevision: 1, lotes: [['A']] }), /OT inválida/);
  await assert.rejects(dividirOt(client, C, { workOrderId: OT, expectedRevision: 0, lotes: [['A']] }), /Revisão/);
  await assert.rejects(dividirOt(client, C, { workOrderId: OT, expectedRevision: 2, lotes: [[]] }), /Divisão inválida/);
  assert.equal(chamadas.length, 0);
  const r = await dividirOt(client, C, { workOrderId: OT, expectedRevision: 2, lotes: [['A', 'B'], ['C']] });
  assert.equal(r.ficaram, 2);
  assert.deepEqual(chamadas[0], ['sgm_dividir_ot', { p_campaign_id: C, p_work_order_id: OT, p_expected_revision: 2, p_lotes: [['A', 'B'], ['C']] }]);
});

test('migração V55.105: perfil, revisão, OS sem atendimento e auditoria', () => {
  assert.match(mig, /v_role NOT IN \('gestor', 'supervisor'\)/);
  assert.match(mig, /v_ot\.revision <> p_expected_revision/);
  assert.match(mig, /so OS ainda sem atendimento podem mudar de OT/);
  assert.match(mig, /'dividir_ot'/);
  assert.match(mig, /SECURITY INVOKER/);
  assert.doesNotMatch(mig, /GRANT[^;]*\banon\b/);
});

test('Sem localização: aceitar em lote o local sugerido; local explícito deixa de contar como pendente', async () => {
  const { aceitarLocaisSugeridos } = await import('../src/sgm_local_os.mjs');
  const locais = ler('supabase/migrations/20261218140000_sgm_v55105_aceitar_locais_sugeridos.sql');
  assert.match(ponte, /building:row\.territoryReview===true\|\|!building\|\|PLACEHOLDER_LOCAL\.test\(building\)/);
  assert.match(ponte, /data-sgmt-aceitar/);
  assert.match(ponte, /type:'SGM_OP_ACEITAR_LOCAIS',itens/);
  assert.match(host, /m\.type === 'SGM_OP_ACEITAR_LOCAIS'/);
  assert.match(host, /s\.verComo \|\| !PERFIS_CORRIGIR_LOCAL\.includes\(s\.role\)/);
  assert.match(locais, /'aceitar_local_sugerido', v_antes, v_novo/);
  assert.match(locais, /sem campus: fica para corrigir/);
  assert.doesNotMatch(locais, /GRANT[^;]*\banon\b/);
  // Divide em partes de 500 e ignora textos inválidos antes de chamar o banco.
  const partes = [];
  const client = { rpc: async (n, a) => { partes.push(a.p_itens.length); return { data: { aceitas: a.p_itens.length, catalogo: 0, ignoradas: 0, itens: [] }, error: null }; } };
  const cat = { localities: [], buildings: [], blocks: [] };
  const itens = Array.from({ length: 1201 }, (_, i) => ({ os_id: 'OS' + i, texto: 'Prédio ' + i })).concat([{ os_id: 'X', texto: '' }]);
  const r = await aceitarLocaisSugeridos(client, C, cat, itens);
  assert.deepEqual(partes, [500, 500, 201]);
  assert.equal(r.aceitas, 1201);
  await assert.rejects(aceitarLocaisSugeridos(client, C, cat, [{ os_id: 'A', texto: '' }]), /Nenhuma OS/);
});

test('V55.106: equipe pela localidade do catálogo; "campus a definir" conta como campus não identificado', () => {
  const m = ler('supabase/migrations/20261221150000_sgm_v55106_equipe_localidade.sql');
  assert.match(ponte, /nao informad\|a definir\/i\.test\(site\)/);
  assert.match(m, /nullif\(v_loc ->> 'team', ''\)/);
  assert.match(m, /'%tome pinto%'/);
  assert.match(m, /'atribuir_equipe_localidade', v_os\.reconciled_location, v_novo, v_actor/);
});

test('V55.106: cartão OS concluídas mostra as conclusões fora do recorte', () => {
  const ref = ler('referencia/SGM_V55_14_interface_sem_dados.html');
  assert.match(ref, /foraRecorte=Object\.entries\(execution\)\.filter/);
  assert.match(ref, /fora do recorte \(\$\{fmt\(done\+foraRecorte\)\} no total\)/);
});

test('V55.107: OT sem OS não trava a programação; encerrar pela ficha tira a OT vazia do roteiro', async () => {
  const { validarProgramacao } = await import('../src/sgm_programacao_adapter.mjs');
  const m = ler('supabase/migrations/20261229100000_sgm_v55107_ot_sem_os.sql');
  const item = { work_order_id: 'a', sequence: 1, title: 'T', location_label: 'L', team: 'Equipe 2', office: 'Elétrica', revision: 1, os_count: 0, os_ids: [], state: 'em_execucao' };
  const p = { campaign_id: 'c', from: '2026-12-28', to: '2026-12-31', route_count: 1, item_count: 1,
    routes: [{ id: 'r', planned_for: '2026-12-28', team: 'Equipe 2', office: 'Elétrica', review: 'rascunho', revision: 1, items: [item] }] };
  assert.doesNotThrow(() => validarProgramacao(p));
  assert.match(m, /IF v_restantes = 0 THEN/);
  assert.match(m, /'corrigir_ot_sem_os'/);
});

test('V55.108: Supervisor gera OT e vincula OS pelo Banco de OS', () => {
  const m = ler('supabase/migrations/20261229110000_sgm_v55108_supervisor_gera_ot.sql');
  assert.match(ponte, /const podeGerarOT = \(\) => \['Gestor', 'Supervisor', 'Encarregado'\]\.includes\(papelRotulo\);/);
  assert.match(ponte, /const podeGerar = podeGerarOT\(\)/);
  assert.match(host, /Somente Gestor, Supervisor ou Encarregado geram OT/);
  assert.equal((m.match(/IN \('gestor', ?'supervisor'\)/g) || []).length, 3);
});

test('V55.109: Supervisor e Encarregado geram a programação da semana (por equipe e oficina)', () => {
  const m = ler('supabase/migrations/20261229120000_sgm_v55109_programacao_supervisor_encarregado.sql');
  assert.match(ponte, /if\(tab!==22 \|\| pendente \|\| !podeGerarOT\(\)\)return;/);
  assert.match(ponte, /Escolha a Equipe e a Oficina no filtro do Kanban/);
  assert.match(host, /'gestor', 'supervisor', 'encarregado'\]\.includes\(s\.role\) \|\| s\.verComo/);
  assert.match(m, /v_role = 'encarregado' AND NOT sgm_internal\.in_scope/);
  assert.match(m, /IF v_role IN \('supervisor','encarregado'\) AND NOT EXISTS/);
  assert.doesNotMatch(m, /somente supervisor ou gestor cria roteiro/);
});

test('V55.110: geração automática da semana no banco (segunda 04:00) com relatório e capacidade', async () => {
  const { consultarGeracaoSemana, salvarCapacidade } = await import('../src/sgm_operacao_ot.mjs');
  const m = ler('supabase/migrations/20261229140000_sgm_v55110_geracao_semana_automatica.sql');
  assert.match(m, /cron\.schedule\('sgm-geracao-semana', '0 7 \* \* 1'/);
  assert.match(m, /REVOKE ALL ON TABLE public\.sgm_geracao_semana FROM PUBLIC, anon, authenticated/);
  assert.match(m, /REVOKE ALL ON FUNCTION sgm_internal\.gerar_semana_automatica\(uuid, date, text\) FROM PUBLIC, anon, authenticated;/);
  assert.doesNotMatch(m, /GRANT EXECUTE ON FUNCTION sgm_internal\.gerar_semana_automatica/);
  assert.doesNotMatch(m, /GRANT[^;]*\banon\b/);
  assert.match(ponte, /function painelGeracaoSemana\(shell\)/);
  assert.match(host, /m\.type === 'SGM_OP_CAPACIDADE'/);
  assert.equal(await consultarGeracaoSemana({ rpc: async () => ({ data: null, error: { message: 'x' } }) }, C), null);
  await assert.rejects(salvarCapacidade({ rpc: async () => ({}) }, C, { team: 'Equipe 3', office: 'X', frentes: 1 }), /Capacidade inválida/);
  await assert.rejects(salvarCapacidade({ rpc: async () => ({}) }, C, { team: 'Equipe 1', office: 'Elétrica', frentes: 31 }), /Capacidade inválida/);
});
