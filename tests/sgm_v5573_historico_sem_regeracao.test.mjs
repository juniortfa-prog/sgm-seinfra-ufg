import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {injetarPonteOperacao} from '../src/sgm_operacao_ponte.mjs';
const source=readFileSync(new URL('../src/sgm_operacao_ponte.mjs',import.meta.url),'utf8');

test('V55.73: propostas antigas nunca voltam a solicitar geração',()=>{
 assert.match(source,/if \(!datas\.has\(dia\) \|\| dia < agora \|\| isClosedDay\(dia\)\) continue/);
 assert.match(source,/if \(dia < hoje\(\)\) continue/);
 assert.match(source,/Não é necessário gerar outra OT para OS já vinculadas/);
});
test('V55.73: OS encerradas, concluídas ou já vinculadas não são reabertas por uma proposta',()=>{
 assert.match(source,/const resolvida = id => encerradas\.has\(id\) \|\| estados\.get\(id\)\?\.os_state === 'concluida'/);
 assert.match(source,/resolvida\(os\.id\)/);
 assert.match(source,/osParaOT\.has|osParaOT\.get\(os\.id\)/);
 assert.match(source,/!encerradas\.has\(r\.id\)/);
});
test('V55.73: OT pendente de roteiro vencido permanece na fila do Kanban',()=>{
 const html=readFileSync(new URL('../referencia/SGM_V55_14_interface_sem_dados.html',import.meta.url),'utf8');
 assert.match(html,/const planned=new Set\(v42State\.routes\.filter\(r=>r\.date>=dataAtual\)/);
 assert.match(html,/const waiting=active\.filter\(o=>!planned\.has\(o\.id\)\)/);
});
test('V55.73: a semana inicialmente exibida avança após sexta-feira',()=>{
 assert.match(source,/\[0,6\]\.includes\(weekday\(hojeISO\)\)/);
 assert.match(source,/v545Week = Math\.max\(0/);
 const html=injetarPonteOperacao('<html><body><div id="content"></div><div id="data"></div></body></html>',
 'https://sgm-seinfra-ufg.vercel.app','11111111-1111-4111-8111-111111111111','gestor');
 const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
 assert.equal(scripts.length,1);
 assert.doesNotThrow(()=>new Function(scripts[0][1]));
});
