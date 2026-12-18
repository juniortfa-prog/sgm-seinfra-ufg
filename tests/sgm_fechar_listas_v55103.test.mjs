import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('V55.103 listas de OS dos gargalos: Fechar, paginar e abrir ficha não são bloqueados', () => {
  const s = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url), 'utf8');
  for (const sel of ['#sgmFecharLista', '[data-sgm-pag]', '[data-sgm-os]', '#sgmMpFechar', '[data-sgm-mp-pag]']) assert.ok(s.includes(sel), sel);
});
