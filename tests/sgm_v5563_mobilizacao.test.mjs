import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as __vm from 'node:vm';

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
  assert.match(html, /resumo:'kanban',kanban:'prioridades',prioridades:'capacidade',capacidade:'escala',escala:'gantt'/);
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

test('V55.64: retirar Aplicar apenas da apresentação de mobilização', () => {
  assert.match(html, /\.v542-pane\[data-v542-pane="resumo"\] #applyDate\{display:none!important\}/);
  assert.match(html, /data-sgm-inicio-abrir>Alterar data de início/);
  assert.match(html, /id="applyDate"/);
  assert.match(html, /SGM_INICIO_SOLICITAR_V5514/);
});

test('V55.64: simplificar prioridade sem apagar a classificação do motor', () => {
  assert.match(html, /title:'Prioridades das OS',sub:'Ordem de atendimento'/);
  const i = html.indexOf('const v542MobilMenu=[');
  const j = html.indexOf('];',i);
  assert.doesNotMatch(html.slice(i,j), /H1, H2, H3 e pendências/);
  assert.match(html, /function v545TierLabel\(o\)/);
});

test('V55.64: escala dinâmica permite escolher o dia e usa as rotas existentes', () => {
  assert.match(html, /function v564EscalaPorData\(\)/);
  assert.match(html, /id="v564EscalaDia" type="date"/);
  assert.match(html, /v564EscalaDia=e\.target\.value;render\(\)/);
  assert.match(html, /sections\.escala=\[v564EscalaPorData\(\)\]/);
  assert.match(html, /v42RouteList\(\)\.filter/);
});

test('V55.64: Gantt é derivado de roteiros existentes, não do plano estimado', () => {
  assert.match(html, /function v564GanttPorRoteiros\(\)/);
  assert.match(html, /sections\.gantt=\[v564GanttPorRoteiros\(\)\]/);
  assert.match(html, /v564Rotas\(\)\.filter/);
  assert.match(html, /id="v564GanttInicio"/);
  assert.match(html, /v564GanttInicio=e\.target\.value;render\(\)/);
});

test('V55.64: serviço não concluído de dia anterior aparece em A programar', () => {
  assert.match(html, /function v564PendenteDeDiaAnterior\(otId\)/);
  assert.match(html, /v53OTActiveCount\(o\)>0/);
  assert.match(html, /rotas\.some\(r=>r\.date<hojeISO\) && !rotas\.some\(r=>r\.date>=hojeISO\)/);
  assert.match(html, /v42State\.routes\.filter\(r=>r\.date>=dataAtual\)/);
  assert.match(html, /Atendimento anterior não concluído/);
  assert.match(html, /A programar/);
  assert.match(html, /reabra o roteiro antes de remarcar/);
  assert.match(html, /SGM_INICIO_SOLICITAR_V5514/);
});

test('V55.64: o Gantt representa os dias programados numa linha do tempo', () => {
  assert.match(html, /class="v564-track"/);
  assert.match(html, /class="v564-tick"/);
  assert.match(html, /Linha do tempo \(28 dias\)/);
  assert.match(html, /Date\.parse\(r\.date/);
});

test('V55.64: no banco, a data inicial não deve ser aplicada localmente pelo campo legado', () => {
  assert.match(html, /D\.integration\?'readonly title=/);
  assert.match(html, /data-sgm-inicio-abrir/);
});

test('V55.64: situação vencida é derivada das rotas, sem exclusão nem alteração', () => {
  const vm = requireVm();
  const start = html.indexOf('function v564PendenteDeDiaAnterior(otId){');
  const end = html.indexOf('\nfunction v545Board(){',start);
  assert.ok(start>0 && end>start);
  const fn = vm.runInNewContext(html.slice(start,end) + '\n v564PendenteDeDiaAnterior;', {
    v42State: { routes: [
      {date:'2026-12-09',items:[{otId:'ot-passada'}]},
      {date:'2026-12-09',items:[{otId:'ot-movida'}]},
      {date:'2026-12-12',items:[{otId:'ot-movida'}]},
      {date:'2026-12-11',items:[{otId:'ot-hoje'}]}
    ] },
    localToday:()=> '2026-12-11'
  });
  assert.equal(fn('ot-passada'),true);
  assert.equal(fn('ot-movida'),false);
  assert.equal(fn('ot-hoje'),false);
  assert.equal(fn('ot-inexistente'),false);
});
function requireVm(){return __vm;}

test('V55.64: menu lateral prioriza visão, Kanban, prioridades e mantém próximos passos coerentes', () => {
  const inicio = html.indexOf('const v542MobilMenu=[');
  const fim = html.indexOf('];',inicio);
  const menu = html.slice(inicio,fim);
  const ids = [...menu.matchAll(/\{id:'([^']+)'/g)].map(x=>x[1]);
  assert.deepEqual(ids,['resumo','kanban','prioridades','capacidade','escala','gantt']);
  assert.match(html, /const after=\{resumo:'kanban',kanban:'prioridades',prioridades:'capacidade',capacidade:'escala',escala:'gantt'\}/);
  assert.match(menu, /title:'Kanban semanal',sub:'Programar e reprogramar OT'/);
});
