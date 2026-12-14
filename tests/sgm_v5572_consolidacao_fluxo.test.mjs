import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { injetarPonteOperacao } from '../src/sgm_operacao_ponte.mjs';
import { montarRelatorio } from '../src/sgm_relatorio_semana.mjs';
const ponte=readFileSync(new URL('../src/sgm_operacao_ponte.mjs',import.meta.url),'utf8');
const relatorio=readFileSync(new URL('../src/sgm_relatorio_semana.mjs',import.meta.url),'utf8');
const ui=readFileSync(new URL('../src/sgm_relatorio_ui.mjs',import.meta.url),'utf8');

test('V55.72: Calendário barra aprovação para semana com propostas ainda não programadas',()=>{
  assert.match(ponte,/const aguardando = previsoesCompartilhadas/);
  assert.match(ponte,/!autorizado\|\|!pend.length\|\|aguardando.length/);
  assert.match(ponte,/Programação incompleta/);
  assert.match(ponte,/novasSemana=pendentes.filter/);
  assert.match(ponte,/existentesSemana=pendentes.filter/);
});
test('V55.72: Semanal OT mostra pendências e mantém PDF bloqueado sem aprovação',()=>{
 assert.match(ponte,/roteirosPendentes/);
 assert.match(ponte,/A impressão exige OT programadas/);
 assert.match(ui,/s.inicio\?\.aprovacaoObrigatoria !== false && rotas.some\(r => r.revisao !== 'aprovado'\)/);
});
test('V55.72: PDF identifica revisão de cada roteiro e data/hora de emissão',()=>{
 assert.match(relatorio,/Rastreabilidade dos roteiros/);
 assert.match(relatorio,/revisaoRoteiro/);
 assert.match(ui,/toLocaleString\('pt-BR', \{ dateStyle:'short', timeStyle:'short' \}\)/);
 const route={id:'abc12345-0000-4000-8000-000000000000',dia:'2026-12-14',equipe:'Equipe 1',oficina:'Elétrica',revisao:'aprovado',revisaoRoteiro:3,
 ot:[{work_order_id:'def12345-0000-4000-8000-000000000000',state:'programada',os_ids:['OS-101'],location_label:'Prédio A',title:'Serviço'}]};
 const result=montarRelatorio({kanban:[route],rows:new Map([['OS-101',{id:'OS-101',req:'101',service:'Reparo',desc:'Reparo elétrico',local:'Prédio A'}]]),
  segunda:'2026-12-14',geradoEm:'12/12/2026 12:30'});
 assert.match(result.html,/ABC12345 · rev\. 3/);
 assert.match(result.html,/12\/12\/2026 12:30/);
});
test('V55.72: ponte injetada continua sintaticamente válida',()=>{
  const x=injetarPonteOperacao('<html><body><div id="content"></div><div id="data"></div></body></html>','https://sgm-seinfra-ufg.vercel.app','11111111-1111-4111-8111-111111111111','gestor');
  const scripts=[...x.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length,1);
  assert.doesNotThrow(()=>new Function(scripts[0][1]));
});
