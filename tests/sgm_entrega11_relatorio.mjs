// Entrega 11 — testes de regressão do relatório semanal e PDF (HTML imprimível).
// Sem acesso a credenciais, navegador ou PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { contarOtSemanais } from '../src/sgm_relatorio_ui.mjs';
import { selecionar, montarRelatorio, semanasComOT } from '../src/sgm_relatorio_semana.mjs';
import { validarBancoOS } from '../src/sgm_programacao_adapter.mjs';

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
test('PDF deduplica uma OT repetida e omite equipes e semanas apenas canceladas',()=>{
  const dados=[roteiro('2026-12-14',[ot('A')]),roteiro('2026-12-15',[ot('A')]),
    roteiro('2026-12-15',[ot('C','cancelada')],'Equipe 2'),
    roteiro('2026-12-21',[ot('D','cancelada')])];
  assert.deepEqual(semanasComOT(dados),['2026-12-14']);
  const {html,grupos}=montarRelatorio({kanban:dados,rows:{},segunda:'2026-12-14',geradoEm:'13/12/2026'});
  assert.equal(grupos,1);
  assert.equal((html.match(/A-OS/g)||[]).length,1);
  assert.doesNotMatch(html,/C-OS|D-OS/);
});
test('Banco de OS preserva a data atual e o atraso histórico como campos distintos',()=>{
  const history={original_planned_for:'2026-12-01',reschedule_count:1,incomplete:false,
    changes:[{from:'2026-12-01',to:'2026-12-14',recorded_at:'2026-12-04T13:00:00Z',days_late_at_change:3}]};
  const item={os_id:'QA-1',progress_state:'programada',work_order_id:'OT-1',work_order_state:'programada',
    planned_for:'2026-12-14',days_late:0,schedule_history:history};
  const payload={campaign_id:'qa',count:1,items:[item]};
  assert.deepEqual(validarBancoOS(payload,'qa'),[item]);
  assert.throws(()=>validarBancoOS({...payload,items:[{...item,
    schedule_history:{...history,reschedule_count:-1}}]},'qa'),/inconsistente/);
});

test('Filtro de localidade considera o campus real das OS, mesmo com a mesma equipe',()=>{
  const dados=[roteiro('2026-12-14',[ot('A'),ot('B')])];
  const rows={
    'A-OS':{site:'Campus Colemar',req:'A-OS',service:'Elétrica'},
    'B-OS':{site:'Campus Samambaia',req:'B-OS',service:'Elétrica'}
  };
  const grupos=selecionar(dados,{segunda:'2026-12-14',localidade:'Campus Colemar',rows});
  assert.deepEqual(grupos[0].dias.get('2026-12-14')[0].ots.map(x=>x.work_order_id),['A']);
  const {html}=montarRelatorio({kanban:dados,rows,segunda:'2026-12-14',
    localidade:'Campus Samambaia',geradoEm:'14/12/2026'});
  assert.match(html,/B-OS/);
  assert.doesNotMatch(html,/A-OS/);
  assert.match(html,/Campus Samambaia/);
});
test('Sem filtro de localidade todas as OT oficiais são preservadas',()=>{
  const dados=[roteiro('2026-12-14',[ot('A'),ot('B')])];
  const rows={'A-OS':{site:'Campus Colemar'},'B-OS':{site:'Campus Samambaia'}};
  const grupos=selecionar(dados,{segunda:'2026-12-14',rows});
  assert.deepEqual(grupos[0].dias.get('2026-12-14')[0].ots.map(x=>x.work_order_id),['A','B']);
});
