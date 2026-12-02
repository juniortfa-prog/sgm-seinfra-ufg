import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { criarAtalhoAdminLocal } from '../src/sgm_admin_atalho_local.mjs';

function construir() {
  let botao, posicao, abertura=0, contexto={role:'gestor',client:{},campaignId:'demo',model:{}};
  const avisos=[];
  const anterior=globalThis.document;
  globalThis.document={createElement:()=>({hidden:false,disabled:false,handlers:{},style:{},addEventListener(e,fn){this.handlers[e]=fn;}})};
  const sair={insertAdjacentElement(p,b){posicao=p;botao=b;}};
  const atalho=criarAtalhoAdminLocal({botaoSair:sair,obterContexto:()=>contexto,abrir:async()=>{abertura++;},avisar:(...args)=>avisos.push(args)});
  return {atalho,botao:()=>botao,posicao:()=>posicao,aberturas:()=>abertura,contexto:c=>{contexto=c},avisos,finalizar:()=>{globalThis.document=anterior}};
}
test('3D19.2: cria botao no documento pai e abre somente para gestor autenticado',async()=>{
  const t=construir();
  try{
    assert.equal(t.posicao(),'beforebegin');
    assert.equal(t.botao().hidden,true);
    t.atalho.mostrar('gestor');assert.equal(t.botao().hidden,false);
    await t.botao().handlers.click();assert.equal(t.aberturas(),1);
    t.atalho.ocultar();assert.equal(t.botao().hidden,true);
  }finally{t.finalizar()}
});
test('3D19.2: nao abre com perfil supervisor ou sem contexto autenticado',async()=>{
 const t=construir();
 try{
  t.atalho.mostrar('supervisor');assert.equal(t.botao().hidden,true);
  t.contexto({role:'supervisor',client:{},campaignId:'demo',model:{}});
  await t.botao().handlers.click();assert.equal(t.aberturas(),0);
  t.contexto({role:'gestor',client:null,campaignId:'demo',model:{}});
  await t.botao().handlers.click();assert.equal(t.aberturas(),0);
  assert.equal(t.avisos.length,2);
 }finally{t.finalizar()}
});
test('3D19.2: interface principal usa o atalho sem alterar html original',()=>{
 const txt=readFileSync(new URL('../src/sgm_piloto_original_v557.mjs',import.meta.url),'utf8');
 assert.match(txt,/criarAtalhoAdminLocal/);
 assert.match(txt,/atalhoAdmin\.mostrar\(perfilAtivo\)/);
 assert.match(txt,/atalhoAdmin\?\.ocultar\(\)/);
 assert.match(txt,/iframe\.setAttribute\('sandbox','allow-scripts'\)/);
 assert.match(txt,/injetarAdministracaoProtegidaV557/);
});
