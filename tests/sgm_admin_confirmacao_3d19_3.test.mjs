import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepararPainelAdminLocal} from '../src/sgm_admin_operacional_local.mjs';

class FakeElement {
  constructor(tag){this.tag=tag;this.children=[];this.style={};this.textContent='';this.hidden=false;this.events={};}
  setAttribute(k,v){this[k]=v;}
  append(...c){this.children.push(...c);}
  replaceChildren(...c){this.children=[...c];}
  addEventListener(type,fn){this.events[type]=fn;}
  focus(){this.focused=true;}
  querySelectorAll(selector){
    const results=[];
    function visit(n){if(!n || typeof n!=='object')return;
      if(selector==='button' && n.tag==='button')results.push(n);
      for(const child of n.children||[])visit(child);
    }
    visit(this);return results;
  }
  async click(){if(this.events.click)return await this.events.click();}
}
const campaignId='11111111-2222-4333-8444-555555555555';
const supId='22222222-2222-4333-8444-555555555555';
const fakeUsers=[
 {user_id:campaignId,email:'sgm-piloto@example.test',role:'gestor',active:true,scopes:[]},
 {user_id:supId,email:'sgm-supervisor@example.test',role:'supervisor',active:true,scopes:[{team:'Equipe 1',office:'Eletrica',active:true,valid_from:'2026-11-30',valid_to:'2026-12-31'}]},
 {user_id:'33333333-2222-4333-8444-555555555555',email:'sgm-encarregado@example.test',role:'encarregado',active:true,scopes:[]},
];
function buscarBotao(root,name){return root.querySelectorAll('button').find(x=>x.textContent===name);}
test('3D19.3: suspender exige confirmação na própria janela, cancelar não grava; confirmar usa RPC e reconsulta',async()=>{
  const previousDocument=globalThis.document;
  globalThis.document={createElement:(t)=>new FakeElement(t),body:new FakeElement('body'),head:new FakeElement('head')};
  try{
    let alteracoes=0,consultas=0;
    const users=structuredClone(fakeUsers);
    const client={rpc:async(name,p)=>{
      if(name==='sgm_admin_listar_contas'){
        consultas++;
        return {data:{mode:'homologacao_local',users,events:[]},error:null};
      }
      assert.equal(name,'sgm_admin_alterar_escopo_ativo');
      assert.equal(p.p_target_user_id,supId);
      assert.equal(p.p_expected_active,true);
      assert.equal(p.p_new_active,false);
      assert.equal(p.p_team,'Equipe 1');
      alteracoes++;
      users[1].scopes[0].active=false;
      return {data:{updated:true,user_id:supId,team:'Equipe 1',office:'Eletrica',active:false},error:null};
    }};
    const adm=prepararPainelAdminLocal(()=>({client,campaignId,role:'gestor'}));
    await adm.abrir();
    let raiz=globalThis.document.body;
    assert.ok(buscarBotao(raiz,'Suspender escopo'));
    await buscarBotao(raiz,'Suspender escopo').click();
    assert.equal(alteracoes,0);
    assert.ok(buscarBotao(raiz,'Confirmar alteração'));
    await buscarBotao(raiz,'Cancelar').click();
    assert.equal(alteracoes,0);
    await buscarBotao(raiz,'Suspender escopo').click();
    await buscarBotao(raiz,'Confirmar alteração').click();
    assert.equal(alteracoes,1);
    assert.equal(consultas,2);
    assert.ok(buscarBotao(raiz,'Reativar escopo'));
  } finally {globalThis.document=previousDocument;}
});
test('3D19.3: não usa confirmação nativa e preserva a consulta e as RPCs anteriores',()=>{
 const s=readFileSync(new URL('../src/sgm_admin_operacional_local.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(s,/window\.confirm\s*\(/);
 assert.match(s,/solicitarConfirmacao/);
 assert.match(s,/sgm_admin_alterar_escopo_ativo/);
 assert.match(s,/sgm_admin_alterar_perfil_ativo/);
 assert.match(s,/sgm_admin_listar_contas/);
});
