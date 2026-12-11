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

test('V55.61d: remove os blocos auxiliares da tela de Resultados', () => {
  assert.match(ponte, /const removerBlocosSecundarios = \(\) =>/);
  assert.match(ponte, /balanço detalhado do saldo/);
  assert.match(ponte, /referência de acompanhamento/);
  assert.match(ponte, /evolução da retomada/);
  assert.match(ponte, /const diario = content\.querySelector\('#sgmDiaPanel'\)/);
  assert.match(ponte, /if \(diario\) content\.appendChild\(diario\)/);
});

test('V55.61c: KPIs oficiais permanecem e a linha de base não é recriada', () => {
  assert.match(ponte, /const kpis = content\.querySelector\(':scope > \.kpis'\)/);
  assert.match(ponte, /if \(kpis\) content\.appendChild\(kpis\)/);
  assert.doesNotMatch(ponte, /wrapper\.appendChild\(referencia\)/);
  assert.doesNotMatch(ponte, /const referencia = panels\.find/);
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

test('V55.61c: mantém gráficos executivos selecionados sem exibir balanço histórico', () => {
  assert.match(ponte, /const visual = sgmrRenderVisuals\(\)/);
  assert.match(ponte, /if \(visual\) content\.appendChild\(visual\)/);
  assert.match(ponte, /if \(diario\) content\.appendChild\(diario\)/);
  assert.doesNotMatch(ponte, /folder\.appendChild\(balanco\)/);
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

test('V55.61e: Avanço por edifício permanece como último painel executivo', () => {
  assert.match(ponte, /\[hero, kpis, visuais, diario, equipes\]\.filter\(Boolean\)\.reverse\(\)/);
  assert.match(ponte, /if \(edificios\) content\.appendChild\(edificios\)/);
  assert.match(ponte, /05 · Detalhamento por equipe e especialidade/);
  assert.match(ponte, /06 · Evolução por edifício/);
  assert.match(ponte, /el\.classList\.contains\('sgmr-buildings-panel'\)/);
  assert.match(ponte, /'06 · Evolução por edifício'\]\.some\(titulo => \(nome\(el\) \|\| ''\)\.startsWith\(titulo\)\)/);
});

test('V55.62: modo apresentação possui cinco seções e navegação acessível', () => {
  assert.match(ponte, /const sgmrTitulos = \[/);
  assert.match(ponte, /'Panorama da manutenção'/);
  assert.match(ponte, /'Situação das OS e produtividade'/);
  assert.match(ponte, /'Planejado × realizado'/);
  assert.match(ponte, /'Equipes e especialidades'/);
  assert.match(ponte, /'Avanço por edifício'/);
  assert.match(ponte, /function sgmrIrParaPagina\(indice\)/);
  assert.match(ponte, /function sgmrSairApresentacao\(\)/);
  assert.match(ponte, /function sgmrAlternarApresentacao\(\)/);
});
test('V55.62: navegação por teclado, tela cheia opcional e saída reversível', () => {
  assert.match(ponte, /e\.key === 'ArrowRight'/);
  assert.match(ponte, /e\.key === 'PageDown'/);
  assert.match(ponte, /e\.key === 'Escape'/);
  assert.match(ponte, /enviar\(\{ type: 'SGM_OP_APRESENTACAO', ativo: true \}\)/);
  assert.match(ponte, /document\.exitFullscreen\(\)/);
  assert.match(ponte, /sgmr-slide-active/);
  assert.match(ponte, /sgmr-presentation-toolbar/);
});
test('V55.62: reutiliza os painéis operacionais sem alterar dados ou gráficos', () => {
  assert.match(ponte, /content\.querySelector\('#sgmrVisuals'\)/);
  assert.match(ponte, /content\.querySelector\('#sgmDiaPanel'\)/);
  assert.match(ponte, /content\.querySelector\('\.sgmr-team-office-panel'\)/);
  assert.match(ponte, /content\.querySelector\('\.sgmr-buildings-panel'\)/);
  assert.match(ponte, /document\.body\.classList\.contains\('sgmr-presenting'\)/);
});

test('V55.62: cartões e gráfico diário respeitam os filtros principais', () => {
  assert.match(ponte, /const recorte = filtered\.filter\(isPlanningRow\)/);
  assert.match(ponte, /const valoresRecorte = \[/);
  assert.match(ponte, /const linhas = new Map\(filtered\.filter\(isPlanningRow\)\.map/);
  assert.match(ponte, /fmtN\(valor\)/);
});

test('V55.62: o bloqueador legado permite clicar Apresentar Resultados antes do onclick', () => {
  assert.match(ponte, /const permitido = el =>/);
  assert.match(ponte, /\.sgmr-present-btn,\.sgmr-presentation-toolbar,\[data-sgmr-nav\],\[data-sgmr-close\]/);
  assert.match(ponte, /\.sgmr-show-buildings,\.sgmr-show-team-office/);
  assert.match(ponte, /if \(!c \|\| permitido\(c\)\) return/);
  assert.match(ponte, /ev\.preventDefault\(\); ev\.stopImmediatePropagation\(\)/);
  assert.match(ponte, /presentationBtn\.onclick = e =>/);
});

test('V55.62a: abas de equipes e edifícios continuam resolvidas após renomear títulos', () => {
  assert.match(ponte, /el\.classList\.contains\('sgmr-team-office-panel'\)/);
  assert.match(ponte, /'05 · Detalhamento por equipe e especialidade'\]\.includes\(nome\(el\)\)/);
  assert.match(ponte, /el\.classList\.contains\('sgmr-buildings-panel'\)/);
  assert.match(ponte, /'06 · Evolução por edifício'\]\.some\(titulo => \(nome\(el\) \|\| ''\)\.startsWith\(titulo\)\)/);
  assert.match(ponte, /content\.querySelector\('\.sgmr-buildings-panel'\)/);
});

test('V55.62b: identifica o painel Avanço por edifício mesmo com o ícone de ajuda no H2', () => {
  assert.match(ponte, /\(nome\(el\) \|\| ''\)\.startsWith\('Avanço por edifício'\)/);
  assert.match(ponte, /\.some\(titulo => \(nome\(el\) \|\| ''\)\.startsWith\(titulo\)\)/);
});
