import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ponte = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url), 'utf8');

test('V55.61: dashboard restrito à aba Resultados e sem alteração dos cálculos', () => {
  assert.match(ponte, /function sgmdDashboard\(\)/);
  assert.match(ponte, /if \(tab !== 11\) return/);
  assert.match(ponte, /sgmdDashboard\(\);/);
  assert.match(ponte, /content\.classList\.add\('sgm-results-ui'\)/);
  assert.match(ponte, /classList\.remove\('sgm-results-ui'\)/);
});

test('V55.61: remove somente a antiga Evolução da retomada, preservando o painel diário', () => {
  assert.match(ponte, /panels\.find\(el => nome\(el\) === 'Evolução da retomada'\)\?\.remove\(\)/);
  assert.match(ponte, /const diario = content\.querySelector\('#sgmDiaPanel'\)/);
  assert.match(ponte, /if \(diario\) content\.appendChild\(diario\)/);
  assert.match(ponte, /const ancora = alvo \|\| content\.querySelector\('#sgmDiaPanel'\)/);
});

test('V55.61: KPIs oficiais continuam visíveis e linha de base preserva seus controles', () => {
  assert.match(ponte, /const kpis = content\.querySelector\(':scope > \.kpis'\)/);
  assert.match(ponte, /if \(kpis\) content\.appendChild\(kpis\)/);
  assert.match(ponte, /const referencia = panels\.find\(el => nome\(el\) === 'Referência de acompanhamento'\)/);
  assert.match(ponte, /wrapper\.appendChild\(referencia\)/);
});

test('V55.61: interface responsiva e status contextualizado pelo recorte', () => {
  assert.match(ponte, /@media\(max-width:620px\)/);
  assert.match(ponte, /Resultados da manutenção/);
  assert.match(ponte, /Indicadores referentes ao recorte exibido nesta página/);
  assert.match(ponte, /não devem ser somados sem conciliação/);
});
