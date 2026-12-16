import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PERFIS_VER_PERFIL, clienteSoLeitura, escopoTexto } from '../src/sgm_ver_como.mjs';

test('V55.95 Ver por perfil: lista de perfis e texto de escopo', () => {
  assert.deepEqual(PERFIS_VER_PERFIL.map(p => p[0]), ['supervisor', 'encarregado', 'secretaria_os', 'colaborador', 'acompanhamento']);
  assert.equal(escopoTexto({ role: 'supervisor', todos: true }), 'todas as equipes e oficinas');
  const s = readFileSync(new URL('../src/sgm_operacao.mjs', import.meta.url), 'utf8');
  assert.match(s, /colaborador: '\/campo\/\?perfil=colaborador', acompanhamento: '\/painel\/'/);
  assert.match(readFileSync(new URL('../operacao/index.html', import.meta.url), 'utf8'), /id="perfisVerComo"/);
});

test('V55.95 campo por perfil: só consultas passam; gravações são recusadas sem ir ao banco', async () => {
  const chamadas = [];
  const c = clienteSoLeitura({ auth: {}, rpc: async n => { chamadas.push(n); return { data: {} }; } });
  assert.ok((await c.rpc('sgm_campo_listar', {})).data);
  const r = await c.rpc('sgm_campo_relatar', {});
  assert.match(r.error.message, /só leitura/);
  assert.deepEqual(chamadas, ['sgm_campo_listar']);
  assert.throws(() => c.from('sgm_orders'));
  assert.match(readFileSync(new URL('../src/sgm_campo.mjs', import.meta.url), 'utf8'), /if \(verPerfil && s\.role === 'gestor'\)/);
});
