import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../referencia/SGM_V55_7_interface_sem_dados.html', import.meta.url), 'utf8');

test('V55.7: referencia sem dados, scripts preservados e escopo de acervo presente', () => {
  const payload = [...html.matchAll(/<script\s+id="data"\s+type="application\/json">([^<]*)<\/script>/g)];
  assert.equal(payload.length, 1);
  assert.equal(JSON.parse(payload[0][1]).rows.length, 0);
  assert.match(html, /SGM_V557_ETAPA2_ACERVO/);
  assert.match(html, /Somente registros sinalizados/);
  const scripts = [...html.matchAll(/<script\b([^>]*)>(.*?)<\/script>/gs)];
  assert.equal(scripts.length, 8);
  for (const [, attrs, source] of scripts) {
    if (/\btype="application\/json"/.test(attrs)) continue;
    assert.doesNotThrow(() => new Script(source));
  }
});

test('Consulta GUT: acervo total preserva 3366 e distingue 2926/440 sem alterar outras abas', () => {
  const start = html.indexOf('function filter(){');
  const end = html.indexOf('function summary(a)', start);
  assert.ok(start > -1 && end > start);
  const filteredSource = html.slice(start, end);
  const rows = Array.from({ length: 3366 }, (_, i) => ({
    id: `OS-${i}`, date: '2026-11-01', archive: i < 2926 ? [] : ['sinalizacao'],
    reqs: [], div: 'Predial', team: 'Equipe 1', office: 'Elétrica',
    unit: '', building: '', local: '', desc: '', req: '', service: '',
    closed: i===0,
  }));
  const F = { archiveView: 'normal', div: '', team: '', site: '', office: '', priority: '', status: '', category: '', q: '' };
  const sandbox = {
    D: { rows }, F, tab: 3,
    cut: () => '0000-00-00', norm: v => String(v).toLowerCase(),
    isPlanningRow: () => true, isClosed: row => row.closed,
    planTeam: row => row.team, isRefrigOperational: () => false,
  };
  const check = () => runInNewContext(filteredSource + ';filter().length', sandbox);
  assert.equal(check(), 2925, 'Consulta padrao omite OS finalizadas como no legado');
  F.archiveView = 'all';
  assert.equal(check(), 3366, 'Acervo integral inclui arquivo e encerradas');
  F.archiveView = 'flagged';
  assert.equal(check(), 440, 'Sinalizados mantidos com todos os identificadores');
  sandbox.tab = 2;
  assert.equal(check(), 2925, 'Outras telas conservam o recorte operacional');
  sandbox.tab = 6;
  assert.equal(check(), 440, 'A aba sem local permanece especializada');
});
