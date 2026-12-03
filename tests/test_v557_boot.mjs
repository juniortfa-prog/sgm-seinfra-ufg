import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { documentoV55 } from '../src/sgm_v55_boot.mjs';

const reference = readFileSync(
  new URL('../referencia/SGM_V55_7_interface_sem_dados.html', import.meta.url), 'utf8',
);

const scripts = (html) => [...html.matchAll(/<script\b([^>]*)>(.*?)<\/script>/gs)];

test('V55.7 utiliza referencia sem dados e conserva scripts dos fluxos por perfil', () => {
  assert.match(reference, /V55\.7/);
  const parts = scripts(reference);
  assert.equal(parts.length, 8);
  const raw = parts.filter(([, attrs]) => /\bid="data"/.test(attrs));
  assert.equal(raw.length, 1);
  const payload = JSON.parse(raw[0][2]);
  assert.deepEqual(payload.rows, []);
  assert.deepEqual(payload.sites, []);
  assert.deepEqual(payload.staff, []);
  assert.doesNotMatch(reference, /"rows":\[\{/);
  assert.doesNotMatch(reference, /M-2337/);
  assert.match(reference, /sgm-v557-js/);
  for (const [, attrs, source] of parts) {
    if (/\btype="application\/json"/.test(attrs)) continue;
    assert.doesNotThrow(() => new Script(source));
  }
});

test('V55.7 recebe apenas dados apos autenticacao, escapa marcacao e identifica perfil', () => {
  const hostile = '</script><img src="ficticio">';
  const html = documentoV55(
    reference, { refdate: '2026-11-09', rows: [{ desc: hostile }] }, 'secretaria_os',
  );
  const parts = scripts(html);
  assert.equal(parts.length, 8);
  const injected = parts.find(([, attrs]) => /\bid="data"/.test(attrs));
  assert.ok(injected);
  const data = JSON.parse(injected[2]);
  assert.equal(data.rows[0].desc, hostile);
  assert.equal(data.integration.role, 'Secretaria de OS');
  assert.equal(data.integration.cutoffs['24'], '2024-11-09');
  assert.doesNotMatch(injected[2], /</);
  assert.match(html, /Content-Security-Policy/);
});

test('V55.7 recusa base vazia ou perfil desconhecido', () => {
  assert.throws(() => documentoV55(reference, { rows: [] }, 'gestor'), /base autorizada/);
  assert.throws(() => documentoV55(reference, { rows: [{}] }, 'anon'), /base autorizada/);
});
