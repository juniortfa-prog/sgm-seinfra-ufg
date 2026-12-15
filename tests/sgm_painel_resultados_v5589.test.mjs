import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validarSolicitacao, PERFIS_PEDIDO } from '../src/sgm_acesso.mjs';

const ler = c => readFileSync(new URL(c, import.meta.url), 'utf8');
const mig = ler('../supabase/migrations/20261215140000_sgm_v5589_painel_resultados.sql');
const painel = ler('../src/sgm_painel.mjs'), html = ler('../painel/index.html');

test('V55.89 migration: perfil acompanhamento, painel só agregado e acompanhamento não encerra OS', () => {
  assert.match(mig, /'tecnico','acompanhamento'\]\)\);/);
  assert.match(mig, /FUNCTION sgm_internal\.painel_resultados\(p_campaign_code text\)/);
  assert.match(mig, /v_role NOT IN \('acompanhamento','gestor','supervisor'\)/);
  assert.match(mig, /in_v549_24m_balance/);
  assert.ok(!/'desc'|original_os->>'desc'|motivo'/.test(mig.slice(mig.indexOf('painel_resultados'), mig.indexOf('3) Acompanhamento'))), 'painel não expõe descrição nem motivo');
  assert.match(mig, /v_role IS NULL OR v_role = 'acompanhamento'/);
  assert.match(mig, /IF p_role = 'acompanhamento' AND v_n > 0 THEN/);
  assert.ok(!/GRANT (SELECT|INSERT|UPDATE|DELETE)/.test(mig));
});

test('V55.89 pedido de acesso: Acompanhamento exige @ufg.br e não leva equipe nem oficina', () => {
  assert.ok(PERFIS_PEDIDO.acompanhamento);
  const base = { nome: 'Pró-Acompanhamento Teste', senha: 'senha1234', senha2: 'senha1234', perfil: 'acompanhamento', equipe: 'Equipe 1', oficinas: ['Elétrica'] };
  const ok = validarSolicitacao({ ...base, email: 'pessoa@ufg.br' });
  assert.equal(ok.equipe, null); assert.deepEqual(ok.oficinas, []);
  assert.throws(() => validarSolicitacao({ ...base, email: 'pessoa@gmail.com' }), /ufg\.br/);
});

test('V55.89 página /painel/: chama só a RPC agregada e só abre para acompanhamento, gestor e supervisor', () => {
  assert.match(painel, /client\.rpc\('sgm_painel_resultados', \{ p_campaign_code: CAMPAIGN_CODE \}\)/);
  assert.match(painel, /true, 'sgm-painel'\)/);
  assert.match(painel, /const PERFIS_PAINEL = \['acompanhamento', 'gestor', 'supervisor'\]/);
  assert.ok(!/\.from\('sgm_orders'\)/.test(painel));
  assert.match(html, /href="\/operacao\/#solicitar-acompanhamento"/);
  assert.match(ler('../vite.config.mjs'), /'painel\/index\.html'/);
  assert.match(ler('../index.html'), /href="\/painel\/"/);
});

test('V55.90 pedido pelo link do painel: perfil Acompanhamento fixo; fora do link ele não aparece', () => {
  const ui = ler('../src/sgm_acesso_ui.mjs');
  assert.match(ui, /if \(opAcomp\) opAcomp\.hidden = true;/);
  assert.match(ui, /if \(perfil === 'acompanhamento'\) fixarAcompanhamento\(\);/);
  assert.match(ui, /\$\('sPerfil'\)\.value = 'acompanhamento'; \$\('sPerfil'\)\.disabled = true;/);
  assert.match(ui, /Solicitar acesso ao Painel de Resultados/);
  assert.match(ler('../src/sgm_operacao.mjs'), /colaborador\|tecnico\|acompanhamento/);
});
