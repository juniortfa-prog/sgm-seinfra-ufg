import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {injetarPonteOperacao} from '../src/sgm_operacao_ponte.mjs';
const bridge=readFileSync(new URL('../src/sgm_operacao_ponte.mjs',import.meta.url),'utf8');
const host=readFileSync(new URL('../src/sgm_operacao.mjs',import.meta.url),'utf8');

test('V55.77: geração semanal tem prévia e confirmação explícita',()=>{
 assert.match(bridge,/dataSgmGerarSemana='1'/);
 assert.match(bridge,/Gerar programação da semana/);
 assert.match(bridge,/previsoesCompartilhadas\(dias\)/);
 assert.match(bridge,/tipo==='nova'/);
 assert.match(bridge,/tipo==='existente'/);
 assert.match(bridge,/if\(!ok\|\|pendente\|\|tab!==22\)return/);
 assert.match(bridge,/type:'SGM_OP_GERAR_SEMANA',segunda,novas,existentes/);
 assert.match(host,/SGM_OP_GERAR_SEMANA: 'programacao-semana'/);
 assert.match(host,/new Set\(existentes\.map/);
 assert.match(host,/await gerarOtsLote\(client,s\.campaignId,novas\)/);
 assert.match(host,/await moverOtParaDia\(client,s\.campaignId,mov\)/);
});

test('V55.76: OT novas são criadas no Banco e movimentadas pelo Kanban',()=>{
 assert.match(bridge,/function bancoView\(\)/);
 assert.match(bridge,/data-sgmb-gerar/);
 assert.match(bridge,/type: 'SGM_OP_GERAR_OT'/);
 assert.match(bridge,/SGM_OP_MOVER_DIA/);
 assert.match(host,/SGM_OP_GERAR_OT: 'kanban'/);
 assert.match(host,/SGM_OP_MOVER_DIA: 'kanban'/);
});

test('V55.71: script embutido continua sintaticamente válido',()=>{
 const document=injetarPonteOperacao('<html><body><div id="content"></div><div id="data"></div></body></html>',
   'https://sgm-seinfra-ufg.vercel.app','11111111-1111-4111-8111-111111111111','gestor');
 const scripts=[...document.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
 assert.equal(scripts.length,1);
 assert.doesNotThrow(()=>new Function(scripts[0][1]));
});
