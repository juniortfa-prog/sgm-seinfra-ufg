import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {selecionarElegiveisBaixa,descreverAlvoBaixa} from '../src/sgm_formulario_baixa_local.mjs';
const demo={day:'2026-12-01',work_order_id:'11111111-1111-4111-8111-111111111111',
  os_id:'OS-001',team:'Equipe 1',office:'Eletrica',title:'Sala teste',
  revision:4,os_revision:2,os_state:'em_execucao',last_outcome:'concluida'};
test('somente ultima execucao realizada permite baixa',()=>{
 const d=[demo,{...demo,os_id:'OS-002',last_outcome:'parcial'}];
 assert.deepEqual(selecionarElegiveisBaixa(d,'2026-12-01'),[demo]);
});
test('nao admite baixa de OS ja encerrada',()=>{
 assert.equal(selecionarElegiveisBaixa([{...demo,os_state:'concluida'}],'2026-12-01').length,0);
});
test('nao admite baixa antecipada de roteiro futuro',()=>{
 assert.equal(selecionarElegiveisBaixa([{...demo,day:'2026-12-02'}],'2026-12-01').length,0);
});
test('a revisao da OS e exigida na consulta',()=>{
 assert.equal(selecionarElegiveisBaixa([{...demo,os_revision:undefined}],'2026-12-01').length,0);
 assert.equal(selecionarElegiveisBaixa([{...demo,os_revision:0}],'2026-12-01').length,0);
});
test('exige revisao valida de OT',()=>{
 assert.equal(selecionarElegiveisBaixa([{...demo,revision:0}],'2026-12-01').length,0);
});
test('rotulo da selecao exibe OS individual e oficina',()=>{
 assert.match(descreverAlvoBaixa(demo),/OS-001/);
 assert.match(descreverAlvoBaixa(demo),/Eletrica/);
});
