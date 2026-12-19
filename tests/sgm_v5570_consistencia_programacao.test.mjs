import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {injetarPonteOperacao} from '../src/sgm_operacao_ponte.mjs';
const bridge=readFileSync(new URL('../src/sgm_operacao_ponte.mjs',import.meta.url),'utf8');
const relatorio=readFileSync(new URL('../src/sgm_relatorio_ui.mjs',import.meta.url),'utf8');
test('V55.70: fontes de proposta e roteiros alimentam Calendário, Kanban e Semanal OT',()=>{
  assert.match(bridge,/function previsoesCompartilhadas\(dias\)/);
  assert.match(bridge,/function decorarPrevisoesKanban\(\)/);
  assert.match(bridge,/function decorarCalendarioIntegrado\(\)/);
  assert.match(bridge,/previsoesCompartilhadas\(dias\)/);
  assert.match(bridge,/previsoesCompartilhadas\(Array\.from/);
  assert.match(bridge,/OT em roteiro ·/);
});
test('V55.70: proposta não é OT gravada; programação exige ação do gestor no Kanban',()=>{
  assert.match(bridge,/OS previstas · formar OT/);
  assert.match(bridge,/data-sgm-prever-nova/);
  assert.match(bridge,/SGM_OP_GERAR_OT/);
  assert.match(bridge,/Programar OT existente/);
  assert.match(bridge,/propostas não são OT gravadas|Propostas não são OT gravadas/i);
});
test('V55.77: relatório imprime somente OT oficiais, respeitando configuração de aprovação',()=>{
  assert.match(bridge,/const imprimirLiberado = rotasOficiais.length>0/);
  assert.match(bridge,/semAprov \|\| rotasOficiais.every/);
  assert.match(bridge,/Relatório liberado com as OT oficialmente programadas/);
  assert.match(relatorio,/s\.inicio\?\.aprovacaoObrigatoria !== false && rotas\.some/);
  assert.match(relatorio,/PDF não liberado/);
});
test('V55.70: script de interface injetado permanece com sintaxe válida',()=>{
 const html=injetarPonteOperacao('<html><body><div id="content"></div><div id="data"></div></body></html>',
 'https://sgm-seinfra-ufg.vercel.app','11111111-1111-4111-8111-111111111111','gestor');
 const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
 assert.equal(scripts.length,1);
 assert.doesNotThrow(()=>new Function(scripts[0][1]));
});

test('Sem localização tem fila operacional e não exibe arquivo legado como ação principal',()=>{
  assert.match(bridge,/Regularizar OS pendentes/);
  assert.match(bridge,/new Map\(bancoOS\.map\(item=>\[item\.os_id,item\]\)\)/);
  assert.match(bridge,/row\.territoryReview===true\|\|!building/); // V55.105: local explícito (campus + local) não é pendência
  assert.match(bridge,/data-v40-link=/);
  assert.match(bridge,/data-sgmt-close=/);
  assert.match(bridge,/SGM_OP_ENCERRAR_OS/);
});

test('Finalizar OT oferece todas as situações com seleção restrita às aptas',()=>{
  assert.match(bridge,/const concluida=it.state==='concluida',cancelada=it.state==='cancelada'/);
  assert.match(bridge,/\['todas','Todas as OT'\]/);
  assert.match(bridge,/\['criada','Criadas'\]/);
  assert.match(bridge,/\['planejada','Planejadas'\]/);
  assert.match(bridge,/\['encerrada','Encerradas'\]/);
  assert.match(bridge,/x\.apta\?'':'disabled'/);
  assert.match(bridge,/SGM_OP_CONCLUIR_OTS/);
  assert.match(bridge,/data-sgmc-page/);
});
