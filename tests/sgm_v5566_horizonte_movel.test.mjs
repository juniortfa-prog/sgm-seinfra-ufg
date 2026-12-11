import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const bridge = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url), 'utf8');
const start = bridge.indexOf('  let sgmPlanoInicio =');
const end = bridge.indexOf('  // OT que o gestor pode desfazer:', start);
assert.ok(start > -1 && end > start, 'Função de horizonte móvel deve existir');
const trecho = bridge.slice(start, end);
const shiftDay = (iso, offset) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

test('V55.66: proposta padrão compreende quatro semanas de segunda a sexta', () => {
  const days = runInNewContext(trecho + '\n diasDaSemana()', {
    hoje: () => '2026-12-11', shiftDay, Date,
  });
  assert.equal(days.length, 20);
  assert.equal(days[0], '2026-12-07');
  assert.equal(days.at(-1), '2027-01-01');
  assert.equal(new Set(days).size, 20);
  assert.equal(days.every(d => ![0,6].includes(new Date(d + 'T12:00:00Z').getUTCDay())), true);
});

test('V55.66: horizonte avança automaticamente na semana seguinte', () => {
  let today = '2026-12-11';
  const days = runInNewContext(trecho + '\n const primeira = diasDaSemana(); hoje = () => "2026-12-14"; ({primeira, segunda:diasDaSemana()})', {
    hoje: () => today, shiftDay, Date,
  });
  assert.equal(days.primeira[0], '2026-12-07');
  assert.equal(days.segunda[0], '2026-12-14');
  assert.equal(days.segunda.at(-1), '2027-01-08');
});

test('V55.66: geração de OT continua expressamente condicionada à confirmação do gestor', () => {
  assert.match(bridge, /sgmPlanoSemanas = 4/);
  assert.match(bridge, /Horizonte móvel automático/);
  assert.match(bridge, /data-sgm-plano-automatico/);
  assert.match(bridge, /Nenhum pedido de criação de OT é disparado automaticamente/);
  assert.match(bridge, /const lista = propostas\(\);[\s\S]*const msg = `Gerar/);
  assert.match(bridge, /if \(!ok\) return;[\s\S]*SGM_OP_GERAR_OT/);
  assert.match(bridge, /montarPropostasOT\(jobs, \{ dias, inicio: settings.start \|\| '', hoje: hoje\(\), usadas \}\)/);
});
