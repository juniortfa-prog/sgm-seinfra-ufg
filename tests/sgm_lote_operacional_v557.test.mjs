import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { prepararEstadosOperacionaisV557, injetarEstadoNativoV557, conectarBotaoLoteOriginalV557 } from '../src/sgm_estados_operacionais_v557.mjs';
const ids=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002'];
const model={kanban:[{id:ids[0],revisao:'aprovado',ot:[{work_order_id:ids[1],os_count:2}]}]};
const targets=[{work_order_id:ids[1],route_id:ids[0],os_id:'OS-DEMO-001',day:'2026-12-01',os_state:'concluida'},
               {work_order_id:ids[1],route_id:ids[0],os_id:'OS-DEMO-002',day:'2026-12-01',os_state:'pendente'}];
test('preserva 2 identificadores de OS e seus estados exatos',()=>{
 const result=prepararEstadosOperacionaisV557(targets,model);
 assert.equal(result.length,2);assert.deepEqual(result.map(x=>x.os_state),['concluida','pendente']);
});
test('nao inclui OS sem autorizacao no modelo',()=>{
 assert.throws(()=>prepararEstadosOperacionaisV557([...targets,{...targets[0],os_id:'OS-DEMO-009',route_id:ids[1]}],model),/fora do escopo/);
});
test('recusa vinculo ausente e OS duplicada',()=>{
 assert.throws(()=>prepararEstadosOperacionaisV557(targets.slice(0,1),model),/incompleto/);
 assert.throws(()=>prepararEstadosOperacionaisV557([...targets,targets[0]],model),/duplicada/);
});
test('recusa OT repetida e formato indevido',()=>{
 assert.throws(()=>prepararEstadosOperacionaisV557(targets,{kanban:[...model.kanban,...model.kanban]}),/OT aprovada inconsistente/);
 assert.throws(()=>prepararEstadosOperacionaisV557('x',model),/invalidos/);
});
test('injeta uma vez dentro de HTML original, sem acesso ao banco',()=>{
 const doc='<html><head></head><body><div id="sgm-metricas-nativas-v557"></div></body></html>';
 const out=injetarEstadoNativoV557(doc,'http://127.0.0.1:5173','00000000-0000-4000-8000-000000000001');
 assert.match(out,/SGM_PILOTO_ESTADOS_OPERACIONAIS_V557/);
 assert.match(out,/sgmPainelHistorico/);
 assert.throws(()=>injetarEstadoNativoV557(out,'http://127.0.0.1:5173','00000000-0000-4000-8000-000000000001'),/já injetado/);
});
test('botão nativo preserva confirmação e troca a escrita legada pela ponte de lote',()=>{
 const original=readFileSync(new URL('../referencia/SGM_V55_7_interface_sem_dados.html',import.meta.url),'utf8');
 const html=conectarBotaoLoteOriginalV557(original);
 assert.match(html,/id="v35BulkApply"/);
 const handler=html.slice(html.indexOf("if(t.id!=='v35BulkApply')"),html.indexOf('new MutationObserver(()=>v35BulkCount())'));
 assert.match(handler,/Informe o motivo nas observações/);
 assert.match(handler,/await uiConfirm/);
 assert.match(handler,/sgmEnviarLoteOperacional/);
 assert.doesNotMatch(handler,/execution\[id\]\s*=/);
});

test('clique nativo respeita perfil autenticado e alvos da sessão, independentemente da prévia',async()=>{
 const original=readFileSync(new URL('../referencia/SGM_V55_7_interface_sem_dados.html',import.meta.url),'utf8');
 const html=conectarBotaoLoteOriginalV557(original);
 const inicio=html.lastIndexOf("document.addEventListener('click',async e=>",
   html.indexOf("if(t.id!=='v35BulkApply')"));
 const handler=html.slice(inicio,html.indexOf('new MutationObserver(()=>v35BulkCount())'));
 const origem='http://127.0.0.1:5173',canal=ids[0];
 const ot1=ids[0],ot2=ids[1];
 const selecao=[
  {work_order_id:ot1,os_id:'DEMO-002/2026',team:'Equipe 1',office:'Eletrica',
    os_state:'em_execucao',revision:3,os_revision:1},
  {work_order_id:ot2,os_id:'DEMO-003/2026',team:'Equipe 2',office:'Hidraulica',
    os_state:'pendente',revision:2,os_revision:0},
 ];
 async function clicar(perfil,alvos,alvo,origemDados=origem){
  const mensagens=[],ouvintes={};
  const campos={v35BulkErr:{textContent:''},v35BulkStatus:{value:'Concluída'},
   v35BulkDate:{value:'2026-12-01'},v35BulkHours:{value:''},v35BulkResp:{value:''},
   v35BulkNotes:{value:''},v35BulkApply:{disabled:false}};
  const pai={postMessage:dados=>mensagens.push(dados)};
  const window={parent:pai,addEventListener:(tipo,fn)=>{ouvintes[tipo]=fn;}};
  const document={getElementById:id=>campos[id],
   querySelectorAll:()=>[{dataset:{bulkId:alvo.os_id}}],
   addEventListener:(tipo,fn)=>{ouvintes[tipo]=fn;}};
  const context={window,document,$:id=>campos[id],crypto:{randomUUID:()=>canal},
    sdiRecords:{[alvo.work_order_id]:{...alvo,id:alvo.work_order_id}},execution:{},D:{rows:[]},
    validISO:()=>true,dt:x=>x,uiConfirm:async()=>true,queueMicrotask:()=>{},
    v42Allowed:()=>false,v42InScope:()=>false};
  const iframe=injetarEstadoNativoV557('<html><body><div id="sgm-metricas-nativas-v557"></div></body></html>',
    origem,canal,perfil);
  runInNewContext(iframe.match(/<script id="sgm-operacao-local-v557">([\s\S]*?)<\/script>/)[1],context);
  runInNewContext(handler,context);
  ouvintes.message({source:pai,origin:origemDados,data:{type:'SGM_PILOTO_ESTADOS_OPERACIONAIS_V557',
    canal,estados:alvos,indicadores:{os_concluidas:0,os_pendentes:alvos.length,ots_concluidas:0}}});
  const botao={id:'v35BulkApply',closest:()=>({dataset:{ot:alvo.work_order_id}})};
  await ouvintes.click({target:{closest:()=>botao}});
  return {mensagens,erro:campos.v35BulkErr.textContent};
 }
 for(const alvo of selecao){
  const {mensagens}=await clicar('gestor',selecao,alvo);
  assert.equal(mensagens[0]?.lote.items[0].os_id,alvo.os_id);
 }
 for(const perfil of ['supervisor','encarregado']){
  const dentro=await clicar(perfil,[selecao[0]],selecao[0]);
  assert.equal(dentro.mensagens[0]?.lote.workOrderId,ot1);
  const fora=await clicar(perfil,[selecao[0]],selecao[1]);
  assert.equal(fora.mensagens.length,0);
  assert.match(fora.erro,/escopo autorizado/);
 }
 for(const perfil of ['secretaria_os',null,'Gestor']){
  const {mensagens}=await clicar(perfil,selecao,selecao[0]);
  assert.equal(mensagens.length,0);
 }
 assert.equal((await clicar('gestor',selecao,selecao[0],'http://outra-origem.test')).mensagens.length,0);
});
