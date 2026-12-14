import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bridge=readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url),'utf8');

test('Resultados usa seu próprio cabeçalho e oculta faixa/filtros somente nessa aba',()=>{
  assert.match(bridge,/body\.sgm-resultados-sem-duplicacao \.executive-strip/);
  assert.match(bridge,/body\.sgm-resultados-sem-duplicacao #filters/);
  assert.match(bridge,/classList\.toggle\('sgm-resultados-sem-duplicacao', tab === 11\)/);
  assert.match(bridge,/hero\.className = 'sgmr-hero'/);
  assert.match(bridge,/<h2>Resultados da manutenção<\/h2>/);
});
