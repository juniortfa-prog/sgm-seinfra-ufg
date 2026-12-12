import test from 'node:test';
import assert from 'node:assert/strict';
import { validarBancoOS, consultarBancoOS } from '../src/sgm_programacao_adapter.mjs';

const campaign = '00000000-0000-4000-8000-000000000001';
const open = {
  campaign_id: campaign,
  count: 2,
  items: [
    { os_id: 'OS-001', progress_state: 'pendente', work_order_id: null, work_order_state: null },
    { os_id: 'OS-002', progress_state: 'nao_executada', work_order_id: '00000000-0000-4000-8000-000000000002', work_order_state: 'rascunho' },
  ],
};

test('Banco de OS valida demandas abertas e identifica vínculos de OT', () => {
  const rows = validarBancoOS(open, campaign);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].work_order_id, null);
  assert.equal(rows[1].work_order_state, 'rascunho');
});

test('Banco de OS rejeita campanha divergente, contagem incorreta e OS duplicada', () => {
  assert.throws(() => validarBancoOS(open, '00000000-0000-4000-8000-000000000009'), /inválida/);
  assert.throws(() => validarBancoOS({ ...open, count: 3 }, campaign), /inválida/);
  assert.throws(() => validarBancoOS({ ...open, items: [...open.items, open.items[0]], count: 3 }, campaign), /duplicada/);
  assert.throws(() => validarBancoOS({ ...open, items: [{ ...open.items[0], progress_state: 'concluida' }], count: 1 }, campaign), /inconsistente/);
});

test('consulta Banco de OS chama somente a RPC autenticada da campanha', async () => {
  let chamada;
  const client = { rpc: async (nome, args) => {
    chamada = { nome, args };
    return { data: open, error: null };
  }};
  const rows = await consultarBancoOS(client, campaign);
  assert.equal(chamada.nome, 'sgm_consultar_banco_os');
  assert.deepEqual(chamada.args, { p_campaign_id: campaign });
  assert.equal(rows.length, 2);
});

test('consulta Banco de OS propaga falha da RPC sem simular dados', async () => {
  const client = { rpc: async () => ({ data: null, error: { message: 'permission denied' } }) };
  await assert.rejects(() => consultarBancoOS(client, campaign), /consulta do Banco de OS recusada/);
});
