import test from 'node:test';
import assert from 'node:assert/strict';
import {consultarAlvosExecucaoLocal,validarAlvosExecucao} from '../src/sgm_consulta_alvos_execucao_local.mjs';
import {selecionarApontaveis,textoAlvo} from '../src/sgm_formulario_execucao_local.mjs';
import {registrarAtendimentoLocal,validarDadosApontamento} from '../src/sgm_apontamento_execucao_local.mjs';
const CAMP='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OT='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ROUTE='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ITEM={route_id:ROUTE,work_order_id:OT,revision:3,day:'2026-12-01',
  team:'Equipe 1',office:'Eletrica',os_id:'OS-DEMO-001',title:'Visita',
  location:'Sala ficticia',os_state:'pendente',last_outcome:null};
test('consulta lista alvos oficiais OT-OS e nao efetua DML',async()=>{
  let name,args;
  const client={rpc:async(n,a)=>{name=n;args=a;return {data:[ITEM],error:null}}};
  const d=await consultarAlvosExecucaoLocal(client,CAMP,'2026-12-01','2026-12-07');
  assert.equal(name,'sgm_consultar_alvos_execucao');
  assert.deepEqual(Object.keys(args).sort(),['p_campaign_id','p_from','p_to']);
  assert.equal(d[0].os_id,'OS-DEMO-001');
});
test('bloqueia alvo duplicado',()=>assert.throws(()=>validarAlvosExecucao([ITEM,ITEM])));
test('bloqueia alvo com revisao invalida',()=>assert.throws(()=>validarAlvosExecucao([{...ITEM,revision:0}])));
test('bloqueia mensagem de banco invalida',async()=>{
  await assert.rejects(consultarAlvosExecucaoLocal({rpc:async()=>({data:{},error:null})},CAMP,'2026-12-01','2026-12-07'));
});
test('scope visual so permite dias ja programados e nao futuros',()=>{
  assert.equal(selecionarApontaveis([ITEM,{...ITEM,day:'2026-12-02'}],'2026-12-01').length,1);
});
test('registro encerrado nao esta entre alvos permitidos',()=>{
  assert.equal(selecionarApontaveis([{...ITEM,os_state:'concluida'}],'2026-12-01').length,0);
});
test('limite de 30 dias apos programacao',()=>{
  assert.equal(selecionarApontaveis([ITEM],'2027-01-05').length,0);
});
test('rotulo do item mostra OS individual sem UUID no lugar do numero',()=>{
  const t=textoAlvo(ITEM);assert.match(t,/OS-DEMO-001/);assert.match(t,/Equipe 1/);
});
test('registrar Atendimento sem baixa automatica da OS',async()=>{
  const payload={campaignId:CAMP,workOrderId:OT,osId:'OS-DEMO-001',workDay:'2026-12-01',
    outcome:'parcial',note:'Aguardando material',startedAt:'08:00',endedAt:'09:00',
    expectedRevision:3,requestId:ROUTE};
  validarDadosApontamento(payload);
  const client={rpc:async(name,args)=>({data:{entry_id:10,work_order_id:OT,
    os_id:args.p_os_id,outcome:'parcial',changed:true,os_closed:false,work_order_revision:4}})};
  const data=await registrarAtendimentoLocal(client,payload);
  assert.equal(data.os_closed,false);
});
