import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { injetarPonteV557 } from '../src/sgm_piloto_ponte_v557.mjs';

const origem = 'http://127.0.0.1:5173';
const canal = '01234567-89ab-4cde-a012-3456789abcde';

test('regressao 3D.5.1: nao injetar no fechamento HTML de um relatorio embutido', () => {
  const doc = `<!doctype html><html><head></head><body>
  <div id="content"></div>
  <script id="data" type="application/json">{"rows":[]}</script>
  <script>const htmlRelatorio = '<body>relatorio</body></html>'; window.ok = true;</script>
  </body></html>`;
  const pronto = injetarPonteV557(doc,origem,canal);
  const fimCorpo = doc.lastIndexOf('</body>');
  assert.ok(pronto.startsWith(doc.slice(0, fimCorpo)), 'codigo-fonte original deve permanecer intacto');
  assert.ok(pronto.indexOf('id="sgm-piloto-ponte-v557"') > doc.indexOf('window.ok = true'));
  assert.match(pronto, /const htmlRelatorio = '<body>relatorio<\/body><\/html>'/);
  assert.equal((pronto.match(/id="sgm-piloto-ponte-v557"/g) ?? []).length,1);
  assert.match(pronto, /<\/body><\/html>$/);
});

test('regressao 3D.5.1: modelo V55.7 integral preserva todos os textos de impressao', () => {
  const referencia = readFileSync(new URL('../referencia/SGM_V55_7_interface_sem_dados.html',import.meta.url),'utf8');
  assert.ok(referencia.split('</body>').length >= 3, 'o teste requer template com fechamento embutido');
  const pronto = injetarPonteV557(referencia,origem,canal);
  const posicaoFinal = referencia.lastIndexOf('</body>');
  assert.equal(pronto.slice(0,posicaoFinal),referencia.slice(0,posicaoFinal));
  assert.ok(pronto.indexOf('id="sgm-piloto-ponte-v557"') > posicaoFinal);
  assert.equal((pronto.match(/id="sgm-piloto-ponte-v557"/g) ?? []).length,1);
  assert.ok(pronto.endsWith('</body></html>'));
});
