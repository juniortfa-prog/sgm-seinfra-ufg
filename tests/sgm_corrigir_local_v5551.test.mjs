import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolverLocal, corrigirLocalOS } from '../src/sgm_local_os.mjs';

const ler = c => readFileSync(new URL(c, import.meta.url), 'utf8');
const ponte = ler('../src/sgm_operacao_ponte.mjs'), op = ler('../src/sgm_operacao.mjs');
const mig = ler('../supabase/migrations/20261209190000_sgm_v5551_corrigir_local_os.sql');
const C = '11111111-2222-4333-8444-555555555555';
const cat = { localities: [{ id: 'LOC-02', name: 'Campus II - Samambaia', site: 'Campus II - Samambaia', city: 'Goiânia - GO' }],
  blocks: [{ id: 'b02', name: 'Bloco 2', number: 2 }], buildings: [{ id: '77', name: 'Centro de Aulas D', block_id: 'b02', locality_id: 'LOC-02' }] };

test('resolverLocal: campus pelo nome, edifício do catálogo ou texto livre', () => {
  assert.deepEqual(resolverLocal(cat, 'Campus II - Samambaia', ' centro de aulas d '), { localidade: 'LOC-02', edificio: '77', texto: null });
  assert.deepEqual(resolverLocal(cat, 'Campus II - Samambaia', ''), { localidade: 'LOC-02', edificio: null, texto: null });
  assert.deepEqual(resolverLocal(cat, 'Campus II - Samambaia', 'Anexo novo'), { localidade: 'LOC-02', edificio: null, texto: 'Anexo novo' });
  assert.throws(() => resolverLocal(cat, 'Outro campus', ''), /campus da lista/);
});

test('corrigirLocalOS: chama a RPC e devolve a projeção da nova localização', async () => {
  const chamadas = [];
  const location = { situacao: 'CATALOGO_CONFIRMADO', localidade_id: 'LOC-02', edificio_id_catalogo: '77', area_id: 'b02', team: 'Equipe 2', building: 'Centro de Aulas D' };
  const cli = { rpc: async (n, a) => { chamadas.push([n, a]); return { data: { site: 'Campus II - Samambaia', building: 'Centro de Aulas D', team: 'Equipe 2', location }, error: null }; } };
  const r = await corrigirLocalOS(cli, C, cat, { osId: 'M-0103', site: 'Campus II - Samambaia', edificio: 'Centro de Aulas D' });
  assert.deepEqual(chamadas[0], ['sgm_corrigir_local_os', { p_campaign_id: C, p_os_id: 'M-0103', p_localidade: 'LOC-02', p_edificio: '77', p_texto: null }]);
  assert.equal(r.proj.building, 'Centro de Aulas D'); assert.equal(r.proj.buildingConfirmed, true); assert.equal(r.proj.team, 'Equipe 2');
});

test('ponte e página: Confirmar localidade vai ao banco; só gestor e supervisor; Ver como bloqueia', () => {
  assert.match(ponte, /const salvar = ev\.target\.closest\?\.\('#v40Save'\);/);
  assert.match(ponte, /enviar\(\{ type: 'SGM_OP_CORRIGIR_LOCAL', osId: localOS, site, edificio \}\)/);
  assert.match(ponte, /!!el\.closest\('\[data-v40-link\]'\)/);
  assert.ok(ponte.indexOf('let localOS = null') < ponte.indexOf('const permitido = el =>'));
  assert.match(op, /if \(s\.verComo \|\| !PERFIS_CORRIGIR_LOCAL\.includes\(s\.role\)\)/);
  assert.match(mig, /v_role NOT IN \('gestor','supervisor'\)/);
  assert.ok(!/UPDATE public\.sgm_orders SET original_os/.test(mig));
});
