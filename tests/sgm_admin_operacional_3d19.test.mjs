import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  consultarAdminLocal, alterarPerfilLocal, alterarEscopoLocal, injetarAdministracaoProtegidaV557
} from '../src/sgm_admin_operacional_local.mjs';
const id='11111111-2222-4333-8444-555555555555';
const users=[
 {user_id:id,email:'sgm-piloto@example.test',role:'gestor',active:true,scopes:[]},
 {user_id:'22222222-2222-4333-8444-555555555555',email:'sgm-supervisor@example.test',role:'supervisor',active:true,scopes:[{team:'Equipe 1',office:'Eletrica',active:true,valid_from:'2026-11-30',valid_to:'2026-12-31'}]},
 {user_id:'33333333-2222-4333-8444-555555555555',email:'sgm-encarregado@example.test',role:'encarregado',active:true,scopes:[]},
];
const base={mode:'homologacao_local',users,events:[]};
test('3D19: usa somente RPC autenticada para consultar contas ficticias reais',async()=>{
 const chamadas=[];const client={rpc:async(...args)=>{chamadas.push(args);return {data:base,error:null};}};
 const out=await consultarAdminLocal(client,id);
 assert.equal(out.users.length,3);
 assert.deepEqual(chamadas,[['sgm_admin_listar_contas',{p_campaign_id:id}]]);
});
test('3D19: rejeita usuario desconhecido na resposta administrativa',async()=>{
 const u=structuredClone(base);u.users[1].email='naoautorizado@example.com';
 await assert.rejects(consultarAdminLocal({rpc:async()=>({data:u,error:null})},id),/desconhecida/);
});
test('3D19: gestora nao pode ser desativada pela interface',async()=>{
 await assert.rejects(alterarPerfilLocal({rpc:()=>{throw Error('deveria bloquear antes')}},id,users[0],false),/não autorizada/);
});
test('3D19: ativacao e escopo enviam somente parametros permitidos e conferem retorno',async()=>{
 let chamadas=[];
 const client={rpc:async(name,params)=>{
  chamadas.push([name,params]);
  return {data:{updated:true,user_id:users[1].user_id,active:false,
    ...(name==='sgm_admin_alterar_escopo_ativo'?{team:'Equipe 1',office:'Eletrica'}:{})},error:null};
 }};
 await alterarPerfilLocal(client,id,users[1],false);
 await alterarEscopoLocal(client,id,users[1],users[1].scopes[0],false);
 assert.equal(chamadas.length,2);
 assert.deepEqual(Object.keys(chamadas[0][1]).sort(),
   ['p_campaign_id','p_expected_active','p_new_active','p_target_user_id'].sort());
 assert.deepEqual(Object.keys(chamadas[1][1]).sort(),
   ['p_campaign_id','p_expected_active','p_new_active','p_office','p_target_user_id','p_team'].sort());
});
test('3D19: nao declara sucesso quando RPC falha',async()=>{
 await assert.rejects(alterarPerfilLocal({rpc:async()=>({data:null,error:{message:'perfil inativo'}})},id,users[1],false),/não concluída/);
});
test('3D19: substituicao do painel demo preserva HTML original e bloqueia formulario local',()=>{
 const html='<html><body><div id="content"></div></body></html>';
 const out=injetarAdministracaoProtegidaV557(html,'http://127.0.0.1:5173',id,'gestor');
 assert.match(out,/Administração operacional do SGM/);
 assert.match(out,/SGM_PILOTO_ABRIR_ADMIN_V557/);
 assert.match(out,/replaceChildren\(div\)/);
 assert.match(out,/<div id="content"><\/div>/);
 const script=out.match(/<script id="sgm-admin-operacional-protegido">([\s\S]*?)<\/script>/)?.[1];
 assert.ok(script);
 assert.doesNotThrow(()=>new vm.Script(script));
 assert.throws(()=>injetarAdministracaoProtegidaV557(out,'http://127.0.0.1:5173',id,'gestor'));
});
