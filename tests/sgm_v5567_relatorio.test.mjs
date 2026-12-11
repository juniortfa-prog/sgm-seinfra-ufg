import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { semanasComOT, segundaDaSemana, diasDaSemana, montarRelatorio } from '../src/sgm_relatorio_semana.mjs';

const ui = readFileSync(new URL('../src/sgm_relatorio_ui.mjs', import.meta.url), 'utf8');
const host = readFileSync(new URL('../src/sgm_operacao.mjs', import.meta.url), 'utf8');
test('V55.67: relatório permite visualizar as 4 semanas do horizonte mesmo sem OT', () => {
  assert.match(ui, /length: 4/);
  assert.match(ui, /semanasComOT\(kanban\), \.\.\.futuro/);
  assert.match(ui, /sem OT em roteiro/);
  assert.equal(segundaDaSemana('2026-12-11'),'2026-12-07');
  assert.deepEqual(diasDaSemana('2026-12-14'),['2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18']);
});
test('V55.67: seleção de semanas históricas com OT é preservada', () => {
  const semanas = semanasComOT([{dia:'2026-12-07',ot:[{state:'programada'}]},{dia:'2026-12-21',ot:[{state:'programada'}]}]);
  assert.deepEqual(semanas,['2026-12-07','2026-12-21']);
});
test('V55.67: impressão do PDF não fica bloqueada pelo sandbox do iframe', () => {
  assert.match(host, /allow-popups-to-escape-sandbox/);
  assert.match(ui, /link\.download = 'SGM-relatorio-'/);
  assert.match(ui, /window\.open\(url, '_blank'\)/);
});
test('V55.67: semana futura sem OT gravada não gera registros artificiais', () => {
  const x=montarRelatorio({kanban:[],rows:new Map(),execucao:[],segunda:'2026-12-14',geradoEm:'11/12/2026'});
  assert.equal(x.grupos,0);
  assert.match(x.html,/Nenhuma OT programada/);
});
