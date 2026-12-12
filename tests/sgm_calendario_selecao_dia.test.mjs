import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../referencia/SGM_V55_14_interface_sem_dados.html', import.meta.url),'utf8');
const bridge = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url),'utf8');

test('calendário: clicar no dia mantém o calendário e atualiza seleção', () => {
  assert.match(html, /document\.querySelectorAll\('\[data-month-day\]'\)\.forEach\(b=>b\.onclick=\(\)=>\{monthlySelected=b\.dataset\.monthDay;monthlyView=monthlySelected\.slice\(0,7\)\+'-01';render\(\)\}\)/);
  assert.match(bridge, /if \(tab === 12 && e\.hasAttribute\('data-month-day'\)\) return/);
  const clickBlock = bridge.slice(bridge.indexOf('// O clique em um dia do Calendário pertence'), bridge.indexOf('  }, true);',bridge.indexOf('// O clique em um dia do Calendário pertence')));
  assert.doesNotMatch(clickBlock, /tab=22|stopImmediatePropagation|preventDefault/);
});

test('os três painéis de calendário usam monthlySelected, sem data fixa', () => {
  assert.match(bridge,/const dia = typeof monthlySelected === 'string' \? monthlySelected : hoje\(\)/);
  assert.match(bridge,/const roteiros = rotasOficiais\.filter\(r => r\.dia === dia\)/);
  assert.match(bridge,/if \(tab === 12\) decorarCalendarioOficial\(\)/);
  assert.match(html,/const chosen=monthlySelected,data=schedule\.get\(chosen\)/);
  assert.match(bridge,/Simulação de capacidade · /);
});
