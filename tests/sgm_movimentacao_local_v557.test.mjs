import test from 'node:test';
import assert from 'node:assert/strict';
import { conferirMovimento, gravarMovimentoLocal } from '../src/sgm_movimentacao_local.mjs';
import { readFileSync } from 'node:fs';
import { injetarPonteV557 } from '../src/sgm_piloto_ponte_v557.mjs';

const id = (n)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const campaign=id(90), otId=id(4), routeA=id(1), routeB=id(2);
const from='2026-11-30', to='2026-12-07';
const item={work_order_id:otId,sequence:1,title:'OT ficticia',location_label:'Predio ficticio',
  team:'Equipe 1',office:'Eletrica',revision:2,os_count:1,state:'programada'};
const payload=(moved=false)=>({campaign_id:campaign,from,to,route_count:2,item_count:1,routes:[
  {id:routeA,planned_for:'2026-12-01',team:'Equipe 1',office:'Eletrica',review:'rascunho',revision:1,
   items:moved?[]:[item]},
  {id:routeB,planned_for:'2026-12-02',team:'Equipe 1',office:'Eletrica',review:'rascunho',revision:1,
   items:moved?[{...item,revision:3}]:[]},
]});
const model={kanban:[{id:routeA,dia:'2026-12-01',equipe:'Equipe 1',oficina:'Eletrica',revisao:'rascunho',ot:[item]},
  {id:routeB,dia:'2026-12-02',equipe:'Equipe 1',oficina:'Eletrica',revisao:'rascunho',ot:[]}]};
const action={workOrderId:otId,routeId:routeB,expectedRevision:2};

test('3D.7: valida destino compatível, identidade e revisão antes de escrever',()=>{
  const checked=conferirMovimento(model,action);
  assert.equal(checked.destino.id,routeB);
  assert.throws(()=>conferirMovimento(model,{...action,routeId:routeA}),/outro roteiro/);
  assert.throws(()=>conferirMovimento(model,{...action,routeId:id(5)}),/outro roteiro/);
  assert.throws(()=>conferirMovimento(model,{...action,expectedRevision:1}),/alterada/);
  assert.throws(()=>conferirMovimento(model,{...action,workOrderId:'teste'}),/invalida/);
  assert.throws(()=>conferirMovimento({...model,kanban:[model.kanban[0],{...model.kanban[1],revisao:'aprovado'}]},action),/aprovado/);
  assert.throws(()=>conferirMovimento({...model,kanban:[model.kanban[0],{...model.kanban[1],oficina:'Hidraulica'}]},action),/equipe e oficina/);
});

test('3D.7: grava via RPC e relê programação antes da confirmação visual',async()=>{
  const calls=[];
  const client={rpc:async(name,args)=>{
    calls.push([name,args]);
    return name==='sgm_posicionar_ot'
      ?{data:{changed:true,work_order_id:otId,route_id:routeB,revision:3},error:null}
      :{data:payload(true),error:null};
  }};
  const result=await gravarMovimentoLocal(client,campaign,model,action,{from,to});
  assert.deepEqual(calls.map(x=>x[0]),['sgm_posicionar_ot','sgm_consultar_programacao']);
  assert.equal(calls[0][1].p_expected_revision,2);
  assert.equal(calls[0][1].p_campaign_id,campaign);
  assert.equal(result.modelo.kanban[1].ot[0].revision,3);
  assert.equal(result.modelo.otTotal,1);
});

test('3D.7: erro da RPC não altera o modelo local',async()=>{
  let calls=0;
  const client={rpc:async()=>{calls++;return {data:null,error:{code:'42501'}}}};
  await assert.rejects(()=>gravarMovimentoLocal(client,campaign,model,action,{from,to}),/recusada/);
  assert.equal(calls,1);
  assert.equal(model.kanban[0].ot.length,1);
});

test('3D.7: conflito de revisão é identificado sem sobrescrever cartão',async()=>{
  const client={rpc:async()=>({data:null,error:{code:'40001'}})};
  await assert.rejects(()=>gravarMovimentoLocal(client,campaign,model,action,{from,to}),e=>e.code==='SGM_CONFLITO_REVISAO');
});

test('3D.7: rejeita resposta incoerente do PostgreSQL',async()=>{
  const client={rpc:async()=>({data:{changed:false,work_order_id:otId,route_id:routeB,revision:2}})};
  await assert.rejects(()=>gravarMovimentoLocal(client,campaign,model,action,{from,to}),/inesperada/);
});

test('3D.7: ponte permanece em iframe sandbox e entrega ao pai só IDs/revisão',()=>{
  const source=readFileSync(new URL('../src/sgm_piloto_ponte_v557.mjs',import.meta.url),'utf8');
  const pilot=readFileSync(new URL('../src/sgm_piloto_original_v557.mjs',import.meta.url),'utf8');
  const template='<html><head></head><body><div id="content"></div><script id="data">{"rows":[]}</script></body></html>';
  const html=injetarPonteV557(template,'http://127.0.0.1:5173',id(33));
  assert.match(html,/SGM_PILOTO_MOVER_OT_V557/);
  assert.match(source,/event\.source!==window\.parent/);
  assert.match(source,/event\.origin!==origemConfiavel/);
  assert.match(source,/evento|event/);
  assert.match(pilot,/event\.origin!=='null'/);
  assert.match(pilot,/iframe\.setAttribute\('sandbox','allow-scripts'\)/);
  assert.match(source,/SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557/);
  assert.doesNotMatch(pilot+source,/https:\/\/whjvmlcdomtmmgdzdheu|service_role|sb_secret_/);
  assert.doesNotMatch(source,/client\.rpc|supabase\.rpc/);
});
