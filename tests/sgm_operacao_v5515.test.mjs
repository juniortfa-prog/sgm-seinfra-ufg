import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { montarPropostasOT, injetarPonteOperacao, rotuloCurto } from '../src/sgm_operacao_ponte.mjs';
import { conferirPropostas, gerarOtsLote, moverOtParaDia, reabrirRoteiro, desfazerOts, periodoOperacao, mensagemDoBanco, janelaExecucao, registrarLoteOS, carregarOperacao } from '../src/sgm_operacao_ot.mjs';
import { documentoV55 } from '../src/sgm_v55_boot.mjs';

const C = '11111111-2222-4333-8444-555555555555';
const W = '22222222-3333-4444-8555-666666666666';
const R = '33333333-4444-4555-8666-777777777777';
const dias = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
const job = (extra) => ({ dia: '2026-12-08', team: 'Equipe 1', office: 'Elétrica', building: 'Centro de Aulas A', osIds: ['A1', 'A2'], ...extra });

test('V55.15: propostas só da semana, sem OS já gravadas e sem dias passados', () => {
  const p = montarPropostasOT([
    job(), job({ dia: '2026-12-14', osIds: ['B1'] }), job({ dia: '2026-12-07', osIds: ['C1'] }),
    job({ team: 'Equipe a definir', osIds: ['D1'] }), job({ osIds: ['A1', 'E1'] }),
  ], { dias, inicio: '2026-12-07', hoje: '2026-12-08', usadas: ['E1'] });
  assert.equal(p.length, 1);
  assert.deepEqual(p[0], { team: 'Equipe 1', office: 'Elétrica', location_label: 'Centro de Aulas A',
    title: 'Elétrica · Centro de Aulas A', os_ids: ['A1', 'A2'], planned_for: '2026-12-08' });
});

test('V55.15: OT com mais de 100 OS é dividida', () => {
  const ids = Array.from({ length: 230 }, (_, i) => 'X' + i);
  const p = montarPropostasOT([job({ osIds: ids })], { dias, inicio: '2026-12-07', hoje: '2026-12-01', usadas: [] });
  assert.deepEqual(p.map(x => x.os_ids.length), [100, 100, 30]);
});

test('V55.15: conferência das propostas antes de enviar', () => {
  const ok = { team: 'Equipe 2', office: 'Hidráulica', location_label: 'Prédio', title: 'Hidráulica · Prédio', os_ids: ['1'], planned_for: '2026-12-08' };
  assert.equal(conferirPropostas([ok]).length, 1);
  assert.throws(() => conferirPropostas([]), /1 a 300/);
  assert.throws(() => conferirPropostas([{ ...ok, team: 'Equipe 3' }]), /inválida/);
  assert.throws(() => conferirPropostas([{ ...ok, planned_for: '2026-12-12' }]), /inválida/); // sábado
  assert.throws(() => conferirPropostas([ok, { ...ok }]), /mesma OS/);
});

function cliente(respostas) {
  const chamadas = [];
  return { chamadas, rpc: async (nome, args) => { chamadas.push([nome, args]); return respostas.shift(); } };
}

test('V55.15: gerar OT em lote chama a RPC única e confere a resposta', async () => {
  const p = [{ team: 'Equipe 1', office: 'Elétrica', location_label: 'A', title: 'Elétrica · A', os_ids: ['1', '2'], planned_for: '2026-12-08' }];
  const c = cliente([{ data: { campaign_id: C, created: 1, placed: 1, items: [{ work_order_id: W }] } }]);
  const r = await gerarOtsLote(c, C, p);
  assert.equal(r.created, 1);
  assert.equal(c.chamadas[0][0], 'sgm_gerar_ots_lote');
  const recusa = cliente([{ error: { code: '23505', message: 'SGM: uma ou mais OS ja estao vinculadas a uma OT' } }]);
  await assert.rejects(gerarOtsLote(recusa, C, p), /Uma ou mais OS ja estao vinculadas a uma OT\./);
});

test('V55.15: mover e reabrir usam as RPCs homologadas', async () => {
  const c = cliente([{ data: { work_order_id: W, planned_for: '2026-12-08', route_id: R, route_created: true, changed: true } }]);
  const r = await moverOtParaDia(c, C, { workOrderId: W, date: '2026-12-08', expectedRevision: 1 });
  assert.equal(r.route_created, true);
  assert.equal(c.chamadas[0][0], 'sgm_mover_ot_para_dia');
  await assert.rejects(moverOtParaDia(c, C, { workOrderId: W, date: '2026-12-12', expectedRevision: 1 }), /Sábado/);
  const conflito = cliente([{ error: { code: '40001', message: 'SGM: revisao desatualizada; recarregue a OT' } }]);
  await assert.rejects(moverOtParaDia(conflito, C, { workOrderId: W, date: '2026-12-08', expectedRevision: 1 }), e => e.code === 'SGM_CONFLITO_REVISAO');
  const re = cliente([{ data: { route_id: R, review: 'revisar', revision: 3, changed: true } }]);
  await reabrirRoteiro(re, C, { routeId: R, expectedRevision: 2, reason: 'Ajuste de equipe para emergência' });
  await assert.rejects(reabrirRoteiro(re, C, { routeId: R, expectedRevision: 2, reason: 'curta' }), /10 a 500/);
});

test('V55.15: período começa na segunda da semana do início e cobre 90 dias', () => {
  assert.deepEqual(periodoOperacao('2026-12-07', '2026-12-03'), { from: '2026-12-07', to: '2027-03-07' });
  assert.deepEqual(periodoOperacao('2026-12-09', '2026-12-03'), { from: '2026-12-07', to: '2027-03-07' });
  assert.deepEqual(periodoOperacao(null, '2026-12-03'), { from: '2026-11-30', to: '2027-02-28' });
  assert.equal(mensagemDoBanco({ message: 'x' }, 'Padrão.').message, 'Padrão.');
});

test('V55.15: ponte operacional injetada com origem da nuvem e perfil', () => {
  const template = readFileSync(new URL('../referencia/SGM_V55_14_interface_sem_dados.html', import.meta.url), 'utf8');
  const base = { refdate: '2026-11-09', rows: [{ id: 'X1' }], sites: [], staff: [] };
  const doc = documentoV55(template, base, 'encarregado');
  const canal = '44444444-5555-4666-8777-888888888888';
  const html = injetarPonteOperacao(doc, 'https://sgm-seinfra-ufg.vercel.app', canal, 'encarregado');
  assert.match(html, /id="sgm-operacao-ponte"/);
  assert.match(html, /"Encarregado",\(function montarPropostasOT/);
  assert.ok(injetarPonteOperacao(doc, 'http://localhost:5173', canal, 'gestor'));
  assert.throws(() => injetarPonteOperacao(doc, 'http://evil.example', canal, 'gestor'), /origem/);
  assert.throws(() => injetarPonteOperacao(doc, 'https://x.app', canal, 'admin'), /perfil/);
  assert.throws(() => injetarPonteOperacao(html, 'https://x.app', canal, 'gestor'), /já foi instalada/);
  assert.equal(rotuloCurto('OT', W), 'OT-22222222');
});

test('V55.16: desfazer OT exige motivo, revisão e confere a resposta', async () => {
  const itens = [{ work_order_id: W, revision: 2 }];
  const c = cliente([{ data: { campaign_id: C, cancelled: 1, routes_touched: 1 } }]);
  const r = await desfazerOts(c, C, itens, 'Agrupamento refeito pela gestão');
  assert.equal(r.cancelled, 1);
  assert.deepEqual(c.chamadas[0], ['sgm_desfazer_ots', { p_campaign_id: C, p_items: itens, p_reason: 'Agrupamento refeito pela gestão' }]);
  await assert.rejects(desfazerOts(c, C, itens, 'curto'), /10 a 500/);
  await assert.rejects(desfazerOts(c, C, [...itens, ...itens], 'Motivo suficiente aqui'), /inválido/);
  const recusa = cliente([{ error: { code: '23514', message: 'SGM: a OT esta em roteiro aprovado; reabra o roteiro antes' } }]);
  await assert.rejects(desfazerOts(recusa, C, itens, 'Motivo suficiente aqui'), /roteiro aprovado/);
});

test('V55.17: janela de execução vai de 30 dias atrás até hoje', () => {
  assert.deepEqual(janelaExecucao('2026-12-07'), { from: '2026-11-07', to: '2026-12-07' });
  assert.throws(() => janelaExecucao('07/12/2026'), /inválida/);
});

test('V55.17: lote de OS usa a RPC homologada e recusa data futura', async () => {
  const lote = { requestId: '55555555-6666-4777-8888-999999999999', workOrderId: W, status: 'Concluída', day: '',
    hours: null, responsible: 'Encarregado', note: '', revision: 3, items: [{ os_id: 'M-1', os_revision: 0 }] };
  const c = cliente([{ data: { changed: true, work_order_id: W, outcome: 'concluida', count: 1, ot_revision: 5 } }]);
  const r = await registrarLoteOS(c, C, lote, '2026-12-07');
  assert.equal(r.count, 1);
  assert.equal(c.chamadas[0][0], 'sgm_registrar_lote_os');
  assert.equal(c.chamadas[0][1].p_work_day, '2026-12-07'); // sem data => hoje
  assert.equal(c.chamadas[0][1].p_outcome, 'concluida');
  await assert.rejects(registrarLoteOS(c, C, { ...lote, day: '2026-12-08' }, '2026-12-07'), /futura/);
});

test('V55.17: carregar operação inclui os alvos de execução da janela', async () => {
  const chamadas = [];
  const c = { rpc: async (nome, args) => { chamadas.push([nome, args]);
    if (nome === 'sgm_consultar_programacao') return { data: { campaign_id: C, from: args.p_from, to: args.p_to, route_count: 0, item_count: 0, routes: [] } };
    if (nome === 'sgm_consultar_ot_sem_roteiro') return { data: { campaign_id: C, count: 0, items: [] } };
    if (nome === 'sgm_consultar_banco_os') return { data: { campaign_id: C, count: 0, items: [] } };
    if (nome === 'sgm_resultados_globais') return { data: { campaign_id:C, items:[], route_total:0, ot_total:0, sem_roteiro_total:0 } };
    return { data: [] }; } };
  const p = await carregarOperacao(c, C, '2026-12-07', '2027-03-07', '2026-12-09');
  assert.deepEqual(p.execucao, []);
  assert.deepEqual(chamadas.find(x => x[0] === 'sgm_consultar_alvos_execucao')[1], { p_campaign_id: C, p_from: '2026-11-09', p_to: '2026-12-09' });
});

test('V55.18: ponte do iframe não depende de nomes externos (build minificado)', () => {
  const template = readFileSync(new URL('../referencia/SGM_V55_14_interface_sem_dados.html', import.meta.url), 'utf8');
  const doc = documentoV55(template, { refdate: '2026-11-09', rows: [{ id: 'X1' }], sites: [], staff: [] }, 'gestor');
  const html = injetarPonteOperacao(doc, 'https://sgm-seinfra-ufg.vercel.app', '44444444-5555-4666-8777-888888888888', 'gestor');
  const script = html.match(/<script id="sgm-operacao-ponte">([\s\S]*?)<\/script>/)[1];
  // A função auxiliar entra como argumento, nunca como constante global solta.
  assert.doesNotMatch(script, /^const /);
  assert.match(script, /^\(function ponteOperacao\(origemConfiavel, canalEsperado, papelRotulo, montarPropostasOT\)/);
  assert.match(script, /,\(function montarPropostasOT\(/);
});
