import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../referencia/SGM_V55_14_interface_sem_dados.html', import.meta.url), 'utf8');

test('V55.63: a mobilização apresenta uma orientação sequencial clara', () => {
  assert.match(html, /id="sgm-v563-mobil-clean"/);
  assert.match(html, /Mobilização das equipes/);
  assert.match(html, /01<\/b> Preparar/);
  assert.match(html, /02<\/b> Programar/);
  assert.match(html, /03<\/b> Conferir/);
  assert.match(html, /data-v542-section="kanban">Abrir programação/);
});

test('V55.63: apresentação preserva os campos e comandos originais', () => {
  assert.match(html, /if\(planIdx>=0\)sections\.resumo\.splice\(planIdx,1\)/);
  assert.match(html, /sections\.resumo\.unshift\(panelOriginal\)/);
  assert.match(html, /id="start"/);
  assert.match(html, /data-v47-go-day/);
  assert.match(html, /data-v542-pane/);
  assert.match(html, /data-v542-collapse/);
  assert.match(html, /v542ShowMobilSection\(button\.dataset\.v542Section\)/);
});

test('V55.63: remove faixas repetidas e data fixa antiga do resumo', () => {
  assert.match(html, /sections\.resumo=sections\.resumo\.filter\(x=>!x\.includes\('Quadro de programação:'\)\)/);
  assert.doesNotMatch(html, /<div class="v555-start-explainer">A data/);
  assert.match(html, /A data é o ponto de partida do planejamento/);
  assert.match(html, /Início previsto/);
});

test('V55.63: diferenciar total de OT e roteiros sem recalcular dados', () => {
  assert.match(html, /\$\{stats\.routes\}.*roteiros ativos no 1º dia/);
  assert.match(html, /\$\{stats\.ot\}.*OT vinculadas ao 1º dia/);
  assert.match(html, /\$\{stats\.pending\}.*roteiros aguardando aprovação/);
  assert.match(html, /\$\{otN\}.*OT no plano automático/);
});

test('V55.63: permanece responsivo e não altera o Kanban por OT', () => {
  assert.match(html, /@media\(max-width:700px\).*\.v563-hero/);
  assert.match(html, /sections\.kanban=\[v545Board\(\)\]/);
  assert.match(html, /dispatch=function\(a\)\{v47EnsureAuto\(\);return v542MobilizationLayout/);
});

test('V55.63a: menus redundantes não aparecem entre as ferramentas da Mobilização', () => {
  const start = html.indexOf('const v542MobilMenu=[');
  const end = html.indexOf('];', start);
  assert.ok(start > 0 && end > start);
  const nav = html.slice(start,end);
  for (const id of ['frentes','impedimentos','seguranca']) {
    assert.doesNotMatch(nav, new RegExp("id:'" + id + "'"));
  }
  for (const id of ['resumo','capacidade','prioridades','escala','kanban','gantt']) {
    assert.match(nav, new RegExp("id:'" + id + "'"));
  }
  assert.match(html, /ETAPA \$\{esc\(item\.icon\)\} DE 6/);
  assert.match(html, /prioridades:'escala',escala:'kanban',kanban:'gantt'/);
});

test('V55.63a: o cartão do primeiro dia só é suprimido da Mobilização', () => {
  assert.match(html, /function v47PlanBox\(\)/);
  assert.match(html, /if\(planIdx>=0\)sections\.resumo\.splice\(planIdx,1\)/);
  assert.doesNotMatch(html, /\$\{planCard\?/);
  assert.match(html, /data-v47-go-day/);
});

test('V55.63a: banner de data não aparece em Mobilização, mas continua nos módulos de operação', () => {
  assert.match(html, /if\(typeof tab==='undefined'\|\|!\[9,12,17,22\]\.includes\(tab\)\)return/);
  assert.match(html, /id='sgmInicioFaixa'/);
  assert.match(html, /sgm-i-alerta/);
});

test('V55.63a: não mostrar calendário auxiliar e primeiro dia útil na visão inicial', () => {
  assert.match(html, /\.v542-pane\[data-v542-pane="resumo"\] #pickDate/);
  assert.match(html, /\.v542-pane\[data-v542-pane="resumo"\] #dateHint/);
  assert.match(html, /#customCalendar\{display:none!important\}/);
  assert.match(html, /id="start"/);
  assert.match(html, /id="applyDate"/);
});
