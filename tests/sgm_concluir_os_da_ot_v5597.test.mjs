import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { concluirOsDaOt } from '../src/sgm_operacao_ot.mjs';

const C = '11111111-1111-4111-8111-111111111111', OT = '22222222-2222-4222-8222-222222222222';

test('V55.97 concluirOsDaOt: valida e chama a RPC com as OS escolhidas e a devolução', async () => {
  let chamada;
  const client = { rpc: async (nome, args) => { chamada = { nome, args }; return { data: { concluidas: 2, devolvidas: 1, ot_state: 'concluida' } }; } };
  const r = await concluirOsDaOt(client, C, { ot: OT, os: ['A1', 'A2', 'A1'], dia: '2026-12-16', responsavel: ' Equipe ', devolver: true }, '2026-12-16');
  assert.equal(r.concluidas, 2);
  assert.equal(chamada.nome, 'sgm_concluir_os_da_ot');
  assert.deepEqual(chamada.args, { p_campaign_id: C, p_work_order_id: OT, p_os_ids: ['A1', 'A2'], p_work_day: '2026-12-16', p_responsible: 'Equipe', p_devolver: true });
  await assert.rejects(concluirOsDaOt(client, C, { ot: OT, os: [], dia: '2026-12-16' }, '2026-12-16'), /Marque ao menos uma OS/);
  await assert.rejects(concluirOsDaOt(client, C, { ot: OT, os: ['A1'], dia: '2026-12-17' }, '2026-12-16'), /futura/);
});

test('V55.97 Finalizar OT: número da OT abre o pop-up com as OS', () => {
  const s = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url), 'utf8');
  assert.match(s, /data-sgmc-ver="\$\{h\(x\.id\)\}"/);
  assert.match(s, /type: 'SGM_OP_CONCLUIR_OS_OT', ot: cot\.ver, os: \[\.\.\.cot\.verSel\]/);
  assert.match(readFileSync(new URL('../src/sgm_operacao.mjs', import.meta.url), 'utf8'), /SGM_OP_CONCLUIR_OS_OT: 'concluir'/);
});

test('V55.98 pop-up da OT: número da OS mostra os dados e abre a ficha completa', () => {
  const s = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url), 'utf8');
  assert.match(s, /data-sgmc-ver-ficha="\$\{h\(l\.id\)\}"/);
  assert.match(s, /function fichaOsOt\(l\)/);
  assert.match(s, /if \(row\) showDetail\(row\);/);
});

test('V55.99 número da OS vira link para a ficha em Finalizar OS, Finalizadas e Status de OS/OT', () => {
  const s = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url), 'utf8');
  assert.equal((s.match(/class="sgmc-link" data-sgex-open=/g) || []).length, 2);
  assert.match(s, /class="sgmc-link" data-sgcs-open=/);
  assert.match(s, /\.sgm-os-desc\{/);
});

test('V55.100 Finalizadas OS/OT: número da OT abre o pop-up com as OS (só consulta)', () => {
  const s = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url), 'utf8');
  assert.match(s, /`<button type="button" class="sgmc-link" data-sgmc-ver="\$\{h\(x\.id\)\}" title="Ver as OS desta OT">/);
  assert.match(s, /typeof viewOsDaOt==='function'\?viewOsDaOt\(otsParaConcluir\(\)\):''/);
});
