import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { injetarPonteV557, TABS_PROGRAMACAO } from '../src/sgm_piloto_ponte_v557.mjs';

const canal = '01234567-89ab-4cde-a012-3456789abcde';
const origem = 'http://127.0.0.1:5173';
const codigo = readFileSync(new URL('../src/sgm_piloto_ponte_v557.mjs', import.meta.url), 'utf8');

// Os testes validam somente a ponte local; a autorizacao real pertence ao PostgreSQL.
test('3D.6: preserva o HTML anterior e injeta a ponte ao final do body', () => {
  const html = '<!doctype html><html><head></head><body><div id="content"></div>'+
    '<script id="data" type="application/json">{"rows":[]}</script>'+
    '<script>const texto="</body> nao e o fechamento";</script></body></html>';
  const resultado = injetarPonteV557(html, origem, canal);
  assert.ok(resultado.startsWith(html.slice(0, html.lastIndexOf('</body>'))));
  assert.equal((resultado.match(/id="sgm-piloto-ponte-v557"/g) ?? []).length, 1);
  assert.ok(resultado.endsWith('</body></html>'));
  assert.doesNotMatch(resultado, /id="sgm-piloto-v557"/);
  assert.deepEqual(TABS_PROGRAMACAO, { kanban: 22, agenda: 17, calendario: 12 });
});

test('3D.6: o calendario le somente rotas RPC, inclusive roteiro vazio', () => {
  assert.match(codigo, /getMonthSchedule\s*=\s*a\s*=>/);
  assert.match(codigo, /for\s*\(const roteiro of x\.routes\)/);
  assert.match(codigo, /routePlans\.set\(route\.id,thisRoutePlans\)/);
  assert.match(codigo, /interventions:\[\],expected:\[\],completed:\[\]/);
  assert.doesNotMatch(codigo, /originalGetMonthSchedule/);
  assert.match(codigo, /supportAllocationForDay\s*=\s*\(\)\s*=>\s*\[\]/);
});

test('3D.6: apelidos demonstrativos sao apenas rotulos, sem mudar ID de banco', () => {
  assert.match(codigo, /OT teste/);
  assert.match(codigo, /Roteiro teste/);
  assert.match(codigo, /createTreeWalker\(raiz,NodeFilter\.SHOW_TEXT\)/);
  assert.match(codigo, /for \(const field of \['title','aria-label'\]\)/);
  assert.match(codigo, /rotulosDeTeste\.clear\(\)/);
  assert.doesNotMatch(codigo, /row\.id\s*=\s*['"]OT teste/);
});

test('3D.6: comunica estado de homologacao, sem conceder escrita a gestor', () => {
  assert.match(codigo, /Homologação local: edição indisponível para todos os perfis/);
  assert.match(codigo, /persistState\s*=\s*\(\)\s*=>\s*\{\}/);
  assert.match(codigo, /v42Mode\s*=\s*\(\)\s*=>\s*'read'/);
  assert.match(codigo, /event\.origin!==origemConfiavel/);
  assert.match(codigo, /event\.source!==window\.parent/);
  assert.doesNotMatch(codigo, /sb_secret_|service_role|whjvmlcdomtmmgdzdheu|db push/);
});

test('3D.6: preserva renderizacoes nativas, sem segunda agenda ou calendario', () => {
  assert.match(codigo, /v42State\.routes = x\.routes/);
  assert.match(codigo, /sdiRecords = x\.records/);
  assert.match(codigo, /anotarDiasNoCalendario/);
  assert.doesNotMatch(codigo, /replaceChildren\(construirKanban|replaceChildren\(construirCalendario/);
});
