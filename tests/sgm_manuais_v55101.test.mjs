import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('V55.101 Manuais: fluxos rápidos e manual geral atualizados e sempre visíveis', () => {
  const s = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url), 'utf8');
  assert.match(s, /function mnuManualView\(\)/);
  // V55.102: o manual original (com prints) continua e a atualização entra no final.
  assert.match(s, /content\.insertAdjacentHTML\('beforeend',mnuManualView\(\)\);/);
  assert.match(s, /\[data-manual-zoom\]/);
  assert.match(s, /\[data-sgmm-zoom\]/);
  for (const t of ['6. Finalizar OT', '8. Consultar e gerar PDF', 'Ver como:', 'As OS não marcadas voltam para o Banco de OS']) assert.ok(s.includes(t), t);
  assert.ok(!s.includes('Reabertura de OT concluída ainda depende de novo fluxo auditado'));
  const ref = readFileSync(new URL('../referencia/SGM_V55_14_interface_sem_dados.html', import.meta.url), 'utf8');
  assert.match(ref, /<script id="sgm-manual-prints" type="application\/json">/);
  assert.match(ref, /PAGINAS_DE_DOCUMENTACAO=new Set\(\[16,19,21,30\]\)/);
});
