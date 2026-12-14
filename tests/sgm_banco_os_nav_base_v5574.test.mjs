import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../referencia/SGM_V55_14_interface_sem_dados.html', import.meta.url), 'utf8');
const bridge = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url), 'utf8');

test('V55.75: Banco de OS só está na navegação Planejamento da base V55.74', () => {
  const nav = html.slice(html.indexOf('const navGroups=['), html.indexOf('].map(g=>', html.indexOf('const navGroups=[')));
  assert.ok(nav.length > 100, 'a navegação agrupada original deve existir');
  assert.match(nav, /label:'Visão geral'.*?Resumo do plano.*?Diagnóstico.*?Resultados/);
  assert.doesNotMatch(nav.match(/label:'Visão geral'[\s\S]*?(?=label:'Planejamento')/)?.[0] ?? '', /Banco de OS/);
  const planning = nav.match(/label:'Planejamento'[\s\S]*?(?=label:'Cadastramento')/)?.[0] ?? '';
  assert.match(planning, /\[24,'Banco de OS'\],\[22,'Kanban'\],\[12,'Calendário'\]/);
  assert.doesNotMatch(planning, /Áreas e zeladoria/);
  assert.match(nav, /label:'Cadastramento'.*?Profissionais.*?Localidades · edifícios/);
});

test('V55.75: Banco é seleção e criação, enquanto Kanban conserva o horizonte V55.74', () => {
  assert.match(bridge, /function bancoFiltradas\(\)/);
  assert.match(bridge, /function bancoSelecionarFiltradas\(\)/);
  assert.match(bridge, /data-sgmb-select-filtered/);
  assert.match(bridge, /const ok = typeof uiConfirm === 'function'/);
  assert.match(bridge, /if \(!ok \|\| pendente \|\| tab !== 24\) return/);
  assert.match(bridge, /function decorarCalendarioIntegrado\(\)/);
  assert.match(bridge, /function decorarCalendarioOficial\(\)/);
  assert.match(bridge, /for \(let n = 0; n < 4; n\+\+\)/);
});

test('V55.75: não insere Banco dinamicamente em aba Visão geral', () => {
  const start=bridge.indexOf('function instalarMenuBancoOS()');
  const end=bridge.indexOf('const canTabBancoAnterior',start);
  const menu=bridge.slice(start,end);
  assert.ok(start > 0 && end > start);
  assert.doesNotMatch(menu, /createElement\('button'\)/);
  assert.match(menu, /querySelector\('\[data-tab="24"\]'\)/);
});
