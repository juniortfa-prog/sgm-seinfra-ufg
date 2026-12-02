import test from 'node:test';
import assert from 'node:assert/strict';
import {calcularBalancoAutorizado,consultarBalancoLocal} from '../src/sgm_balanco_operacional_local.mjs';
const ot = (id,state) => ({work_order_id:id,state});
const rota = (id,review,items) => ({id,revisao:review,ot:items});
const model={kanban:[
  rota('r1','aprovado',[ot('ot1','concluida')]),
  rota('r2','aprovado',[ot('ot2','programada')]),
  rota('r3','aprovado',[ot('ot3','programada')]),
]};
const alvos=[
  {os_id:'OS-DEMO-003',work_order_id:'ot1',os_state:'concluida',last_outcome:'concluida'},
  {os_id:'OS-DEMO-001',work_order_id:'ot3',os_state:'pendente',last_outcome:null},
  {os_id:'OS-DEMO-002',work_order_id:'ot3',os_state:'pendente',last_outcome:null},
  {os_id:'OS-DEMO-004',work_order_id:'ot2',os_state:'pendente',last_outcome:'parcial'},
];
test('balanço confirmado na auditoria 3D14A: 4 OS, 1 baixa, 3 pendentes',()=>{
  const b=calcularBalancoAutorizado(alvos,model);
  assert.equal(b.os_total,4);assert.equal(b.os_concluidas,1);
  assert.equal(b.os_pendentes,3);assert.equal(b.ots_aprovadas,3);
  assert.equal(b.ots_concluidas,1);assert.equal(b.roteiros_aprovados,3);
});
test('apontamento parcial continua pendente',()=>{
  assert.equal(calcularBalancoAutorizado(alvos,model).os_abertas_com_apontamento,1);
});
test('atendimento realizado não encerra OS sem baixa',()=>{
  const b=calcularBalancoAutorizado(alvos.map(o=>o.os_id==='OS-DEMO-004'?{...o,last_outcome:'concluida'}:o),model);
  assert.equal(b.os_pendentes,3);assert.equal(b.os_executadas_aguardando_baixa,1);
});
test('escopo com somente Equipe 1 exclui a OS da Equipe 2',()=>{
  const m={kanban:[model.kanban[0],model.kanban[2]]};
  const a=alvos.filter(o=>o.work_order_id!=='ot2');
  const b=calcularBalancoAutorizado(a,m);
  assert.equal(b.os_total,3);assert.equal(b.os_concluidas,1);
  assert.equal(b.os_pendentes,2);assert.equal(b.roteiros_aprovados,2);
});
test('roteiro pendente fica fora da conta',()=>{
  const m={kanban:[model.kanban[0],{...model.kanban[1],revisao:'rascunho'},model.kanban[2]]};
  const a=alvos.filter(o=>o.work_order_id!=='ot2');
  assert.equal(calcularBalancoAutorizado(a,m).os_total,3);
});
test('OS duplicada é recusada',()=>{
  assert.throws(()=>calcularBalancoAutorizado([...alvos,alvos[0]],model),/OS repetida/);
});
test('OT duplicada é recusada',()=>{
  const m={kanban:[...model.kanban,rota('r4','aprovado',[ot('ot1','concluida')])]};
  assert.throws(()=>calcularBalancoAutorizado(alvos,m),/OT repetida/);
});
test('alvo fora do escopo é recusado',()=>{
  assert.throws(()=>calcularBalancoAutorizado([...alvos,{os_id:'x',work_order_id:'ot4',os_state:'pendente'}],model),/vínculo/);
});
test('sem programação autorizada resulta em zero',()=>{
  const b=calcularBalancoAutorizado([],{kanban:[]});
  assert.equal(b.os_total,0);assert.equal(b.os_pendentes,0);
});
test('consulta usa RPC de execução já autorizada pelo banco',async()=>{
  let called=0;
  const client={rpc:async(name,args)=>{called++;assert.equal(name,'sgm_consultar_alvos_execucao');
   assert.equal(args.p_from,'2026-12-01');return {data:[],error:null};}};
  const b=await consultarBalancoLocal(client,'123e4567-e89b-42d3-a456-426614174000','2026-12-01','2026-12-07',{kanban:[]});
  assert.equal(called,1);assert.equal(b.os_total,0);
});
test('falha de RPC é propagada; não inventa número',async()=>{
  const client={rpc:async()=>({data:null,error:{code:'42501'}})};
  await assert.rejects(()=>consultarBalancoLocal(client,'123e4567-e89b-42d3-a456-426614174000',
    '2026-12-01','2026-12-07',{kanban:[]}),/sem permissao/);
});
