import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { injetarAdministracaoProtegidaV557 } from '../src/sgm_admin_operacional_local.mjs';

const origem='http://127.0.0.1:5173';
const canal='11111111-2222-4333-8444-555555555555';
const html=readFileSync(new URL('../referencia/SGM_V55_7_interface_sem_dados.html',import.meta.url),'utf8');

test('3D19.1: injeta apenas no fechamento final do HTML V55.7',()=>{
  const ocorrencias=[...html.matchAll(/<\/body>/gi)];
  assert.ok(ocorrencias.length>1,'HTML legado deve conter fechamentos de impressoes internas');
  const final=html.lastIndexOf('</body>');
  assert.ok(final>0);
  const saida=injetarAdministracaoProtegidaV557(html,origem,canal,'gestor');
  assert.equal(saida.slice(0,final),html.slice(0,final));
  assert.ok(saida.slice(final).startsWith('<script id="sgm-admin-operacional-protegido">'));
  assert.ok(saida.endsWith('</body></html>'));
  assert.equal((saida.match(/id="sgm-admin-operacional-protegido"/g)||[]).length,1);
});

test('3D19.1: nao altera strings de impressao com body/html internos',()=>{
  const codigo='<html><body><script>const impressao="</body></html>";</script><div id="content"></div></body></html>';
  const saida=injetarAdministracaoProtegidaV557(codigo,origem,canal,'gestor');
  assert.ok(saida.startsWith(codigo.slice(0,codigo.lastIndexOf('</body>'))));
  assert.match(saida,/const impressao="<\/body><\/html>";/);
});

test('3D19.1: recusa HTML incompleto em vez de corromper documento',()=>{
  assert.throws(()=>injetarAdministracaoProtegidaV557('<html><body>parcial</body>',origem,canal,'gestor'),/Fechamento HTML/);
});
