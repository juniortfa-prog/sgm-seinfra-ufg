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
 assert.match(html,/function cut\(period=F\.period\)/);
});
test('V55.87: corte temporal do cabeçalho visível e válido para todas as páginas; demais filtros só em Resultados',()=>{
 assert.match(html,/r\.date>=cut\(F\.period\)/);
 assert.match(html,/document\.querySelector\('\.headerPeriod'\)\?\.classList\.remove\('hidden'\)/);
 assert.match(html,/const c=cut\(F\.period\),q=norm\(useFilters\?f\.q:''\)/);
 assert.match(html,/\(!useFilters\|\|!f\.team\|\|planTeam\(r\)===f\.team\)/);
});
test('Mobilização não recebe filtros de equipe ou oficina da página Resultados',()=>{
 const start=html.indexOf('function supportAllocationForDay');
 const end=html.indexOf('function supportCardsForKanban',start);
 const block=html.slice(start,end);
 assert.doesNotMatch(block,/F\.(team|office|site|div|q|priority|status|category)/);
});
