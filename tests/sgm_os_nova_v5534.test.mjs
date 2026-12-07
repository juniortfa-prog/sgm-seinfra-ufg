import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PERFIS_CADASTRO_OS, OFICINAS_OS, MOTIVOS_EMERGENCIA, edificacoesPorLocal, filtrarEdificacoes,
  validarOS, montarPayload, cadastrarOS, listarOSCadastradas,
} from '../src/sgm_os_nova.mjs';

const territorio = {
  localities: [
    { id: 'l1', site: 'Campus I - Colemar' }, { id: 'l2', site: 'Campus II - Samambaia' }, { id: 'l3', site: 'Campus Goiás' },
  ],
  buildings: [
    { id: 7, name: 'Reitoria', locality_id: 'l2' }, { id: '2', name: 'Biblioteca Seccional', locality_id: 'l1' },
    { id: '3', name: 'Centro de Aulas D', locality_id: 'l2' }, { id: '4', name: 'Unidade Goiás', locality_id: 'l3' },
  ],
};
const ok = {
  building_id: '3', office: 'Hidráulica', requester: 'Coordenação do CA D', local: '',
  description: 'Vaso sanitário entupido', opened_on: '2026-12-06', emergency: null,
};

test('perfis, oficinas e motivos batem com o banco', () => {
  assert.deepEqual(PERFIS_CADASTRO_OS, ['gestor', 'supervisor', 'encarregado', 'secretaria_os']);
  const mig = readFileSync(new URL('../supabase/migrations/20261207090000_sgm_v5534_cadastro_os.sql', import.meta.url), 'utf8');
  for (const o of OFICINAS_OS) assert.ok(mig.includes(`'${o}'`), o);
  for (const m of MOTIVOS_EMERGENCIA) assert.ok(mig.includes(`'${m}'`), m);
  for (const p of PERFIS_CADASTRO_OS) assert.ok(mig.includes(`'${p}'`), p);
  assert.ok(!mig.includes("'colaborador'"));
});

test('edificações agrupadas por local (Colemar, Samambaia, depois os demais) e filtro sem acento', () => {
  const g = edificacoesPorLocal(territorio);
  assert.deepEqual(g.map(x => x.site), ['Campus I - Colemar', 'Campus II - Samambaia', 'Campus Goiás']);
  assert.deepEqual(g[1].lista.map(b => b.nome), ['Centro de Aulas D', 'Reitoria']);
  assert.equal(g[1].lista[1].id, '7');
  const f = filtrarEdificacoes(g, 'centro de AULAS');
  assert.deepEqual(f.map(x => x.lista.map(b => b.id)), [['3']]);
  assert.deepEqual(filtrarEdificacoes(g, 'aul centro').map(x => x.lista.map(b => b.id)), [['3']]);
  assert.deepEqual(filtrarEdificacoes(g, 'goias').map(x => x.site), ['Campus Goiás']);
  assert.equal(filtrarEdificacoes(g, '').length, 3);
});

test('validação igual à do banco', () => {
  const hoje = '2026-12-06';
  assert.equal(validarOS(ok, hoje), null);
  assert.match(validarOS({ ...ok, building_id: '' }, hoje), /edificação/);
  assert.match(validarOS({ ...ok, office: 'Óptica' }, hoje), /oficina/);
  assert.match(validarOS({ ...ok, requester: 'x' }, hoje), /solicitante/);
  assert.match(validarOS({ ...ok, description: 'curta' }, hoje), /Descreva/);
  assert.match(validarOS({ ...ok, opened_on: '2026-12-07' }, hoje), /futura/);
  assert.match(validarOS({ ...ok, opened_on: '2025-12-05' }, hoje), /um ano/);
  assert.equal(validarOS({ ...ok, opened_on: '2025-12-06' }, hoje), null);
  assert.match(validarOS({ ...ok, opened_on: '2026-02-30' }, hoje), /data/);
  assert.match(validarOS({ ...ok, emergency: '' }, hoje), /motivo/);
  assert.equal(validarOS({ ...ok, emergency: MOTIVOS_EMERGENCIA[4] }, hoje), null);
});

test('payload: emergência só quando marcada; textos aparados', () => {
  const base = { building_id: ' 3 ', office: 'Elétrica', requester: '  CA D ', local: ' sala 2 ', description: ' Sem energia na sala ', opened_on: '2026-12-06' };
  assert.equal(montarPayload({ ...base, emergencial: false, emergency: MOTIVOS_EMERGENCIA[0] }).emergency, null);
  const p = montarPayload({ ...base, emergencial: true, emergency: MOTIVOS_EMERGENCIA[0] });
  assert.deepEqual(p, { building_id: '3', office: 'Elétrica', requester: 'CA D', local: 'sala 2', description: 'Sem energia na sala', opened_on: '2026-12-06', emergency: MOTIVOS_EMERGENCIA[0] });
  assert.equal(montarPayload({ ...base, emergencial: true, emergency: '' }).emergency, '');
});

test('RPCs: nomes, parâmetros e mensagem de erro sem prefixo', async () => {
  const chamadas = [];
  const client = { async rpc(nome, args) {
    chamadas.push([nome, args]);
    if (nome === 'sgm_cadastrar_os' && args.p_os.office === 'X') return { error: { message: 'SGM: escolha a oficina' } };
    return { data: nome === 'sgm_cadastrar_os' ? { os_id: 'SGM-2026-0001' } : [{ os_id: 'SGM-2026-0001' }] };
  } };
  assert.equal((await cadastrarOS(client, 'c1', ok)).os_id, 'SGM-2026-0001');
  assert.deepEqual(chamadas[0], ['sgm_cadastrar_os', { p_campaign_id: 'c1', p_os: ok }]);
  await assert.rejects(cadastrarOS(client, 'c1', { ...ok, office: 'X' }), /^Error: escolha a oficina$/);
  assert.equal((await listarOSCadastradas(client, 'c1')).length, 1);
  assert.deepEqual(chamadas.at(-1), ['sgm_listar_os_cadastradas', { p_campaign_id: 'c1' }]);
});
