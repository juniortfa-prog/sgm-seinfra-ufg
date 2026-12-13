import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bridge = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url), 'utf8');
const report = readFileSync(new URL('../src/sgm_relatorio_ui.mjs', import.meta.url), 'utf8');

test('V55.76: prévia de quatro semanas mostra OT reais e fila permanente', () => {
  assert.match(bridge, /function resumoHorizonte\(\)/);
  assert.match(bridge, /const rotasFuturas = new Set\(\)/);
  assert.match(bridge, /rotasFuturas\.has\(ot\.id\)/);
  assert.match(bridge, /v53OTActiveCount\(ot\)/);
  assert.match(bridge, /planoOriginal\(\)\.all/);
  assert.match(bridge, /for \(const proposta of propostas\(\)\)/);
  assert.match(bridge, /Visão por semana · OT já registradas no PostgreSQL/);
  assert.match(bridge, /Fila A programar/);
  assert.match(bridge, /fila permanente|coluna A programar é permanente/i);
  assert.match(bridge, /Programar .*? OT existentes nesta semana/);
  assert.match(bridge, /const previstas=previsoesCompartilhadas\(dias\)/);
});

test('V55.68: abrir a semana no Kanban não grava proposta ou altera roteiro', () => {
  const inicio = bridge.indexOf("const botao = ev.target.closest?.('[data-sgm-horizonte-semana]')");
  const fim = bridge.indexOf("  }, true);", inicio);
  assert.ok(inicio > 0 && fim > inicio);
  const acao = bridge.slice(inicio, fim);
  assert.match(acao, /v545Week = indice; tab = 22; render\(\)/);
  assert.doesNotMatch(acao, /SGM_OP_GERAR_OT|SGM_OP_MOVER_OT|v42Save\(\)/);
});

test('V55.68: emissão diferencia ausência de roteiro de inexistência de OT', () => {
  assert.match(report, /sem OT em roteiro/);
  assert.doesNotMatch(report, /sem OT gravada/);
});
