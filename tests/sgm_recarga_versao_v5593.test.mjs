import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('V55.93: aba aberta antes da publicação recarrega sozinha uma vez', () => {
  const s = readFileSync(new URL('../src/sgm_operacao.mjs', import.meta.url), 'utf8');
  assert.match(s, /await importarInterface\(\)/);
  assert.match(s, /vite:preloadError/);
  assert.match(s, /Date\.now\(\) - ultima < 60000/);
  const re = /dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;
  assert.ok(re.test('Failed to fetch dynamically imported module: https://x/assets/a.js'));
  assert.ok(re.test('Importing a module script failed.'));
});
