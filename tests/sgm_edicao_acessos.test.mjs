import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {alterarPerfilEscopos} from '../src/sgm_acesso.mjs';

const CAMPANHA='11111111-1111-4111-8111-111111111111';
const USUARIO='22222222-2222-4222-8222-222222222222';

test('Gestor não pode ser concedido no cadastro de acessos',async()=>{
  const client={rpc:()=>{throw Error('RPC não deveria ser chamada')}};
  await assert.rejects(alterarPerfilEscopos(client,CAMPANHA,USUARIO,'gestor',[]),
    /Gestor não pode ser atribuído/);
});
test('exige escopo válido para supervisor, encarregado, colaborador e secretaria',async()=>{
  const client={rpc:()=>{throw Error('RPC não deveria ser chamada')}};
  for(const perfil of ['supervisor','encarregado','colaborador','secretaria_os']){
    await assert.rejects(alterarPerfilEscopos(client,CAMPANHA,USUARIO,perfil,[]),
      /ao menos uma equipe e oficina/);
  }
});
test('envia equipe e oficina para RPC auditada sem escrever diretamente em tabelas',async()=>{
  const chamadas=[];
  const client={rpc:async(name,payload)=>{
    chamadas.push({name,payload});
    return {data:{changed:true},error:null};
  }};
  const scopes=[{team:'Equipe 2',office:'Hidráulica'}];
  const result=await alterarPerfilEscopos(client,CAMPANHA,USUARIO,'encarregado',scopes);
  assert.equal(result.changed,true);
  assert.deepEqual(chamadas,[{name:'sgm_alterar_perfil_escopos',payload:{
    p_campaign_id:CAMPANHA,p_user_id:USUARIO,p_role:'encarregado',p_scopes:scopes,
  }}]);
});
test('perfil técnico usa área e não recebe escopos de oficina',async()=>{
  const client={rpc:async()=>({data:{changed:true},error:null})};
  await assert.rejects(alterarPerfilEscopos(client,CAMPANHA,USUARIO,'tecnico',
    [{team:'Equipe 1',office:'Elétrica'}]),/vinculação por área/);
  await assert.doesNotReject(alterarPerfilEscopos(client,CAMPANHA,USUARIO,'tecnico',[]));
});
test('formulário não exibe opção Gestor e possui comandos de equipe/oficina',()=>{
  const source=readFileSync(new URL('../src/sgm_operacao_ponte.mjs',import.meta.url),'utf8');
  assert.match(source,/Object\.entries\(perfis\)\.filter\(\(\[id\]\)=>id!=='gestor'/);
  assert.match(source,/data-sgma-edit-perfil/);
  assert.match(source,/data-sgma-editar-usuario/);
  assert.match(source,/data-sgma-salvar-usuario/);
  assert.match(source,/editar_perfil/);
});
