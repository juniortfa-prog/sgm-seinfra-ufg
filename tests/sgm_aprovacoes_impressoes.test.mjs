import test from 'node:test';
import assert from 'node:assert/strict';
import {validarAprovacoesLocais,consultarAprovacoesLocais} from '../src/sgm_consulta_aprovacoes_local.mjs';
import {htmlRoteirosDia} from '../src/sgm_piloto_impressao_local.mjs';
import {injetarEstadoNativoV557} from '../src/sgm_estados_operacionais_v557.mjs';
const routeId='00000000-0000-4000-8000-000000000001';
const otId='00000000-0000-4000-8000-000000000002';
const model={kanban:[{id:routeId,dia:'2026-12-01',revisao:'aprovado',equipe:'Equipe 1',oficina:'Eletrica',ot:[{work_order_id:otId,title:'Luz corredor',location_label:'Local fictício',os_count:2}]}]};
const ap=[{route_id:routeId,approved_by:'sgm-piloto@example.test',approved_at:'2026-12-01T12:00:00+00:00'}];
const targets=[{work_order_id:otId,os_id:'OS-DEMO-001',os_state:'concluida'},
               {work_order_id:otId,os_id:'OS-DEMO-002',os_state:'pendente'}];
test('contrato de aprovacao exige apenas rotas do escopo',()=>{
  assert.deepEqual(validarAprovacoesLocais(ap,model),ap);
  assert.throws(()=>validarAprovacoesLocais([],model),/incompletos/);
  assert.throws(()=>validarAprovacoesLocais([...ap,...ap],model),/repetida/);
  assert.throws(()=>validarAprovacoesLocais([{...ap[0],route_id:otId}],model),/fora do escopo/);
});
test('consulta usa RPC especifica com parametros de data',async()=>{
  let req;
  const client={rpc:async(name,args)=>{req={name,args};return {data:ap,error:null}}};
  const result=await consultarAprovacoesLocais(client,'00000000-0000-4000-8000-000000000099','2026-12-01','2026-12-02',model);
  assert.deepEqual(result,ap);
  assert.equal(req.name,'sgm_consultar_aprovacoes');
  assert.equal(req.args.p_from,'2026-12-01');
});
test('impressao exibe responsavel e hora verificaveis',()=>{
  const html=htmlRoteirosDia(model,'2026-12-01','Gestor',targets,ap);
  assert.match(html,/Aprovado por:<\/b> sgm-piloto@example\.test/);
  assert.match(html,/OS-DEMO-001 \(concluída\)/);
  assert.match(html,/OS-DEMO-002 \(aberta\)/);
  assert.match(html,/1 OS já concluída/); // note string has '(s)'? revise below
});
test('servico integralmente concluido NAO pode ter checkbox para redistribuicao',()=>{
  const done=targets.map(x=>({...x,os_state:'concluida'}));
  const html=htmlRoteirosDia(model,'2026-12-01','Gestor',done,ap);
  assert.match(html,/NÃO REDISTRIBUIR/);
  assert.doesNotMatch(html,/□ Executado/);
});
test('bridge informa aprovacao somente com token de canal existente',()=>{
  const h='<html><head></head><body><div id="sgm-metricas-nativas-v557"></div></body></html>';
  const result=injetarEstadoNativoV557(h,'http://127.0.0.1:5173',routeId);
  assert.match(result,/SGM_PILOTO_APROVACOES_V557/);
});

test('iframe de homologacao preenche aprovador/hora nos roteiros autorizados',async()=>{
  const vm=await import('node:vm');
  const html=injetarEstadoNativoV557('<html><head></head><body><div id="sgm-metricas-nativas-v557"></div></body></html>',
    'http://127.0.0.1:5173',routeId);
  const code=html.match(/<script id="sgm-operacao-local-v557">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(code);
  let handler, renderCount=0;
  const parent={};
  const state={routes:[{id:routeId,review:'Aprovado',reviewedBy:'',reviewedAt:''}]};
  const context=vm.createContext({
    window:{parent,addEventListener:(_event,cb)=>{handler=cb}},
    document:{getElementById:()=>null},
    v42State:state,
    render:()=>{renderCount++},
    queueMicrotask,
    Date,
    Map,Set,Array,JSON,Number,String
  });
  vm.runInContext(code,context);
  assert.equal(typeof handler,'function');
  handler({source:parent,origin:'http://127.0.0.1:5173',data:{
    type:'SGM_PILOTO_APROVACOES_V557',canal:routeId,aprovacoes:ap
  }});
  assert.equal(state.routes[0].reviewedBy,'sgm-piloto@example.test');
  assert.equal(state.routes[0].reviewedAt,ap[0].approved_at);
  assert.equal(renderCount,1);
  handler({source:parent,origin:'http://wrong.local',data:{
    type:'SGM_PILOTO_APROVACOES_V557',canal:routeId,aprovacoes:[{...ap[0],approved_by:'sgm-supervisor@example.test'}]
  }});
  assert.equal(state.routes[0].reviewedBy,'sgm-piloto@example.test');
});
