import test from 'node:test';
import assert from 'node:assert/strict';
import { montarVisoesProgramacao } from '../src/sgm_visoes_programacao.mjs';
const fixture = () => ({
  campaign_id: 'camp-fixture', from:'2026-11-30', to:'2026-12-05', route_count: 3,
  item_count: 3, routes: [
    {id:'r1',planned_for:'2026-12-01',team:'Equipe 1',office:'Eletrica',review:'rascunho',revision:1,items:[
      {work_order_id:'ot-1',sequence:1,title:'Quadro',location_label:'Local 1',state:'programada',revision:2,team:'Equipe 1',office:'Eletrica',os_count:2},
      {work_order_id:'ot-2',sequence:2,title:'Luz',location_label:'Local 2',state:'programada',revision:2,team:'Equipe 1',office:'Eletrica',os_count:1}
    ]},
    {id:'r2',planned_for:'2026-12-02',team:'Equipe 1',office:'Eletrica',review:'rascunho',revision:1,items:[]},
    {id:'r3',planned_for:'2026-12-01',team:'Equipe 2',office:'Hidraulica',review:'rascunho',revision:1,items:[
      {work_order_id:'ot-3',sequence:1,title:'Vazamento',location_label:'Local 3',state:'programada',revision:2,team:'Equipe 2',office:'Hidraulica',os_count:1}
    ]}
  ]
});
test('3D.4: kanban, agenda, calendario compartilham a mesma programacao',()=>{
  const vm=montarVisoesProgramacao(fixture());
  assert.equal(vm.kanban.length,3);
  assert.equal(vm.agenda.length,3);
  assert.equal(vm.calendario.length,2);
  assert.equal(vm.calendario[0].ots.length,3);
  assert.equal(vm.calendario[1].ots.length,0);
});
test('3D.4: roteiro vazio permanece visivel',()=>{
  const vm=montarVisoesProgramacao(fixture());
  assert.equal(vm.kanban.find(x=>x.id==='r2').ot.length,0);
});
test('3D.4: OT duplicada e recusada em qualquer visao',()=>{
  const p=fixture(); p.routes[2].items[0].work_order_id='ot-1';
  assert.throws(()=>montarVisoesProgramacao(p),/duplicada/);
});
test('3D.4: consulta com contagem inconsistente e recusada',()=>{
  const p=fixture();p.item_count=4;
  assert.throws(()=>montarVisoesProgramacao(p),/quantidade/);
});
