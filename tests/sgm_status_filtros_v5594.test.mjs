import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('V55.94 Status de OS/OT: filtros por oficina, equipe, campus, edifício e abertura, e PDF da lista', () => {
  const s = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url), 'utf8');
  for (const k of ['oficina', 'equipe', 'campus', 'edificio', 'de', 'ate']) assert.match(s, new RegExp(`data-sgcs-filter="${k}"|sel\\('${k}'`));
  assert.match(s, /\(!cs\.edificio\|\|x\.local===cs\.edificio\)/);
  assert.match(s, /if\(t\.dataset\.sgcsFilter==='campus'\)cs\.edificio='';/);
  assert.match(s, /data-sgcs-pdf/);
  assert.match(s, /function csImprimir\(\)/);
  assert.match(s, /body>\*:not\(#sgcsImpressao\)\{display:none!important\}/);
});
