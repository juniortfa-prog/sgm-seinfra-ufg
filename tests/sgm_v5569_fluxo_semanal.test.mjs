import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { injetarPonteOperacao } from '../src/sgm_operacao_ponte.mjs';
const bridge=readFileSync(new URL('../src/sgm_operacao_ponte.mjs',import.meta.url),'utf8');
const host=readFileSync(new URL('../src/sgm_operacao.mjs',import.meta.url),'utf8');
const report=readFileSync(new URL('../src/sgm_relatorio_ui.mjs',import.meta.url),'utf8');
const html=readFileSync(new URL('../referencia/SGM_V55_14_interface_sem_dados.html',import.meta.url),'utf8');

test('V55.75: Planejamento mantém organização V55.74 e inclui Banco de OS',()=>{
  assert.match(html,/items:\[\[0,'Mobilização'\],\[24,'Banco de OS'\],\[22,'Kanban'\],\[12,'Calendário'\],\[32,'Alterar data OS\/OT'\],\[9,'Semanal OT · PDF'\],\[14,'Viagens'\],\[6,'Sem localização'\]\]/);
  assert.match(html,/label:'Cadastramento',first:4,items:\[\[4,'Profissionais'\],\[31,'Localidades · edifícios'\],\[19,'Acessos'\]\]/);
});
test('V55.69: Semanal OT é somente consulta e abre relatório com filtros',()=>{
  assert.match(bridge,/function decorarSemanalOT\(\)/);
  assert.match(bridge,/sgm-semanal-filtros/);
  assert.match(bridge,/data-sgm-semanal-pdf/);
  assert.match(bridge,/SGM_OP_RELATORIO_SEMANAL/);
  assert.match(host,/relatorio\.abrirSelecionado/);
  assert.match(report,/function abrirSelecionado/);
});
test('V55.75: clique no dia seleciona e atualiza o Calendário; Kanban usa botão próprio',()=>{
  assert.match(bridge,/function decorarAprovacaoCalendario\(\)/);
  assert.match(bridge,/Aprovar semana/);
  assert.match(bridge,/SGM_OP_APROVAR_SEMANA/);
  assert.match(html,/monthlySelected=b\.dataset\.monthDay/);
  assert.match(bridge,/if \(tab === 12 && e\.hasAttribute\('data-month-day'\)\) return/);
  assert.match(html,/Abrir Kanban/);
});
test('V55.69: aprovação permanece restrita aos perfis existentes e audita cada roteiro',()=>{
  assert.match(host,/SGM_OP_APROVAR_SEMANA: 'aprovacao-semana'/);
  assert.match(host,/\['gestor','supervisor'\]\.includes\(s\.role\)/);
  assert.match(host,/await aprovarRoteiroLocal/);
  assert.match(host,/Aprovação parcial:/);
});
test('V55.69: horizonte padrão de duas semanas sem gravação automática',()=>{
  assert.match(bridge,/sgmPlanoSemanas = 2/);
  assert.match(bridge,/Nenhum pedido de criação de OT é disparado automaticamente/);
});
test('V55.69: script injetado continua sintaticamente válido',()=>{
 const documento=injetarPonteOperacao('<html><body><div id="content"></div><div id="data"></div></body></html>',
   'https://sgm-seinfra-ufg.vercel.app','11111111-1111-4111-8111-111111111111','gestor');
 const scripts=[...documento.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
 assert.equal(scripts.length,1);
 assert.doesNotThrow(()=>new Function(scripts[0][1]));
});
