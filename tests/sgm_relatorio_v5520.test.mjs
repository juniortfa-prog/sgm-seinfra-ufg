import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { segundaDaSemana, diasDaSemana, nomeDia, semanasComOT, selecionar, montarRelatorio } from '../src/sgm_relatorio_semana.mjs';

const ot = (id, local, os, extra = {}) => ({ work_order_id: id, location_label: local, os_ids: os, sequence: 1, state: 'programada', ...extra });
const kanban = [
  { id: 'r1', dia: '2026-12-07', equipe: 'Equipe 1', oficina: 'Hidráulica', revisao: 'aprovado', ot: [ot('w1', 'Centro de Aula D', ['A', 'B'])] },
  { id: 'r2', dia: '2026-12-08', equipe: 'Equipe 1', oficina: 'Hidráulica', revisao: 'rascunho', ot: [ot('w2', 'CEU 1', ['C'])] },
  { id: 'r3', dia: '2026-12-08', equipe: 'Equipe 2', oficina: 'Alvenaria', revisao: 'aprovado', ot: [ot('w3', 'Reitoria', ['D']), ot('w4', 'X', ['E'], { state: 'cancelada' })] },
  { id: 'r4', dia: '2026-12-14', equipe: 'Equipe 1', oficina: 'Hidráulica', revisao: 'aprovado', ot: [ot('w5', 'Y', ['F'])] },
  { id: 'r5', dia: '2026-12-09', equipe: 'Equipe 1', oficina: 'Elétrica', revisao: 'aprovado', ot: [] },
];
const rows = new Map([['A', { req: '2765/2026', priority: 'Alta', gut: 48, local: 'Centro de Aulas D', service: 'Desentupimento', desc: 'Desentupir <script>alert(1)</script>' }],
  ['B', { req: '3405/2026', priority: 'Média', gut: 36, local: 'CA D', service: 'Vazamento', desc: 'x'.repeat(500) }],
  ['C', { req: '1/2026', priority: 'Baixa', gut: 8, unit: 'CEU', service: 'Outros', desc: 'c' }],
  ['D', { req: '9/2026', priority: 'Alta', gut: 60, local: 'Reitoria', service: 'Reboco', desc: 'd' }]]);

test('datas da semana', () => {
  assert.equal(segundaDaSemana('2026-12-10'), '2026-12-07');
  assert.equal(segundaDaSemana('2026-12-07'), '2026-12-07');
  assert.equal(segundaDaSemana('2026-12-13'), '2026-12-07');
  assert.deepEqual(diasDaSemana('2026-12-07'), ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
  assert.equal(nomeDia('2026-12-08'), 'Terça-feira, 08/12');
  assert.deepEqual(semanasComOT(kanban), ['2026-12-07', '2026-12-14']);
});

test('seleção por semana, equipe e oficina; ignora OT cancelada e roteiro vazio', () => {
  const g = selecionar(kanban, { segunda: '2026-12-07' });
  assert.deepEqual(g.map(x => `${x.equipe}|${x.oficina}`), ['Equipe 1|Hidráulica', 'Equipe 2|Alvenaria']);
  assert.equal(g[1].dias.get('2026-12-08')[0].ots.length, 1);
  assert.equal(selecionar(kanban, { segunda: '2026-12-07', equipe: 'Equipe 2' }).length, 1);
  assert.equal(selecionar(kanban, { segunda: '2026-12-07', oficina: 'Elétrica' }).length, 0);
});

test('relatório: formato das listas, texto escapado, execução marcada', () => {
  const execucao = [{ work_order_id: 'w1', os_id: 'A', os_state: 'concluida', last_outcome: 'concluida', last_work_day: '2026-12-07', last_responsible: 'João' }];
  const { html, grupos } = montarRelatorio({ kanban, rows, execucao, segunda: '2026-12-07', equipe: 'Equipe 1', oficina: 'Hidráulica', geradoEm: '05/12/2026', liberadoEm: '2026-12-07' });
  assert.equal(grupos, 1);
  assert.match(html, /SEINFRA\/UFG · SGM — Equipe 1 · Hidráulica/);
  assert.match(html, /semana de 07\/12 a 11\/12\/2026 · 2 OT · 3 OS · execução liberada a partir de 07\/12\/2026/);
  assert.match(html, /Segunda-feira, 07\/12 · 2 OS/);
  assert.match(html, /roteiro aguardando aprovação/);
  assert.match(html, /Resultado \/ responsável/);
  assert.match(html, /Concluída em 07\/12/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /x{417}…/);
  const sem = montarRelatorio({ kanban, rows, execucao, segunda: '2026-12-07', equipe: 'Equipe 1', oficina: 'Hidráulica', ocultarConcluidas: true, geradoEm: '05/12/2026' });
  assert.doesNotMatch(sem.html, /2765\/2026/);
  assert.match(sem.html, /2 OT · 2 OS/);
  const todos = montarRelatorio({ kanban, rows, segunda: '2026-12-07', geradoEm: '05/12/2026' });
  assert.equal(todos.grupos, 2);
  assert.equal((todos.html.match(/<section>/g) ?? []).length, 2);
  assert.match(montarRelatorio({ kanban, rows, segunda: '2026-12-21', geradoEm: 'x' }).html, /Nenhuma OT programada/);
});

test('botão e diálogo presentes na página de operação', () => {
  const html = readFileSync(new URL('../operacao/index.html', import.meta.url), 'utf8');
  for (const id of ['relatorio', 'painelRelatorio', 'rSemana', 'rEquipe', 'rOficina', 'rOcultar', 'rGerar']) assert.match(html, new RegExp(`id="${id}"`));
  const ui = readFileSync(new URL('../src/sgm_relatorio_ui.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(ui, /innerHTML/);
});
