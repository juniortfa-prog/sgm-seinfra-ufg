// Entrega 11 — testes de regressão do relatório semanal e PDF (HTML imprimível).
// Sem acesso a credenciais, navegador ou PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { contarOtSemanais } from '../src/sgm_relatorio_ui.mjs';
import { selecionar, montarRelatorio } from '../src/sgm_relatorio_semana.mjs';

const ot = (id, state='programada') => ({
  work_order_id:id, title:'Manutenção elétrica',location_label:'Centro de Aulas',
  state,os_ids:[id+'-OS'],sequence:1,
});
const roteiro=(dia,ots,equipe='Equipe 1')=>({
  id:'roteiro-'+dia, dia, equipe, oficina:'Elétrica',
  revisao:'aprovado',revisaoRoteiro:1,ot:ots,
});
test('contagem não inclui OT cancelada',()=>{
  const dados=[roteiro('2026-12-14',[ot('A'),ot('B','cancelada')])];
  assert.equal(contarOtSemanais(dados).get('2026-12-14'),1);
});
test('contagem de OT repetida não duplica',()=>{
  const dados=[roteiro('2026-12-14',[ot('A')]),roteiro('2026-12-15',[ot('A'),ot('B')])];
  assert.equal(contarOtSemanais(dados).get('2026-12-14'),2);
});
test('relatório não inclui OT cancelada',()=>{
  const dados=[roteiro('2026-12-14',[ot('A'),ot('B','cancelada')])];
  const grupos=selecionar(dados,{segunda:'2026-12-14'});
  assert.deepEqual(grupos[0].dias.get('2026-12-14')[0].ots.map(x=>x.work_order_id),['A']);
});
test('relatório imprime cabeçalho, período e OS',()=>{
  const dados=[roteiro('2026-12-14',[ot('A')])];
  const {html,grupos}=montarRelatorio({kanban:dados,rows:{},segunda:'2026-12-14',geradoEm:'13/12/2026'});
  assert.equal(grupos,1);
  assert.match(html,/14\/12 a 18\/12\/2026/);
  assert.match(html,/A-OS/);
  assert.match(html,/Imprimir \/ Salvar em PDF/);
  assert.match(html,/@page\{size:A4 landscape/);
});
test('filtro por equipe mantém só suas OT',()=>{
  const dados=[roteiro('2026-12-14',[ot('A')]),roteiro('2026-12-15',[ot('B')],'Equipe 2')];
  const {html}=montarRelatorio({kanban:dados,rows:{},segunda:'2026-12-14',equipe:'Equipe 2',geradoEm:'13/12/2026'});
  assert.match(html,/B-OS/);
  assert.doesNotMatch(html,/A-OS/);
});
