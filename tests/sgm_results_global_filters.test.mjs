import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../referencia/SGM_V55_14_interface_sem_dados.html',import.meta.url),'utf8');

test('Resultados é acessível a todos os perfis, sem escopo de equipe/oficina',()=>{
 assert.match(html,/return t===11\|\|\s*\(t===19\?/);
 assert.match(html,/function v549ReferenceRows\(\)[\s\S]*?const p=D\.rows\.filter/);
});
test('Filtros de demandas são exibidos e aplicados exclusivamente em Resultados',()=>{
 assert.match(html,/const useFilters=tab===11/);
 assert.match(html,/\$\('filters'\)\.classList\.toggle\('hidden',tab!==11\)/);
 assert.match(html,/avField\.classList\.toggle\('hidden',tab!==11\)/);
 assert.match(html,/function cut\(period=\(tab===11\?F\.period:defaults\.period\)\)/);
});
test('Indicadores gerais do cabeçalho mantêm corte fixo e não herdam filtros de Resultados',()=>{
 assert.match(html,/r\.date>=cut\(defaults\.period\)/);
 assert.match(html,/document\.querySelector\('\.headerPeriod'\)\?\.classList\.add\('hidden'\)/);
});
test('Mobilização não recebe filtros de equipe ou oficina da página Resultados',()=>{
 const start=html.indexOf('function supportAllocationForDay');
 const end=html.indexOf('function supportCardsForKanban',start);
 const block=html.slice(start,end);
 assert.doesNotMatch(block,/F\.(team|office|site|div|q|priority|status|category)/);
});
