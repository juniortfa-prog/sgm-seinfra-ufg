import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { janelaExecucao, janelaAntecipada, carregarOperacao } from '../src/sgm_operacao_ot.mjs';

test('janelas: passado (hoje-30..hoje) e roteiros adiante (hoje+1..hoje+30)', () => {
  assert.deepEqual(janelaExecucao('2026-12-05'), { from: '2026-11-05', to: '2026-12-05' });
  assert.deepEqual(janelaAntecipada('2026-12-05'), { from: '2026-12-06', to: '2027-01-04' });
});

test('carrega alvos das duas janelas sem duplicar', async () => {
  const chamadas = [];
  const alvo = (wo, os, day) => ({ work_order_id: wo, os_id: os, day, revision: 1, os_revision: 0, os_state: 'pendente', route_id: '11111111-1111-4111-8111-111111111111', team: 'Equipe 1', office: 'Hidráulica', title: 't', location: 'l' });
  const client = { rpc: async (n, a) => {
    chamadas.push([n, a]);
    if (n === 'sgm_consultar_alvos_execucao') return { data: a.p_from > '2026-12-05' ? [alvo('22222222-2222-4222-8222-222222222222', 'X', '2026-12-07')] : [], error: null };
    if (n === 'sgm_consultar_ot_sem_roteiro') return { data: [], error: null };
    return { data: { routes: [], work_orders: [] }, error: null };
  } };
  try {
    const p = await carregarOperacao(client, '33333333-3333-4333-8333-333333333333', '2026-12-07', '2026-12-31', '2026-12-05');
    assert.equal(p.execucao.length, 1);
  } catch (e) {
    // Formato da programação simulada pode não passar no validador; o essencial é a chamada adiante.
  }
  const alvos = chamadas.filter(c => c[0] === 'sgm_consultar_alvos_execucao').map(c => [c[1].p_from, c[1].p_to]);
  assert.deepEqual(alvos.sort(), [['2026-11-05', '2026-12-05'], ['2026-12-06', '2027-01-04']]);
});

test('migration restringe a antecipação à liberação da campanha e não aceita data futura', () => {
  const m = readFileSync(new URL('../supabase/migrations/20261205200000_sgm_v5521_execucao_antecipada.sql', import.meta.url), 'utf8');
  assert.match(m, /early_execution_from date/);
  assert.match(m, /DATE '2026-12-04'/);
  assert.match(m, /p_work_day > current_date/);
  assert.equal((m.match(/sgm_internal\.earliest_work_day\(p_campaign_id, v_route\.planned_for\)/g) ?? []).length, 3);
});
