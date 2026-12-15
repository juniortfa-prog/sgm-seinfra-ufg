import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validarSolicitacao, PERFIS_PEDIDO } from '../src/sgm_acesso.mjs';

const ler = c => readFileSync(new URL(c, import.meta.url), 'utf8');
const mig = ler('../supabase/migrations/20261215140000_sgm_v5589_painel_reitoria.sql');
const painel = ler('../src/sgm_painel.mjs'), html = ler('../painel/index.html');

test('V55.89 migration: perfil reitoria, painel só agregado e reitoria não encerra OS', () => {
  assert.match(mig, /'tecnico','reitoria'\]\)\);/);
  assert.match(mig, /FUNCTION sgm_internal\.painel_reitoria\(p_campaign_code text\)/);
  assert.match(mig, /v_role NOT IN \('reitoria','gestor','supervisor'\)/);
  assert.match(mig, /in_v549_24m_balance/);
  assert.ok(!/'desc'|original_os->>'desc'|motivo'/.test(mig.slice(mig.indexOf('painel_reitoria'), mig.indexOf('3) Reitoria'))), 'painel não expõe descrição nem motivo');
  assert.match(mig, /v_role IS NULL OR v_role = 'reitoria'/);
  assert.match(mig, /IF p_role = 'reitoria' AND v_n > 0 THEN/);
  assert.ok(!/GRANT (SELECT|INSERT|UPDATE|DELETE)/.test(mig));
});

test('V55.89 pedido de acesso: Reitoria exige @ufg.br e não leva equipe nem oficina', () => {
  assert.ok(PERFIS_PEDIDO.reitoria);
  const base = { nome: 'Pró-Reitoria Teste', senha: 'senha1234', senha2: 'senha1234', perfil: 'reitoria', equipe: 'Equipe 1', oficinas: ['Elétrica'] };
  const ok = validarSolicitacao({ ...base, email: 'pessoa@ufg.br' });
  assert.equal(ok.equipe, null); assert.deepEqual(ok.oficinas, []);
  assert.throws(() => validarSolicitacao({ ...base, email: 'pessoa@gmail.com' }), /ufg\.br/);
});

test('V55.89 página /painel/: chama só a RPC agregada e só abre para reitoria, gestor e supervisor', () => {
  assert.match(painel, /client\.rpc\('sgm_painel_reitoria', \{ p_campaign_code: CAMPAIGN_CODE \}\)/);
  assert.match(painel, /true, 'sgm-painel'\)/);
  assert.match(painel, /const PERFIS_PAINEL = \['reitoria', 'gestor', 'supervisor'\]/);
  assert.ok(!/\.from\('sgm_orders'\)/.test(painel));
  assert.match(html, /href="\/operacao\/#solicitar-reitoria"/);
  assert.match(ler('../vite.config.mjs'), /'painel\/index\.html'/);
  assert.match(ler('../index.html'), /href="\/painel\/"/);
});
