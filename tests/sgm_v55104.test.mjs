// V55.104 — melhorias da reunião de 17/12/2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { periodoCampo, montarVisao } from '../src/sgm_campo_dados.mjs';
import { listarOtsParaOSNova, destinoOSNova } from '../src/sgm_os_nova.mjs';

const ler = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const ref = ler('referencia/SGM_V55_14_interface_sem_dados.html');
const ponte = ler('src/sgm_operacao_ponte.mjs');
const mig = ler('supabase/migrations/20261218100000_sgm_v55104_observacoes_nao_consegui_os_nova.sql');

test('todos os scripts da interface compilam (nenhum texto quebrado pela troca de nomes)', () => {
  const scripts = [...ref.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="(?:application\/json|text\/plain)")[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.ok(scripts.length > 10);
  for (const [i, s] of scripts.entries()) assert.doesNotThrow(() => new Function(s), `script ${i}`);
});

test('menu Execução passa a se chamar Finalização', () => {
  assert.match(ref, /SGM_VERSAO\s*=\s*'V55\.(10[4-9]|11[0-9])'/);
  assert.match(ref, /\{label:'Finalização',first:25/);
  assert.doesNotMatch(ref, /\{label:'Execução'/);
  assert.match(ref, /'Finalização':'<path/);
  assert.match(ponte, /Finalização → Finalizar OS/);
});

test('Kanban: arrastar para dia que já tem roteiro quando não há aprovação', () => {
  assert.match(ponte, /doDia\.id === item\.routeId \|\| \(!semAprov && doDia\.review === 'Aprovado'\)/);
  assert.match(ponte, /function simplificarCartoesKanban\(\)/);
  assert.match(ponte, /class="sgm-kmenu"|'sgm-kmenu'/);
});

test('Refrigeração: corretiva 4 h, preventiva 2 h, 14 técnicos + 14 auxiliares em duplas', () => {
  const js = ref.slice(ref.indexOf('<script id="sgm-v55104-refrigeracao-js">'));
  assert.ok(js.length > 100);
  assert.match(js, /sgmRefrigTipo/);
  assert.match(js, /qty:\s*14,\s*front:\s*2/);
  assert.match(ponte, /JORNADA_REFRIG\s*=\s*8/);
});

test('campo: aba Todas carrega 8 semanas a partir da segunda; aba Semana continua só na semana', () => {
  assert.deepEqual(periodoCampo('2026-12-17'), { from: '2026-12-14', to: '2027-02-07' });
  const it = d => ({ day: d, team: 'Equipe 2', office: 'Hidráulica', location: 'CEU 5', os_id: d, work_order_id: '11111111-1111-4111-8111-111111111111' });
  const items = [it('2026-12-15'), it('2026-12-18'), it('2027-01-12')];
  const semana = { from: '2026-12-14', to: '2026-12-18' };
  assert.equal(montarVisao(items, { modo: 'semana', hoje: '2026-12-17', semana }).total, 2);
  assert.equal(montarVisao(items, { modo: 'todas', hoje: '2026-12-17', semana }).total, 3);
  const html = ler('campo/index.html'), campo = ler('src/sgm_campo.mjs');
  assert.match(html, /id="abaTodas"/);
  assert.match(campo, /voltou para o Banco de OS/);
  assert.match(mig, /p_to > p_from \+ 55/);
});

test('Nova OS: lista OT abertas e grava o destino', async () => {
  const chamadas = [];
  const client = { rpc: async (nome, args) => { chamadas.push([nome, args]); return { data: nome === 'sgm_os_nova_ots' ? [{ work_order_id: 'x' }] : { destino: 'banco' }, error: null }; } };
  assert.equal((await listarOtsParaOSNova(client, 'c', 'SGM-2026-0001')).length, 1);
  assert.deepEqual(await destinoOSNova(client, 'c', 'SGM-2026-0001', null, '2026-12-22'), { destino: 'banco' });
  assert.deepEqual(chamadas[1], ['sgm_os_nova_destino', { p_campaign_id: 'c', p_os_id: 'SGM-2026-0001', p_work_order_id: null, p_planejar_para: '2026-12-22' }]);
  const err = { rpc: async () => ({ data: null, error: { message: 'SGM: OS ja esta numa OT' } }) };
  await assert.rejects(destinoOSNova(err, 'c', 'x', null, null), /OS ja esta numa OT/);
  const html = ler('operacao/index.html'), ui = ler('src/sgm_os_nova_ui.mjs');
  assert.match(html, /id="osPlanejar"/);
  assert.match(html, /id="osDestino"/);
  assert.match(ui, /Mandar para o Banco de OS/);
  assert.doesNotMatch(ui, /innerHTML/);
});

test('Banco de OS mostra a observação (Não consegui / OS nova) e filtra por ela', () => {
  assert.match(ponte, /sgmb-obs--\$\{item\.observacao_origem === 'nao_consegui' \? 'nao' : 'nova'\}/);
  assert.match(ponte, /value="obs_nao"/);
  assert.match(ponte, /value="obs_nova"/);
  assert.match(mig, /'observacao_origem'/);
});

test('migração V55.104: tabela fechada, funções SECURITY DEFINER com wrappers e permissões', () => {
  assert.match(mig, /ALTER TABLE public\.sgm_os_observacoes ENABLE ROW LEVEL SECURITY/);
  assert.match(mig, /REVOKE ALL ON TABLE public\.sgm_os_observacoes FROM PUBLIC, anon, authenticated/);
  for (const f of ['devolver_os_ao_banco', 'os_nova_ots', 'os_nova_destino']) assert.match(mig, new RegExp(`sgm_internal\\.${f}\\(`));
  assert.match(mig, /GRANT EXECUTE ON FUNCTION public\.sgm_os_nova_destino/);
  assert.doesNotMatch(mig, /GRANT[^;]*\banon\b/);
});

test('total dos filtros em destaque em todas as telas', () => {
  assert.match(ponte, /sgm-total-filtro-v55104/);
  assert.match(ponte, /function destacarTotais\(/);
  assert.doesNotMatch(ponte.slice(ponte.indexOf('function destacarTotais('), ponte.indexOf('function destacarTotais(') + 2500), /innerHTML/);
});

test('devolver_os_ao_banco não fica exposta: recebe o ator por parâmetro e só roda por dentro do banco', () => {
  assert.doesNotMatch(mig, /GRANT EXECUTE ON FUNCTION sgm_internal\.devolver_os_ao_banco/);
  assert.match(mig, /REVOKE ALL ON FUNCTION sgm_internal\.devolver_os_ao_banco\([^)]*\) FROM PUBLIC, anon, authenticated/);
});
