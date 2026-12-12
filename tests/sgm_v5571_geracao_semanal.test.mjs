import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {injetarPonteOperacao} from '../src/sgm_operacao_ponte.mjs';
const bridge=readFileSync(new URL('../src/sgm_operacao_ponte.mjs',import.meta.url),'utf8');
const host=readFileSync(new URL('../src/sgm_operacao.mjs',import.meta.url),'utf8');

test('V55.71: há um único botão de geração da semana no Kanban',()=>{
 assert.match(bridge,/data-sgm-gerar-semana/);
 assert.match(bridge,/Gerar programação da semana/);
 assert.match(bridge,/previsoesCompartilhadas\(dias\)/);
 assert.match(bridge,/lista\.filter\(p=>p\.tipo==='nova'\)/);
 assert.match(bridge,/lista\.filter\(p=>p\.tipo==='existente'\)/);
 assert.match(bridge,/SGM_OP_GERAR_SEMANA/);
});
test('V55.71: o servidor reutiliza lote de geração e move OT existente sem duplicá-la',()=>{
 assert.match(host,/SGM_OP_GERAR_SEMANA: 'programacao-semana'/);
 assert.match(host,/if \(s\.role !== 'gestor' \|\| s\.verComo\)/);
 assert.match(host,/s\.pacote\.semRoteiro\.some/);
 assert.match(host,/await gerarOtsLote\(client,s\.campaignId,novas\)/);
 assert.match(host,/await moverOtParaDia\(client,s\.campaignId,mov\)/);
 assert.match(host,/Programação parcialmente gravada/);
 assert.match(host,/aprove a semana no Calendário/);
});
test('V55.71: botão não salva nem aprova sozinho e mantém confirmação explícita',()=>{
 const inicio=bridge.indexOf("const botao=ev.target.closest?.('[data-sgm-gerar-semana]')");
 const fim=bridge.indexOf("  },true);",inicio);
 assert.ok(inicio>0 && fim>inicio);
 const trecho=bridge.slice(inicio,fim);
 assert.match(trecho,/uiConfirm/);
 assert.match(trecho,/if\(!ok\)return/);
 assert.doesNotMatch(trecho,/SGM_OP_APROVAR_SEMANA/);
});
test('V55.71: script embutido continua sintaticamente válido',()=>{
 const document=injetarPonteOperacao('<html><body><div id="content"></div><div id="data"></div></body></html>',
   'https://sgm-seinfra-ufg.vercel.app','11111111-1111-4111-8111-111111111111','gestor');
 const scripts=[...document.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
 assert.equal(scripts.length,1);
 assert.doesNotThrow(()=>new Function(scripts[0][1]));
});
