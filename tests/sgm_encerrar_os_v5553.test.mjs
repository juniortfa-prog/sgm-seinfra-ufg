import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { encerrarOsFicha, reabrirOsFicha, listarOsEncerradas } from '../src/sgm_operacao_ot.mjs';

const ler = c => readFileSync(new URL(c, import.meta.url), 'utf8');
const ponte = ler('../src/sgm_operacao_ponte.mjs'), op = ler('../src/sgm_operacao.mjs');
const mig = ler('../supabase/migrations/20261209200000_sgm_v5553_encerrar_os_ficha.sql');
const C = '11111111-2222-4333-8444-555555555555';

test('migration: tabela fechada, só gestor/supervisor, OS em OT aberta recusada, reabrir só gestor', () => {
  assert.match(mig, /ALTER TABLE public\.sgm_os_encerramentos ENABLE ROW LEVEL SECURITY/);
  assert.match(mig, /v_role NOT IN \('gestor','supervisor'\)/);
  assert.match(mig, /esta OS esta numa OT aberta/);
  assert.match(mig, /reabrir_os_ficha[\s\S]*?gestor_or_fail\(\)/);
  assert.ok(!/UPDATE public\.sgm_orders/.test(mig), 'não mexe no registro original da OS');
  assert.ok(!/GRANT (SELECT|INSERT|UPDATE|DELETE)/.test(mig));
});

test('encerrar e reabrir: validam e chamam as RPCs', async () => {
  const ch = [];
  const cli = { rpc: async (n, a) => { ch.push([n, a]); return { data: n === 'sgm_listar_os_encerradas' ? [{ os_id: 'M-1' }] : { tipo: 'sem_execucao' }, error: null }; } };
  await encerrarOsFicha(cli, C, { osId: 'M-1437', tipo: 'sem_execucao', motivo: ' Dados confusos ', dia: '2026-12-09' }, '2026-12-09');
  assert.deepEqual(ch[0], ['sgm_encerrar_os_ficha', { p_campaign_id: C, p_os_id: 'M-1437', p_tipo: 'sem_execucao', p_motivo: 'Dados confusos', p_dia: '2026-12-09' }]);
  await assert.rejects(encerrarOsFicha(cli, C, { osId: 'M-1', tipo: 'sem_execucao', motivo: 'abc', dia: '2026-12-09' }, '2026-12-09'), /motivo/);
  await assert.rejects(encerrarOsFicha(cli, C, { osId: 'M-1', tipo: 'sem_execucao', motivo: 'motivo ok', dia: '2026-12-10' }, '2026-12-09'), /futura/);
  await reabrirOsFicha(cli, C, { osId: 'M-1437', motivo: 'por engano' });
  assert.equal(ch.at(-1)[0], 'sgm_reabrir_os_ficha');
  assert.deepEqual(await listarOsEncerradas(cli, C), [{ os_id: 'M-1' }]);
  assert.deepEqual(await listarOsEncerradas({ rpc: async () => ({ data: null, error: { message: 'x' } }) }, C), []);
});

test('ficha e página: bloco de encerrar na ficha; gravação bloqueada no Ver como', () => {
  assert.match(ponte, /showDetail = function \(r\)/);
  assert.match(ponte, /enviar\(\{ type: 'SGM_OP_ENCERRAR_OS', osId, tipo, motivo, dia \}\)/);
  assert.match(ponte, /status: 'Concluída', date: e\.dia/);
  assert.match(op, /SGM_OP_ENCERRAR_OS: 'encerrar', SGM_OP_REABRIR_OS: 'encerrar'/);
  assert.ok(ponte.indexOf('let encerrarPendente') < ponte.indexOf('const permitido = el =>'));
});

test('V55.84: OS em OT aberta pode ser encerrada pela ficha (sai da OT; OT vazia é cancelada)', () => {
  const m = ler('../supabase/migrations/20261214160000_sgm_v5584_encerrar_os_em_ot.sql');
  assert.match(m, /CREATE OR REPLACE FUNCTION sgm_internal\.encerrar_os_ficha/);
  assert.match(m, /v_role NOT IN \('gestor','supervisor'\)/);
  assert.match(m, /DELETE FROM public\.sgm_work_order_orders/);
  assert.match(m, /'desvincular_os'/);
  assert.match(m, /SET state = 'cancelada'/);
  assert.match(m, /NOT EXISTS \(SELECT 1 FROM public\.sgm_execution_entries/);
  assert.match(m, /GRANT EXECUTE ON FUNCTION sgm_internal\.encerrar_os_ficha\(uuid, text, text, text, date\) TO authenticated/);
  assert.ok(!/UPDATE public\.sgm_orders/.test(m), 'não mexe no registro original da OS');
  assert.match(ponte, /else if \(ot && !pode\)/);
  assert.match(ponte, /Ao encerrar, ela <b>sai da OT<\/b>/);
});

test('V55.88: todos os perfis ativos encerram pela ficha; reabrir segue só com o gestor', () => {
  const m = ler('../supabase/migrations/20261215110000_sgm_v5588_encerrar_os_todos_perfis.sql');
  assert.match(m, /IF v_role IS NULL THEN/);
  assert.ok(!/NOT IN \('gestor','supervisor'\)/.test(m));
  assert.match(m, /sgm_os_encerramentos/);
  assert.ok(!/reabrir_os_ficha/.test(m), 'reabrir não muda');
  assert.match(ponte, /pode = Boolean\(papelRotulo\)/);
});
