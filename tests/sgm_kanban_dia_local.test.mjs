import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { conferirMovimentoDia, gravarMovimentoDia, conferirReabertura, gravarReabertura }
  from '../src/sgm_kanban_dia_local.mjs';
import { montarVisoesProgramacao } from '../src/sgm_visoes_programacao.mjs';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const campaign=id(90), ot=id(4), rA=id(1), rB=id(2), rNovo=id(3);
const from='2026-11-30', to='2026-12-11', periodo={from,to};
const item=(rev=2)=>({work_order_id:ot,sequence:1,title:'OT ficticia',location_label:'Predio ficticio',
  team:'Equipe 1',office:'Eletrica',revision:rev,os_count:1,state:'programada'});
const rota=(rid,dia,review,revision,items)=>({id:rid,planned_for:dia,team:'Equipe 1',office:'Eletrica',
  review,revision,items});
const payload=routes=>({campaign_id:campaign,from,to,route_count:routes.length,
  item_count:routes.reduce((n,r)=>n+r.items.length,0),routes});
const inicial=payload([rota(rA,'2026-12-01','rascunho',1,[item()]),rota(rB,'2026-12-02','aprovado',2,[])]);
const model=montarVisoesProgramacao(inicial);
const cliente=(resposta,depois)=>{const chamadas=[];return {chamadas,rpc:async(nome,args)=>{
  chamadas.push([nome,args]);
  if(nome==='sgm_consultar_programacao')return {data:depois,error:null};
  return resposta;}};};

test('3D.20: visão do Kanban leva a revisão do roteiro',()=>{
  assert.equal(model.kanban[1].revisaoRoteiro,2);
});

test('3D.20: conferência local do movimento por dia',()=>{
  const mov={workOrderId:ot,date:'2026-12-03',expectedRevision:2};
  assert.equal(conferirMovimentoDia(model,mov,periodo).destino,null);
  assert.throws(()=>conferirMovimentoDia(model,{...mov,date:'2026-12-05'},periodo),/Sabado e domingo/);
  assert.throws(()=>conferirMovimentoDia(model,{...mov,date:'2026-12-14'},periodo),/fora do periodo/);
  assert.throws(()=>conferirMovimentoDia(model,{...mov,expectedRevision:1},periodo),/alterada/);
  assert.throws(()=>conferirMovimentoDia(model,{...mov,date:'2026-12-02'},periodo),/aprovado.*Reabra/);
  const aprovado=montarVisoesProgramacao(payload([rota(rA,'2026-12-01','aprovado',3,[item()])]));
  assert.throws(()=>conferirMovimentoDia(aprovado,mov,periodo),/origem esta aprovado/);
  assert.throws(()=>conferirMovimentoDia(model,{...mov,workOrderId:'x'},periodo),/invalida/);
});

test('3D.20: dia sem roteiro — banco cria o roteiro e a consulta confirma',async()=>{
  const depois=payload([rota(rA,'2026-12-01','rascunho',1,[]),rota(rB,'2026-12-02','aprovado',2,[]),
    rota(rNovo,'2026-12-03','rascunho',1,[item(3)])]);
  const c=cliente({data:{work_order_id:ot,route_id:rNovo,planned_for:'2026-12-03',revision:3,
    changed:true,route_created:true},error:null},depois);
  const r=await gravarMovimentoDia(c,campaign,model,{workOrderId:ot,date:'2026-12-03',expectedRevision:2},periodo);
  assert.equal(r.resultado.route_created,true);
  assert.deepEqual(c.chamadas[0],['sgm_mover_ot_para_dia',{p_campaign_id:campaign,p_work_order_id:ot,
    p_planned_for:'2026-12-03',p_expected_revision:2}]);
  assert.equal(r.modelo.kanban.find(x=>x.id===rNovo).ot[0].work_order_id,ot);
});

test('3D.20: conflito de revisão e mensagens de negócio do banco',async()=>{
  const mov={workOrderId:ot,date:'2026-12-03',expectedRevision:2};
  await assert.rejects(gravarMovimentoDia(cliente({data:null,error:{code:'40001',message:'x'}},inicial),
    campaign,model,mov,periodo),e=>e.code==='SGM_CONFLITO_REVISAO');
  await assert.rejects(gravarMovimentoDia(cliente({data:null,error:{code:'42501',
    message:'SGM: dia sem roteiro; somente supervisor ou gestor cria roteiro'}},inicial),
    campaign,model,mov,periodo),/^Error: Dia sem roteiro; somente supervisor ou gestor cria roteiro\.$/);
  await assert.rejects(gravarMovimentoDia(cliente({data:null,error:{code:'XX000',message:'detalhe interno'}},inicial),
    campaign,model,mov,periodo),/recusada pelo PostgreSQL/);
  // Resposta incoerente não é aceita.
  await assert.rejects(gravarMovimentoDia(cliente({data:{work_order_id:ot,route_id:rNovo,
    planned_for:'2026-12-04',revision:3,changed:true},error:null},inicial),campaign,model,mov,periodo),/inesperada/);
});

test('3D.20: reabertura exige roteiro aprovado, revisão atual e justificativa',async()=>{
  const ped={routeId:rB,expectedRevision:2,reason:'Equipe remanejada para emergência'};
  assert.equal(conferirReabertura(model,ped).rota.id,rB);
  assert.throws(()=>conferirReabertura(model,{...ped,reason:'curta'}),/justificativa/);
  assert.throws(()=>conferirReabertura(model,{...ped,routeId:rA,expectedRevision:1}),/Somente roteiro aprovado/);
  assert.throws(()=>conferirReabertura(model,{...ped,expectedRevision:1}),/alterado/);
  const depois=payload([rota(rA,'2026-12-01','rascunho',1,[item()]),rota(rB,'2026-12-02','revisar',3,[])]);
  const c=cliente({data:{route_id:rB,review:'revisar',revision:3,changed:true},error:null},depois);
  const r=await gravarReabertura(c,campaign,model,ped,periodo);
  assert.equal(r.modelo.kanban.find(x=>x.id===rB).revisao,'revisar');
  assert.deepEqual(c.chamadas[0],['sgm_reabrir_roteiro',{p_campaign_id:campaign,p_route_id:rB,
    p_expected_revision:2,p_reason:'Equipe remanejada para emergência'}]);
});

test('3D.20: ponte aceita dia vazio só para gestor/supervisor e oferece reabertura',()=>{
  const ponte=readFileSync(new URL('../src/sgm_piloto_ponte_v557.mjs',import.meta.url),'utf8');
  assert.match(ponte,/SGM_PILOTO_MOVER_OT_DIA_V557/);
  assert.match(ponte,/SGM_PILOTO_REABRIR_ROTEIRO_V557/);
  assert.match(ponte,/\['Gestor','Supervisor'\]\.includes\(v42Role\(\)\)/);
  assert.match(ponte,/settings\.start&&dia<settings\.start/);
  assert.match(ponte,/Reabrir roteiro para ajuste/);
  const pai=readFileSync(new URL('../src/sgm_piloto_original_v557.mjs',import.meta.url),'utf8');
  assert.match(pai,/SGM_PILOTO_MOVER_OT_DIA_V557'\)void receberOperacaoKanban\(event,'mover'\)/);
  assert.match(pai,/SGM_PILOTO_REABRIR_ROTEIRO_V557'\)void receberOperacaoKanban\(event,'reabrir'\)/);
  // A operação nova valida a origem da mensagem como as demais.
  assert.match(pai,/async function receberOperacaoKanban[\s\S]{0,200}event\.source!==frame\.contentWindow/);
  const sql=readFileSync(new URL('../supabase/migrations/20261203180000_sgm_v557_kanban_dia_reabrir_local.sql',import.meta.url),'utf8');
  assert.doesNotMatch(sql,/GRANT EXECUTE[^;]*TO anon/);
  assert.match(sql,/REVOKE ALL ON FUNCTION public\.sgm_reabrir_roteiro[\s\S]*FROM PUBLIC, anon, authenticated/);
});
