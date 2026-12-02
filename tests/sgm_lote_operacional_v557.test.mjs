import test from 'node:test';
import assert from 'node:assert/strict';
import { prepararEstadosOperacionaisV557, injetarEstadoNativoV557 } from '../src/sgm_estados_operacionais_v557.mjs';
const ids=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002'];
const model={kanban:[{id:ids[0],revisao:'aprovado',ot:[{work_order_id:ids[1],os_count:2}]}]};
const targets=[{work_order_id:ids[1],route_id:ids[0],os_id:'OS-DEMO-001',day:'2026-12-01',os_state:'concluida'},
               {work_order_id:ids[1],route_id:ids[0],os_id:'OS-DEMO-002',day:'2026-12-01',os_state:'pendente'}];
test('preserva 2 identificadores de OS e seus estados exatos',()=>{
 const result=prepararEstadosOperacionaisV557(targets,model);
 assert.equal(result.length,2);assert.deepEqual(result.map(x=>x.os_state),['concluida','pendente']);
});
test('nao inclui OS sem autorizacao no modelo',()=>{
 assert.throws(()=>prepararEstadosOperacionaisV557([...targets,{...targets[0],os_id:'OS-DEMO-009',route_id:ids[1]}],model),/fora do escopo/);
});
test('recusa vinculo ausente e OS duplicada',()=>{
 assert.throws(()=>prepararEstadosOperacionaisV557(targets.slice(0,1),model),/incompleto/);
 assert.throws(()=>prepararEstadosOperacionaisV557([...targets,targets[0]],model),/duplicada/);
});
test('recusa OT repetida e formato indevido',()=>{
 assert.throws(()=>prepararEstadosOperacionaisV557(targets,{kanban:[...model.kanban,...model.kanban]}),/OT aprovada inconsistente/);
 assert.throws(()=>prepararEstadosOperacionaisV557('x',model),/invalidos/);
});
test('injeta uma vez dentro de HTML original, sem acesso ao banco',()=>{
 const doc='<html><head></head><body><div id="sgm-metricas-nativas-v557"></div></body></html>';
 const out=injetarEstadoNativoV557(doc,'http://127.0.0.1:5173','00000000-0000-4000-8000-000000000001');
 assert.match(out,/SGM_PILOTO_ESTADOS_OPERACIONAIS_V557/);
 assert.match(out,/sgmPainelHistorico/);
 assert.throws(()=>injetarEstadoNativoV557(out,'http://127.0.0.1:5173','00000000-0000-4000-8000-000000000001'),/já injetado/);
});
