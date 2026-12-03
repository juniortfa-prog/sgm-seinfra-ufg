import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transicionarOTLocal} from '../src/sgm_fluxo_institucional_local.mjs';
import {validarContaPiloto} from '../src/sgm_piloto_escopo_local.mjs';

const campanha='11111111-1111-4111-8111-111111111111';
const workOrderId='22222222-2222-4222-8222-222222222222';
const requestId='33333333-3333-4333-8333-333333333333';
const conferencia={workOrderId,requestId,action:'conferir_ot',label:' Supervisora fictícia ',
  reference:'',revision:8};

test('conferência da OT usa uma RPC, a revisão exibida e a chave de reenvio',async()=>{
  const chamadas=[];
  const client={rpc:async(name,params)=>{
    chamadas.push([name,params]);
    return {data:{changed:chamadas.length===1,work_order_id:workOrderId,action:'conferir_ot',revision:9}};
  }};
  assert.equal((await transicionarOTLocal(client,campanha,conferencia)).changed,true);
  assert.equal((await transicionarOTLocal(client,campanha,conferencia)).changed,false);
  assert.deepEqual(chamadas[0],chamadas[1]);
  assert.deepEqual(chamadas[0],['sgm_transicionar_ot',{
    p_campaign_id:campanha,p_work_order_id:workOrderId,p_action:'conferir_ot',
    p_label:'Supervisora fictícia',p_reference:null,p_expected_revision:8,p_request_id:requestId,
  }]);
});

test('finalização exige referência UFG e devolve conflito sem declarar sucesso',async()=>{
  const fim={...conferencia,action:'finalizar_ot',label:'Secretária fictícia',revision:9};
  await assert.rejects(transicionarOTLocal({rpc:()=>assert.fail('Sem referência UFG')},campanha,fim),
    /referência/);
  const client={rpc:async(_name,params)=>{
    assert.equal(params.p_reference,'BAIXA-FICTICIA-001');
    return {error:{code:'40001'}};
  }};
  await assert.rejects(transicionarOTLocal(client,campanha,{...fim,reference:' BAIXA-FICTICIA-001 '}),
    {code:'40001'});
});

test('fila e controles nativos recebem o estado persistido pelo mesmo modelo de programação',()=>{
  const ler=path=>readFileSync(new URL(path,import.meta.url),'utf8');
  const html=ler('../referencia/SGM_V55_7_interface_sem_dados.html');
  const ponte=ler('../src/sgm_piloto_ponte_v557.mjs');
  const piloto=ler('../src/sgm_piloto_original_v557.mjs');
  assert.match(html,/OT conferidas aguardando finalização/);
  assert.match(ponte,/validatedAt:ot.checked_at/);
  assert.match(ponte,/finalizedAt:ot.finalized_at/);
  assert.match(ponte,/finalRef:ot.final_reference/);
  assert.match(ponte,/\[data-ot-validate\].*\[data-v557-final\]/);
  assert.match(piloto,/SGM_PILOTO_TRANSICAO_OT_V557.*receberTransicaoOT/);
  assert.equal(validarContaPiloto('sgm-secretaria@example.test','secretaria_os'),'sgm-secretaria@example.test');
  assert.throws(()=>validarContaPiloto('sgm-secretaria@example.test','gestor'));
});
