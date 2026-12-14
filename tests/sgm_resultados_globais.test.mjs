import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { consultarResultadosGlobais } from '../src/sgm_operacao_ot.mjs';

const CAMPANHA='11111111-1111-4111-8111-111111111111';
const DIA='2026-12-14';
const RESULTADO={ campaign_id:CAMPANHA, route_total:74,ot_total:93,sem_roteiro_total:0,
  items:[{os_id:'OS-1',status:'concluida',dia:DIA},{os_id:'OS-2',status:'nao_executada',dia:null}] };

test('indicadores globais não incluem equipe/oficina ou perfil na RPC',async()=>{
  const calls=[];
  const client={rpc:async(name,args)=>{
    calls.push({name,args});return {data:RESULTADO,error:null};
  }};
  assert.deepEqual(await consultarResultadosGlobais(client,CAMPANHA,'2026-09-01','2026-12-14'),RESULTADO);
  assert.deepEqual(calls,[{name:'sgm_resultados_globais',args:{
    p_campaign_id:CAMPANHA,p_from:'2026-09-01',p_to:'2026-12-14'
  }}]);
});

test('rejeita OS global duplicada e situação inesperada',async()=>{
  const client={rpc:async()=>({data:{...RESULTADO,items:[RESULTADO.items[0],RESULTADO.items[0]]},error:null})};
  await assert.rejects(consultarResultadosGlobais(client,CAMPANHA,DIA,DIA),/situação global/);
});

test('resumo institucional incorpora global sem ampliar permissão de operação',()=>{
  const ponte=readFileSync(new URL('../src/sgm_operacao_ponte.mjs',import.meta.url),'utf8');
  const host=readFileSync(new URL('../src/sgm_operacao.mjs',import.meta.url),'utf8');
  const mod=readFileSync(new URL('../src/sgm_operacao_ot.mjs',import.meta.url),'utf8');
  assert.match(mod,/const ok = dentroDoEscopo\(escopo\)/);
  assert.match(mod,/execucao: execucao\.filter\(e => ok\(e\.team, e\.office\)\)/);
  assert.match(ponte,/resultadosGlobais = new Map\(/);
  assert.match(ponte,/for \(const row of resultadosGlobais\.values\(\)\)/);
  assert.match(host,/g\?\.ot_total/);
  assert.match(host,/g\?\.route_total/);
});
