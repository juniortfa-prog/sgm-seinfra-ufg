import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import { fotografiaRoteiro, aprovarRoteiroLocal } from '../src/sgm_aprovacao_roteiro_local.mjs';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const campaign=id(91),routeId=id(41),another=id(42),workOrder=id(51);
const item={work_order_id:workOrder,sequence:1,revision:2,
  title:'Inspeção de quadro',location_label:'Centro de Aulas — prédio fictício',
  team:'Equipe 1',office:'Eletrica',state:'programada',os_count:2};
const route={id:routeId,planned_for:'2026-12-01',team:'Equipe 1',office:'Eletrica',
  review:'rascunho',revision:1,items:[item]};
const model={kanban:[{id:routeId,dia:route.planned_for,equipe:route.team,
  oficina:route.office,revisao:'rascunho',ot:[item]}]};
const response=mod=>({campaign_id:campaign,from:'2026-11-30',to:'2026-12-06',
  route_count:1,item_count:1,routes:[mod]});
const periodo={from:'2026-11-30',to:'2026-12-06'};
const mockClient=(original=route,aprovado={...route,review:'aprovado',revision:2},
                     approval={route_id:routeId,review:'aprovado',revision:2,changed:true})=>{
  const chamadas=[];
  const rpc=async(nome,args)=>{
    chamadas.push({nome,args});
    if(nome==='sgm_consultar_programacao'){
      return {data:response(chamadas.filter(x=>x.nome==='sgm_consultar_programacao').length===1 ? original:aprovado),error:null};
    }
    if(nome==='sgm_aprovar_roteiro')return {data:approval,error:null};
    throw Error('RPC desconhecida');
  };
  return {client:{rpc},chamadas};
};
test('3D10: fotografia ordenada, IDs e revisões validos',()=>{
 const photo=fotografiaRoteiro(model.kanban[0]);
 assert.deepEqual(photo,[{work_order_id:workOrder,revision:2,sequence:1}]);
 assert.throws(()=>fotografiaRoteiro({...model.kanban[0],revisao:'aprovado'}),/pendente/);
 assert.throws(()=>fotografiaRoteiro({...model.kanban[0],ot:[]}),/pendente/);
 assert.throws(()=>fotografiaRoteiro({...model.kanban[0],ot:[item,item]}),/duplicad/);
});
test('3D10: autoriza somente a RPC correta, reconsulta e verifica aprovacao',async()=>{
 const {client,chamadas}=mockClient();
 const r=await aprovarRoteiroLocal(client,campaign,model,routeId,periodo);
 assert.equal(r.resultado.changed,true);
 assert.equal(r.modelo.kanban[0].revisao,'aprovado');
 assert.deepEqual(chamadas.map(x=>x.nome),[
  'sgm_consultar_programacao','sgm_aprovar_roteiro','sgm_consultar_programacao']);
 assert.deepEqual(chamadas[1].args,{
  p_campaign_id:campaign,p_route_id:routeId,p_expected_revision:1,
  p_expected_items:[{work_order_id:workOrder,revision:2,sequence:1}],
 });
});
test('3D10: nao aprova UI desatualizada',async()=>{
 const stale={...route,items:[{...item,revision:3}]};
 const {client,chamadas}=mockClient(stale);
 await assert.rejects(aprovarRoteiroLocal(client,campaign,model,routeId,periodo),/composição/);
 assert.equal(chamadas.filter(x=>x.nome==='sgm_aprovar_roteiro').length,0);
});
test('3D10: erros de concorrencia nao sao convertidos em sucesso',async()=>{
 const {client}=mockClient();
 let n=0;
 const rpc=client.rpc;
 client.rpc=async(nome,args)=>{
   if(nome==='sgm_aprovar_roteiro')return {data:null,error:{code:'40001',message:'snapshot'}};
   n++;return rpc(nome,args);
 };
 await assert.rejects(aprovarRoteiroLocal(client,campaign,model,routeId,periodo),
   e=>e.code==='SGM_CONFLITO_REVISAO'&&/outro usuário/.test(e.message));
 assert.equal(n,1);
});
test('3D10: retorno inesperado e divergencia apos gravacao recusados',async()=>{
 const first=mockClient(route,route,{route_id:routeId,review:'aprovado',revision:2,changed:true});
 await assert.rejects(aprovarRoteiroLocal(first.client,campaign,model,routeId,periodo),/não conferiu/);
 const second=mockClient(route,{...route,review:'aprovado',revision:2},
   {route_id:another,review:'aprovado',revision:2,changed:true});
 await assert.rejects(aprovarRoteiroLocal(second.client,campaign,model,routeId,periodo),/inesperado/);
});
test('3D10: interface usa apenas a conta autenticada, sem ampliar privilegios',()=>{
 const main=readFileSync(new URL('../src/sgm_piloto_original_v557.mjs',import.meta.url),'utf8');
 const html=readFileSync(new URL('../homologacao-v557/index.html',import.meta.url),'utf8');
 assert.match(main,/\['gestor','supervisor'\]\.includes\(perfilAtivo\)/);
 assert.match(main,/await aprovarRoteiroLocal\(client,campanhaId,model,id/);
 assert.match(main,/SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557/);
 assert.match(html,/Aprovar roteiro \(teste\)/);
 assert.match(html,/Imprimir roteiro fictício/);
 assert.doesNotMatch(main+html,/service_role|sb_secret_|whjvmlcdomtmmgdzdheu/);
});
