import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { concluirOts } from '../src/sgm_operacao_ot.mjs';

const ler = c => readFileSync(new URL(c, import.meta.url), 'utf8');
const mig = ler('../supabase/migrations/20261209170000_sgm_v5550_conclusao_direta.sql');
const ponte = ler('../src/sgm_operacao_ponte.mjs');
const op = ler('../src/sgm_operacao.mjs');
const C = '11111111-2222-4333-8444-555555555555', O1 = '11111111-2222-4333-8444-555555555556', O2 = '11111111-2222-4333-8444-555555555557';

test('migration: baixa direta do campo, colaborador só pela tela de campo, lote de OT com escopo', () => {
  assert.match(mig, /p_role IN \('gestor','supervisor','encarregado','secretaria_os'\)\s+OR \(p_role = 'colaborador' AND coalesce\(current_setting\('sgm\.baixa_campo', true\)/);
  assert.equal((mig.match(/NOT sgm_internal\.pode_baixar\(v_role\)/g) ?? []).length, 3);
  assert.ok(!mig.includes("v_role NOT IN ('gestor','supervisor','encarregado')"));
  assert.match(mig, /PERFORM set_config\('sgm\.baixa_campo', to_char\(transaction_timestamp\(\)/);
  assert.match(mig, /PERFORM set_config\('sgm\.baixa_campo', '', true\);/);
  assert.match(mig, /CASE WHEN p_kind = 'executada' THEN 'concluida' ELSE 'nao_executada' END/);
  assert.match(mig, /v_role NOT IN \('gestor','supervisor','encarregado','secretaria_os'\) THEN\s+RAISE EXCEPTION 'SGM: perfil sem autorizacao para concluir OT'/);
  assert.match(mig, /OR NOT sgm_internal\.in_scope\(p_campaign_id, v_actor, v_role, v_route\.team, v_route\.office\) THEN\s+v_puladas/);
  assert.match(mig, /p_work_day > sgm_internal\.today_br\(\)/);
  assert.ok(!/GRANT (SELECT|INSERT|UPDATE|DELETE)/.test(mig));
});

test('concluirOts: valida e chama a RPC', async () => {
  const chamadas = [];
  const cli = { rpc: async (n, a) => { chamadas.push([n, a]); return { data: { ots: 2, os: 5, puladas: 0 }, error: null }; } };
  const r = await concluirOts(cli, C, [O1, O2, O1], '2026-12-09', ' Equipe A ', '2026-12-09');
  assert.equal(r.ots, 2);
  assert.deepEqual(chamadas[0], ['sgm_concluir_ots', { p_campaign_id: C, p_work_orders: [O1, O2], p_work_day: '2026-12-09', p_responsible: 'Equipe A', p_note: null }]);
  await assert.rejects(concluirOts(cli, C, [], '2026-12-09', '', '2026-12-09'), /Selecione/);
  await assert.rejects(concluirOts(cli, C, [O1], '2026-12-10', '', '2026-12-09'), /futura/);
  await assert.rejects(concluirOts(cli, C, ['x'], '2026-12-09', '', '2026-12-09'), /Selecione/);
});

test('Kanban sem OT concluída e página Concluir OT para os perfis certos', () => {
  assert.match(ponte, /if \(!\['concluida', 'cancelada'\]\.includes\(ot\.state\)\) items\.push/);
  assert.match(ponte, /if \(route\.ot\.length && !items\.length\) continue;/);
  assert.match(ponte, /const podeConcluirOT = \(\) => \['Gestor', 'Supervisor', 'Encarregado', 'Secretaria de OS'\]\.includes\(papelRotulo\);/);
  assert.match(ponte, /enviar\(\{ type: 'SGM_OP_CONCLUIR_OTS', ids: \[\.\.\.cot\.sel\], dia: data, responsavel: cot\.resp\.trim\(\) \}\)/);
  assert.match(ponte, /m\.alvo === 'concluir'\) \{ receberConcluir\(m\); return; \}/);
  assert.match(op, /SGM_OP_CONCLUIR_OTS: 'concluir'/);
  assert.ok(ponte.indexOf("const cot = {") < ponte.indexOf('const permitido = el =>'), 'página registrada antes do bloqueio dos comandos legados');
});
