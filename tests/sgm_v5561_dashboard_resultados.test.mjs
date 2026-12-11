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

test('V55.61: gráficos visuais usam o recorte oficial, sem somar universos distintos', () => {
  assert.match(ponte, /function sgmrRenderVisuals\(\)/);
  assert.match(ponte, /const registros = filtered\.filter\(isPlanningRow\)/);
  assert.match(ponte, /const asof = performanceAsOf \|\| localToday\(\)/);
  assert.match(ponte, /perfClosed\(r, asof\)/);
  assert.match(ponte, /className = 'sgmr-viz-grid'/);
  assert.match(ponte, /Situação das ordens de serviço/);
  assert.match(ponte, /Desempenho por equipe/);
  assert.match(ponte, /Execução por oficina/);
  assert.match(ponte, /conic-gradient/);
});

test('V55.61: mantém balanço histórico e linha de base, recolhidos para leitura executiva', () => {
  assert.match(ponte, /const balanco = content\.querySelector\('#v549-balance'\)/);
  assert.match(ponte, /folder\.appendChild\(balanco\)/);
  assert.match(ponte, /const visual = sgmrRenderVisuals\(\)/);
  assert.match(ponte, /if \(visual\) content\.appendChild\(visual\)/);
  assert.match(ponte, /if \(diario\) content\.appendChild\(diario\)/);
});

test('V55.61b: modo reunião e KPIs oficiais em destaque', () => {
  assert.match(ponte, /function sgmrExecutivePolish\(\)/);
  assert.match(ponte, /sgmrExecutivePolish\(\);/);
  assert.match(ponte, /const indices = \[2, 3, 4, 5\]/);
  assert.match(ponte, /__v33metrics/);
  assert.match(ponte, /sgmr-present-btn/);
  assert.match(ponte, /sgmr-presenting/);
});

test('V55.61b: preserva os visuais selecionados e compacta tabelas extensas', () => {
  assert.match(ponte, /const visuais = content\.querySelector\('#sgmrVisuals'\)/);
  assert.match(ponte, /const diario = content\.querySelector\('#sgmDiaPanel'\)/);
  assert.match(ponte, /sgmr-show-buildings/);
  assert.match(ponte, /sgmr-show-team-office/);
  assert.match(ponte, /sgmr-all-buildings/);
  assert.match(ponte, /sgmr-all-team-office/);
});
