import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { injetarPonteOperacao } from '../src/sgm_operacao_ponte.mjs';

const read = p => readFileSync(new URL(p, import.meta.url),'utf8');
const bridge=read('../src/sgm_operacao_ponte.mjs');
const base=read('../src/sgm_data_adapter.mjs');
const report=read('../src/sgm_relatorio_ui.mjs');
const host=read('../src/sgm_operacao.mjs');

test('V55.77: OS cadastra no banco e é marcada como sgmNova na base',()=>{
 assert.match(base,/original_os\?\.sgmNova !== true/);
 assert.match(base,/sgmNova: true/);
 assert.match(base,/rows: rows\.concat\(rowsNovas\)/);
 assert.match(host,/async function recarregarBase\(\)/);
});

test('V55.77: Banco de OS exibe NOVA somente se não vinculada e permite filtro',()=>{
 assert.match(bridge,/row\.sgmNova === true && !item\.work_order_id/);
 assert.match(bridge,/row\.sgmNova === true && !linked/);
 assert.match(bridge,/data-sgmb-only-new/);
 assert.match(bridge,/novasPendentes = bancoOS\.filter/);
 assert.match(bridge,/className='sgmb-menu-badge'/);
 assert.match(bridge,/bancoFiltros\.novas=!bancoFiltros\.novas/);
});

test('V55.77: programação semanal depende de confirmação e mantém OT pré-existente',()=>{
 assert.match(bridge,/dataSgmGerarSemana='1'/);
 assert.match(bridge,/const previstas=previsoesCompartilhadas\(dias\)/);
 assert.match(bridge,/tipo==='existente'/);
 assert.match(bridge,/tipo==='nova'/);
 assert.match(bridge,/bancoOS\.some\(os=>os\.os_id===id && !os\.work_order_id\)/);
 assert.match(bridge,/rotasVisiveis\.some\(r=>r\.date>=hoje\(\)/);
 assert.match(bridge,/uiConfirm\(msg\)/);
 assert.match(bridge,/SGM_OP_GERAR_SEMANA/);
 assert.match(host,/await gerarOtsLote\(client,s\.campaignId,novas\)/);
 assert.match(host,/await moverOtParaDia\(client,s\.campaignId,mov\)/);
});

test('V55.77: impressão utiliza OT oficiais e dispensa aprovação quando parâmetro assim define',()=>{
 assert.match(report,/s\.inicio\?\.aprovacaoObrigatoria !== false/);
 assert.match(report,/s\.pacote\.programacao\.kanban\.filter/);
 assert.match(bridge,/imprimirLiberado = filtradas\.some/);
 assert.match(bridge,/semAprov \|\| filtradas\.every/);
});

test('V55.77: script de ponte compila depois das alterações',()=>{
 const html=injetarPonteOperacao('<html><body><div id="content"></div><div id="data"></div></body></html>',
 'https://sgm-seinfra-ufg.vercel.app','11111111-1111-4111-8111-111111111111','gestor');
 const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
 assert.equal(scripts.length,1);
 assert.doesNotThrow(()=>new Function(scripts[0][1]));
});
