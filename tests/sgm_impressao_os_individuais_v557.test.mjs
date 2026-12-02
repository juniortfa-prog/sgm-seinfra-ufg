import test from 'node:test';
import assert from 'node:assert/strict';
import {htmlRoteirosDia} from '../src/sgm_piloto_impressao_local.mjs';
const routeId='00000000-0000-4000-8000-000000000001';
const otId='00000000-0000-4000-8000-000000000002';
const model={kanban:[{id:routeId,dia:'2026-12-01',revisao:'aprovado',equipe:'Equipe 1',oficina:'Eletrica',ot:[{work_order_id:otId,title:'Luz corredor',location_label:'Local fictício',os_count:2}]}]};
const targets=[{work_order_id:otId,os_id:'OS-DEMO-001',os_state:'concluida'},
{work_order_id:otId,os_id:'OS-DEMO-002',os_state:'pendente'}];
test('PDF HTML identifica as duas OS e seus estados sem apagar a OT',()=>{
 const html=htmlRoteirosDia(model,'2026-12-01','Gestor',targets);
 assert.match(html,/OS-DEMO-001 \(concluída\)/); assert.match(html,/OS-DEMO-002 \(aberta\)/);
 assert.match(html,/HOMOLOGAÇÃO LOCAL/);assert.match(html,/Roteiros aprovados:<\/b> 1/);
});
test('impressao bloqueia OS faltante, adulterada e dia sem aprovacao',()=>{
 assert.throws(()=>htmlRoteirosDia(model,'2026-12-01','Gestor',targets.slice(1)),/divergentes/);
 assert.throws(()=>htmlRoteirosDia(model,'2026-12-01','Gestor',[...targets,targets[0]]),/duplicada/);
 assert.throws(()=>htmlRoteirosDia(model,'2026-12-02','Gestor',targets),/Não há roteiros/);
});
test('modelo de impressão antigo de três argumentos permanece compatível',()=>{
 assert.match(htmlRoteirosDia(model,'2026-12-01','Gestor'),/Luz corredor/);
});
