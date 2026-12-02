import test from 'node:test';
import assert from 'node:assert/strict';
import {injetarMetricasNativasV557,validarIndicadoresNativos,INDICADORES_NATIVOS_V557} from '../src/sgm_metricas_nativas_v557.mjs';
const origem='http://127.0.0.1:5173';
const canal='11111111-2222-3333-4444-555555555555';
const html='<!doctype html><html><body><div id="headerMetrics"></div><script id="sgm-piloto-ponte-v557"></script></body></html>';
const dados={os_total:4,os_pendentes:3,os_concluidas:1,os_abertas_com_apontamento:0,ots_aprovadas:3,ots_concluidas:1,roteiros_aprovados:3};
test('aceita balanço consistente da auditoria: 4 OS, 3 abertas, 1 concluída',()=>assert.equal(validarIndicadoresNativos(dados),true));
test('recusa balanço contraditório',()=>assert.throws(()=>validarIndicadoresNativos({...dados,os_pendentes:4}),/inconsistente/));
test('recusa números inválidos e negativos',()=>assert.throws(()=>validarIndicadoresNativos({...dados,os_total:-1}),/inválido/));
test('recusa mais OT concluídas que aprovadas',()=>assert.throws(()=>validarIndicadoresNativos({...dados,ots_concluidas:4}),/OT inconsistente/));
test('seis indicadores com rótulos próprios da programação aprovada',()=>assert.equal(INDICADORES_NATIVOS_V557.length,6));
test('injeta script separado, sem modificar html legado existente',()=>{
  const novo=injetarMetricasNativasV557(html,origem,canal);
  assert.match(novo,/id="sgm-piloto-ponte-v557"/);
  assert.match(novo,/id="sgm-metricas-nativas-v557"/);
  assert.match(novo,/id="headerMetrics"/);
  assert.match(novo,/SGM_PILOTO_BALANCO_AUTORIZADO_V557/);
  assert.match(novo,/PostgreSQL LOCAL/);
  assert.match(novo,/\<\/body\>\<\/html\>/);
});
test('injecao duplicada é recusada',()=>{
  const novo=injetarMetricasNativasV557(html,origem,canal);
  assert.throws(()=>injetarMetricasNativasV557(novo,origem,canal),/já injetado/);
});
test('recusa origem remota e canal inapropriado',()=>{
 assert.throws(()=>injetarMetricasNativasV557(html,'https://exemplo.com',canal),/inválidos/);
 assert.throws(()=>injetarMetricasNativasV557(html,origem,'invalido'),/inválidos/);
});
test('recusa referencia original divergente',()=>assert.throws(()=>injetarMetricasNativasV557('<html><body></body></html>',origem,canal),/incompatível/));
