import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {validarBaixaOS,encerrarOSLocal,registrarLoteOSLocal} from '../src/sgm_baixa_os_local.mjs';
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
test('baixa individual sem justificativa envia nota nula',async()=>{
  for(const note of [undefined,null,'  ']){
    await encerrarOSLocal({rpc:async(_name,params)=>{
      assert.equal(params.p_note,null);
      return {data:output,error:null};
    }},{...p(),note});
  }
});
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

const lote=()=>({campaignId:id1,workOrderId:id2,requestId:id3,status:'Concluída',
  day:'2026-12-01',note:'',responsible:'',hours:null,revision:4,
  items:[{os_id:'OS-01',os_revision:2},{os_id:'OS-02',os_revision:0}]});
test('envia toda a seleção à RPC transacional com a mesma chave e as revisões exibidas',async()=>{
  const payload=lote(), chamadas=[];
  const client={rpc:async(name,params)=>{
    chamadas.push([name,params]);
    return {data:{changed:chamadas.length===1,work_order_id:id2,outcome:'concluida',
      count:2,ot_revision:8},error:null};
  }};
  assert.equal((await registrarLoteOSLocal(client,payload)).changed,true);
  assert.equal((await registrarLoteOSLocal(client,payload)).changed,false);
  assert.deepEqual(chamadas[0],chamadas[1]);
  assert.equal(chamadas[0][0],'sgm_registrar_lote_os');
  assert.deepEqual(chamadas[0][1].p_items,payload.items);
  assert.equal(chamadas[0][1].p_note,null);
});
test('lote rejeita impedimento sem motivo e IDs duplicados antes da RPC',async()=>{
  const client={rpc:()=>assert.fail('A RPC não deveria ser executada')};
  await assert.rejects(registrarLoteOSLocal(client,{...lote(),status:'Impedida'}),/motivo/);
  await assert.rejects(registrarLoteOSLocal(client,{...lote(),items:[lote().items[0],lote().items[0]]}),/seleção/);
});
