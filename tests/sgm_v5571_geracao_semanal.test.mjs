import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {injetarPonteOperacao} from '../src/sgm_operacao_ponte.mjs';
const bridge=readFileSync(new URL('../src/sgm_operacao_ponte.mjs',import.meta.url),'utf8');
const host=readFileSync(new URL('../src/sgm_operacao.mjs',import.meta.url),'utf8');

test('V55.76: não há botão de geração semanal duplicando as OT existentes',()=>{
 assert.doesNotMatch(bridge,/dataSgmGerarSemana|data\.sgmGerarSemana/);
 assert.doesNotMatch(bridge,/Gerar programação da semana/);
 assert.match(bridge,/function decorarPrevisoesKanban\(\)/);
 assert.match(bridge,/fila permanente|pendentes sem data futura/i);
 assert.match(bridge,/data-sgm-abrir-semana-seguinte/);
 assert.match(bridge,/não há necessidade de gerar programação em lote/i);
});

test('V55.76: OT novas são criadas no Banco e movimentadas pelo Kanban',()=>{
 assert.match(bridge,/function bancoView\(\)/);
 assert.match(bridge,/data-sgmb-gerar/);
 assert.match(bridge,/type: 'SGM_OP_GERAR_OT'/);
 assert.match(bridge,/SGM_OP_MOVER_DIA/);
 assert.match(host,/SGM_OP_GERAR_OT: 'geracao-ot'/);
 assert.match(host,/SGM_OP_MOVER_DIA: 'movimentacao-ot'/);
});

test('V55.71: script embutido continua sintaticamente válido',()=>{
 const document=injetarPonteOperacao('<html><body><div id="content"></div><div id="data"></div></body></html>',
   'https://sgm-seinfra-ufg.vercel.app','11111111-1111-4111-8111-111111111111','gestor');
 const scripts=[...document.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
 assert.equal(scripts.length,1);
 assert.doesNotThrow(()=>new Function(scripts[0][1]));
});
