import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {injetarPonteOperacao} from '../src/sgm_operacao_ponte.mjs';
import {montarRelatorio} from '../src/sgm_relatorio_semana.mjs';

const ponte=readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url),'utf8');
const host=readFileSync(new URL('../src/sgm_operacao.mjs', import.meta.url),'utf8');
const ui=readFileSync(new URL('../src/sgm_relatorio_ui.mjs', import.meta.url),'utf8');

test('V55.78: OT com roteiro passado é elegível, mas OT com data futura fica bloqueada',()=>{
 assert.match(ponte,/if\(rota\.date>=hojeISO\)comRoteiroFuturo\.add/);
 assert.match(ponte,/comRoteiroFuturo\.has\(ot\.id\)/);
 assert.match(ponte,/const otPendentes=Object\.values\(sdiRecords\)\.filter/);
 assert.match(ponte,/const priorizar=osIds=>/);
 assert.match(ponte,/cap\(team,office\)\?\.fronts/);
 assert.match(ponte,/const usado=ocupacao\.get\(key\(dia,team,office\)\)\|\|0;/); // V55.104: refrigeração mede em horas; demais, 1 OT por frente
 assert.match(ponte,/otPendentes\.sort\(comparar\)\.forEach\(inserir\)/);
 assert.match(ponte,/propostasNovas\.sort\(comparar\)\.forEach\(inserir\)/);
 assert.match(host,/jaProgramadasFuturo\.has\(p\.workOrderId\)/);
 assert.match(host,/versoesExistentes\.get\(p\.workOrderId\)!==p\.expectedRevision/);
});

test('V55.78: janela de confirmação utiliza quebras reais e não \u005c\u005cn impressos',()=>{
 assert.match(ponte,/const quebra = String\.fromCharCode\(10\)/);
 assert.match(ponte,/\+quebra\+quebra\+/);
});

test('V55.78: impressão operacional inicia ocultando OS concluídas, mantendo opção de histórico',()=>{
 assert.match(ui,/controle\.checked = true/);
 assert.match(ui,/ocultarConcluidas: \$\('rOcultar'\)\.checked/);
 const kanban=[{id:'r1',dia:'2026-12-17',equipe:'Equipe 1',oficina:'Refrigeração',revisao:'rascunho',revisaoRoteiro:2,
  ot:[{work_order_id:'w1',os_ids:['CONCLUIDA','PENDENTE'],location_label:'Biblioteca',state:'programada'}]}];
 const rows=new Map([['CONCLUIDA',{req:'100/2026'}],['PENDENTE',{req:'101/2026'}]]);
 const execucao=[{work_order_id:'w1',os_id:'CONCLUIDA',os_state:'concluida'}];
 const r=montarRelatorio({kanban,rows,execucao,segunda:'2026-12-14',ocultarConcluidas:true,semAprovacao:true,geradoEm:'12/12/2026'});
 assert.match(r.html,/101\/2026/);
 assert.doesNotMatch(r.html,/100\/2026/);
 assert.match(r.html,/aprovação dos roteiros dispensada nesta campanha/);
 assert.doesNotMatch(r.html,/revisões aprovadas no momento da emissão/);
 assert.match(r.html,/1 OT · 1 OS/);
});

test('V55.78: ponte injetada continua com sintaxe JavaScript válida',()=>{
 const doc=injetarPonteOperacao('<html><body><div id="content"></div><div id="data"></div></body></html>',
 'https://sgm-seinfra-ufg.vercel.app','11111111-1111-4111-8111-111111111111','gestor');
 const scripts=[...doc.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
 assert.equal(scripts.length,1);
 assert.doesNotThrow(()=>new Function(scripts[0][1]));
});
