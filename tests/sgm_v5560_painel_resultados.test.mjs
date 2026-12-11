import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ponte = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url), 'utf8');

test('V55.60: comparativo é montado na aba Resultados em cada render', () => {
  assert.match(ponte, /if \(tab === 11\) sgmdInserir\(\)/);
  assert.match(ponte, /const renderAnteriorDia = render/);
  assert.match(ponte, /renderAnteriorDia\.apply\(this, args\)/);
});
test('V55.60: ancoragem na Evolução da retomada não exige h2 filho direto', () => {
  assert.match(ponte, /querySelectorAll\('section\.panel h2, section\.panel h3'\)/);
  assert.match(ponte, /titulo\?\.closest\('section\.panel'\)/);
  assert.match(ponte, /const ancora = alvo \|\| content\.querySelector\('#sgmDiaPanel'\) \|\| content\.querySelector\('#v549-balance'\)/);
});
test('V55.60: o painel mantém seleção e substitui a instância anterior', () => {
  assert.match(ponte, /const velho = content\.querySelector\('#sgmDiaPanel'\)/);
  assert.match(ponte, /if \(velho\) velho\.replaceWith\(sec\)/);
  assert.match(ponte, /ligar\('sgmdEquipe', 'equipe'\)/);
  assert.match(ponte, /ligar\('sgmdOficina', 'oficina'\)/);
  assert.match(ponte, /ligar\('sgmdDia', 'dia'\)/);
});
test('V55.60: observa a substituição de conteúdo e não duplica o painel', () => {
  assert.match(ponte, /document\.getElementById\('sgmDiaPanel'\)\) return/);
  assert.match(ponte, /new MutationObserver/);
});
