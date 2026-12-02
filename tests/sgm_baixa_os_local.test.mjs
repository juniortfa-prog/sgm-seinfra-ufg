import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {validarBaixaOS,encerrarOSLocal} from '../src/sgm_baixa_os_local.mjs';
const id1='11111111-1111-4111-8111-111111111111';
const id2='22222222-2222-4222-8222-222222222222';
const id3='33333333-3333-4333-8333-333333333333';
const p=()=>({campaignId:id1,workOrderId:id2,osId:'OS-01',note:' Conferido ',
  expectedOTRevision:4,expectedOSRevision:2,requestId:id3});
const output={changed:true,closed:true,os_id:'OS-01',work_order_id:id2,
  ot_state:'em_execucao',ot_revision:5,os_revision:3,closed_at:'2026-12-01T14:00:00Z'};
test('valida e normaliza identificadores e nota',()=>{
  assert.equal(validarBaixaOS(p()).note,'Conferido');
  assert.equal(validarBaixaOS({...p(),osId:' OS-01 '}).osId,'OS-01');
});
test('nao aceita nota vazia',()=>assert.throws(()=>validarBaixaOS({...p(),note:'  '})));
test('nao aceita revisao zero',()=>assert.throws(()=>validarBaixaOS({...p(),expectedOTRevision:0})));
test('nao aceita UUID invalido',()=>assert.throws(()=>validarBaixaOS({...p(),requestId:'abc'})));
test('nao aceita nota com mais de 2000 caracteres',()=>assert.throws(()=>validarBaixaOS({...p(),note:'x'.repeat(2001)})));
test('envia apenas parametros esperados ao RPC',async()=>{
  let name,params;
  const mock={rpc:async(n,x)=>{name=n;params=x;return {data:output,error:null};}};
  const result=await encerrarOSLocal(mock,p());
  assert.equal(name,'sgm_encerrar_os');
  assert.equal(params.p_campaign_id,id1);
  assert.equal(params.p_note,'Conferido');
  assert.equal(params.p_expected_os_revision,2);
  assert.deepEqual(result,output);
});
test('requisicao duplicada confirmada nao gera false-positive',async()=>{
  const result=await encerrarOSLocal({rpc:async()=>({data:{...output,changed:false},error:null})},p());
  assert.equal(result.changed,false);
});
test('revisao desatualizada gera mensagem segura',async()=>{
  await assert.rejects(encerrarOSLocal({rpc:async()=>({data:null,error:{code:'40001'}})},p()),
    /revisao/i);
});
test('perfil sem escopo gera mensagem segura',async()=>{
  await assert.rejects(encerrarOSLocal({rpc:async()=>({data:null,error:{code:'42501'}})},p()),
    /permissao/i);
});
test('retorno inconsistente e recusado',async()=>{
  await assert.rejects(encerrarOSLocal({rpc:async()=>({data:{...output,closed:false},error:null})},p()),
    /inconsistente/);
});
