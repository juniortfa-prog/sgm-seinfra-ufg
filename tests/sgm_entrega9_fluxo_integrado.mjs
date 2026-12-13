// Entrega 9: regressão não destrutiva dos contratos de operação.
// Executar: node --test tests/sgm_entrega9_fluxo_integrado.mjs
// Todos os testes usam clientes RPC simulados: nenhuma conexão com PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  conferirPropostas, vincularOsOtExistente, moverOtParaDia,
  reabrirFinalizada, consultarRankingAuditado, consultarBancoOS,
} from '../src/sgm_operacao_ot.mjs';
import { validarBancoOS } from '../src/sgm_programacao_adapter.mjs';

const CAMP = '11111111-1111-4111-8111-111111111111';
const OT = '22222222-2222-4222-8222-222222222222';
const REQ = '33333333-3333-4333-8333-333333333333';
const client = (fn) => ({ rpc: fn });

test('lote impede vincular a mesma OS em duas OT', () => {
  assert.throws(() => conferirPropostas([
    { team:'Equipe 1',office:'Elétrica',location_label:'Bloco A',title:'OT 1',os_ids:['OS-01'] },
    { team:'Equipe 1',office:'Elétrica',location_label:'Bloco A',title:'OT 2',os_ids:['OS-01'] },
  ]), /mesma OS/);
});

test('lote rejeita programação no fim de semana', () => {
  assert.throws(() => conferirPropostas([
    { team:'Equipe 1',office:'Elétrica',location_label:'Bloco A',title:'OT',os_ids:['OS-02'],planned_for:'2026-12-19' },
  ]), /Proposta de OT inválida/);
});

test('vinculação encaminha OS únicas e revisão esperada à RPC', async () => {
  let chamadas=0;
  const c=client(async (nome,args) => {
    chamadas++;
    assert.equal(nome,'sgm_vincular_os_ot_existente');
    assert.deepEqual(args,{p_campaign_id:CAMP,p_work_order_id:OT,p_os_ids:['OS-03','OS-04'],p_expected_revision:4});
    return {data:{ok:true},error:null};
  });
  assert.deepEqual(await vincularOsOtExistente(c,CAMP,{workOrderId:OT,osIds:['OS-03','OS-04'],expectedRevision:4}),{ok:true});
  assert.equal(chamadas,1);
});

test('vinculação duplicada é recusada antes de acessar o banco', async () => {
  let chamadas=0;
  const c=client(async()=>{chamadas++;return {data:{},error:null};});
  await assert.rejects(vincularOsOtExistente(c,CAMP,{workOrderId:OT,osIds:['OS-03','OS-03'],expectedRevision:4}),/Seleção de OS/);
  assert.equal(chamadas,0);
});

test('reprogramação recusa sábado antes de gravar', async () => {
  let chamadas=0;
  const c=client(async()=>{chamadas++;return {data:{},error:null};});
  await assert.rejects(moverOtParaDia(c,CAMP,{workOrderId:OT,date:'2026-12-19',expectedRevision:4}),/Sábado e domingo/);
  assert.equal(chamadas,0);
});

test('reprogramação usa revisão e exige confirmação de retorno', async () => {
  const c=client(async(nome,args)=>{
    assert.equal(nome,'sgm_mover_ot_para_dia');
    assert.equal(args.p_expected_revision,4);
    assert.equal(args.p_planned_for,'2026-12-16');
    return {data:{work_order_id:OT,planned_for:'2026-12-16',route_id:REQ},error:null};
  });
  const r=await moverOtParaDia(c,CAMP,{workOrderId:OT,date:'2026-12-16',expectedRevision:4});
  assert.equal(r.planned_for,'2026-12-16');
});

test('reabertura exige justificativa e idempotência via request ID', async () => {
  let chamadas=0;
  const c=client(async(nome,args)=>{
    chamadas++;
    assert.equal(nome,'sgm_reabrir_finalizada');
    assert.equal(args.p_request_id,REQ);
    assert.equal(args.p_expected_revision,7);
    assert.equal(args.p_entity,'OT');
    return {data:{ok:true},error:null};
  });
  await assert.rejects(reabrirFinalizada(c,CAMP,{entity:'OT',id:OT,motivo:'não',revision:7,requestId:REQ}),/Dados da reabertura/);
  assert.equal(chamadas,0);
  await reabrirFinalizada(c,CAMP,{entity:'OT',id:OT,motivo:'Reabertura para revisão controlada',revision:7,requestId:REQ});
  assert.equal(chamadas,1);
});

test('falha na RPC de reabertura não é informada como sucesso', async () => {
  const c=client(async()=>({data:null,error:{message:'SGM: revisão desatualizada',code:'40001'}}));
  await assert.rejects(reabrirFinalizada(c,CAMP,{entity:'OT',id:OT,motivo:'Correção de execução',revision:7,requestId:REQ}),err=>{
    assert.equal(err.code,'SGM_CONFLITO_REVISAO');
    return true;
  });
});

test('Banco OS rejeita OS duplicadas', () => {
  const item={os_id:'OS-01',progress_state:'pendente',work_order_id:null};
  assert.throws(()=>validarBancoOS({campaign_id:CAMP,count:2,items:[item,item]},CAMP),/OS duplicada/);
});

test('Banco OS aceita data programada e atraso persistido fora da janela', () => {
  const item={os_id:'OS-01',progress_state:'nao_executada',work_order_id:OT,work_order_state:'programada',planned_for:'2026-11-10',days_late:33};
  assert.deepEqual(validarBancoOS({campaign_id:CAMP,count:1,items:[item]},CAMP),[item]);
});

test('Banco OS recusa dias de atraso negativos', () => {
  assert.throws(()=>validarBancoOS({campaign_id:CAMP,count:1,items:[{os_id:'OS-01',progress_state:'nao_executada',days_late:-1}]},CAMP),/situação inconsistente/);
});

test('consulta do Banco OS não faz escrita', async () => {
  let chamadas=0;
  const c=client(async(nome,args)=>{
    chamadas++;
    assert.equal(nome,'sgm_consultar_banco_os');
    assert.equal(args.p_campaign_id,CAMP);
    return {data:{campaign_id:CAMP,count:0,items:[]},error:null};
  });
  assert.deepEqual(await consultarBancoOS(c,CAMP),[]);
  assert.equal(chamadas,1);
});

test('ranking indisponível retorna erro explícito, não total falso', async () => {
  const c=client(async()=>({data:null,error:{message:'indisponível'}}));
  const r=await consultarRankingAuditado(c,CAMP);
  assert.deepEqual(r.registros,[]);
  assert.match(r.erro,/indisponível/);
});
