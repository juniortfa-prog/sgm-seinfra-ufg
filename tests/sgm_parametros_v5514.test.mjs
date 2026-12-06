import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  validarParametros, consultarParametros, conferirInicioServico, definirInicioServico,
} from '../src/sgm_parametros.mjs';
import { documentoV55 } from '../src/sgm_v55_boot.mjs';
import { validarProgramacao, validarOtSemRoteiro } from '../src/sgm_programacao_adapter.mjs';

const C = '11111111-2222-4333-8444-555555555555';
const resposta = (extra = {}) => ({ campaign_id: C, service_start: '2026-12-07',
  start_confirmed: true, revision: 1, updated_at: '2026-12-03T20:00:00Z', can_edit: true, ...extra });

function clienteFalso(respostas) {
  const chamadas = [];
  return { chamadas, rpc: async (nome, args) => { chamadas.push([nome, args]); return respostas.shift(); } };
}

test('V55.14: parâmetro de início validado e convertido para a interface', () => {
  assert.deepEqual(validarParametros(resposta(), C),
    { serviceStart: '2026-12-07', startConfirmed: true, revision: 1, canEdit: true, aprovacaoObrigatoria: true });
  assert.deepEqual(validarParametros(resposta({ service_start: null, start_confirmed: false, revision: 0 }), C),
    { serviceStart: null, startConfirmed: false, revision: 0, canEdit: true, aprovacaoObrigatoria: true });
  assert.throws(() => validarParametros(resposta({ service_start: '2026-12-05' }), C), /inválida/); // sábado
  assert.throws(() => validarParametros(resposta({ campaign_id: 'outra' }), C), /inválidos/);
  assert.throws(() => validarParametros(resposta({ revision: 0 }), C), /inconsistente/);
});

test('V55.14: pedido de nova data conferido antes de enviar', () => {
  assert.deepEqual(conferirInicioServico({ data: '2026-12-07', confirmado: true, revisao: 1 }),
    { data: '2026-12-07', confirmado: true, revisao: 1 });
  assert.throws(() => conferirInicioServico({ data: '2026-12-06', confirmado: true, revisao: 1 }), /dia útil/);
  assert.throws(() => conferirInicioServico({ data: '2031-01-06', confirmado: true, revisao: 1 }), /intervalo/);
  assert.throws(() => conferirInicioServico({ data: '2026-12-07', confirmado: 'sim', revisao: 1 }), /confirmada/);
  assert.throws(() => conferirInicioServico({ data: '2026-12-07', confirmado: true, revisao: -1 }), /revisão/);
});

test('V55.14: gravação usa a RPC oficial e relê o valor gravado', async () => {
  const cliente = clienteFalso([
    { data: { campaign_id: C, service_start: '2026-12-14', start_confirmed: false, revision: 2, changed: true } },
    { data: resposta({ service_start: '2026-12-14', start_confirmed: false, revision: 2 }) },
  ]);
  const r = await definirInicioServico(cliente, C, { data: '2026-12-14', confirmado: false, revisao: 1 });
  assert.equal(r.serviceStart, '2026-12-14');
  assert.equal(r.revision, 2);
  assert.deepEqual(cliente.chamadas[0], ['sgm_definir_inicio_servico',
    { p_campaign_id: C, p_service_start: '2026-12-14', p_confirmed: false, p_expected_revision: 1 }]);
  assert.equal(cliente.chamadas[1][0], 'sgm_consultar_parametros');
});

test('V55.14: conflito de revisão e falta de permissão viram códigos próprios', async () => {
  const conflito = clienteFalso([{ error: { code: '40001', message: 'SGM: a data de inicio foi alterada por outra pessoa; recarregue' } }]);
  await assert.rejects(definirInicioServico(conflito, C, { data: '2026-12-07', confirmado: true, revisao: 1 }),
    e => e.code === 'SGM_CONFLITO_REVISAO');
  const negado = clienteFalso([{ error: { code: '42501', message: 'SGM: somente o gestor altera a data de inicio do servico' } }]);
  await assert.rejects(definirInicioServico(negado, C, { data: '2026-12-07', confirmado: true, revisao: 1 }),
    e => e.code === 'SGM_SEM_PERMISSAO' && /gestor/.test(e.message));
  const leitura = clienteFalso([{ error: { message: 'x' } }]);
  await assert.rejects(consultarParametros(leitura, C), /recusada/);
});

test('V55.14: documento recebe a data do banco e a interface usa o parâmetro', () => {
  const template = readFileSync(new URL('../referencia/SGM_V55_14_interface_sem_dados.html', import.meta.url), 'utf8');
  const base = { refdate: '2026-11-09', rows: [{ id: 'X1' }], sites: [], staff: [] };
  const html = documentoV55(template, base, 'gestor',
    { inicio: { serviceStart: '2026-12-07', startConfirmed: true, revision: 3, canEdit: true } });
  const dados = JSON.parse(html.match(/<script id="data" type="application\/json">([^<]*)<\/script>/)[1]);
  assert.deepEqual(
    [dados.integration.serviceStart, dados.integration.startConfirmed, dados.integration.startRevision, dados.integration.startEditable],
    ['2026-12-07', true, 3, true]);
  assert.match(html, /SGM_INICIO_SOLICITAR_V5514/);
  assert.match(html, /SGM_INICIO_ATUALIZADO_V5514/);
  assert.doesNotMatch(html, /return eval\(|eval\(n/);
  // Sem a data (homologação), o documento continua como antes.
  const semData = documentoV55(template, base, 'gestor');
  assert.doesNotMatch(semData.match(/<script id="data"[^>]*>([^<]*)</)[1], /serviceStart/);
  assert.throws(() => documentoV55(template, base, 'gestor', { inicio: { serviceStart: '07/12/2026' } }), /inválida/);
});

test('V55.14: programação aceita os_ids coerentes e recusa divergentes', () => {
  const p = (os_ids) => ({ campaign_id: C, from: '2026-12-07', to: '2026-12-11', route_count: 1, item_count: 1,
    routes: [{ id: 'r1', planned_for: '2026-12-07', team: 'Equipe 1', office: 'Elétrica', review: 'rascunho', revision: 1,
      items: [{ work_order_id: 'w1', sequence: 1, title: 'OT', location_label: 'Prédio', team: 'Equipe 1',
        office: 'Elétrica', revision: 1, os_count: 2, state: 'rascunho', ...(os_ids ? { os_ids } : {}) }] }] });
  assert.ok(validarProgramacao(p(['A', 'B'])));
  assert.ok(validarProgramacao(p()));
  assert.throws(() => validarProgramacao(p(['A'])), /vínculo/);
  assert.throws(() => validarProgramacao(p(['A', 'A'])), /vínculo/);
});

test('V55.14: OT sem roteiro validadas', () => {
  const item = { work_order_id: 'w9', title: 'OT', location_label: 'Prédio', team: 'Equipe 2',
    office: 'Hidráulica', state: 'rascunho', revision: 1, os_ids: ['OS-1'] };
  assert.equal(validarOtSemRoteiro({ campaign_id: C, count: 1, items: [item] }, C).length, 1);
  assert.throws(() => validarOtSemRoteiro({ campaign_id: C, count: 1, items: [{ ...item, os_ids: [] }] }, C), /inconsistente/);
  assert.throws(() => validarOtSemRoteiro({ campaign_id: C, count: 1, items: [{ ...item, state: 'concluida' }] }, C), /inconsistente/);
  assert.throws(() => validarOtSemRoteiro({ campaign_id: C, count: 2, items: [item] }, C), /inválida/);
});
