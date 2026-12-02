import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {injetarPonteV557, TABS_PROGRAMACAO} from '../src/sgm_piloto_ponte_v557.mjs';
const origin='http://127.0.0.1:5173';
const channel='01234567-89ab-4cde-a012-3456789abcde';

test('3D.5.2: os modulos nativos substituem os painéis alternativos',()=>{
  const doc='<!doctype html><html><head></head><body><div id="nav"></div><div id="content"></div>'+
    '<script id="data" type="application/json">{"rows":[]}</script>'+
    '<script>const impressao="<body>Imprimir</body></html>";</script></body></html>';
  const html=injetarPonteV557(doc,origin,channel);
  assert.equal(html.slice(0,doc.lastIndexOf('</body>')),doc.slice(0,doc.lastIndexOf('</body>')));
  assert.match(html,/id="sgm-piloto-ponte-v557"/);
  assert.doesNotMatch(html,/id="sgm-piloto-v557"/);
  assert.match(html,/sdiRecords = x.records/);
  assert.match(html,/v42State.routes = x.routes/);
  assert.match(html,/supportAllocationForDay = \(\) => \[\]/);
  assert.match(html,/getMonthSchedule = a =>/);
  assert.doesNotMatch(html,/replaceChildren\(construirKanban|replaceChildren\(construirCalendario|monthGridSection\s*=|sgm-piloto-colunas/);
  assert.match(html,/<\/body><\/html>$/);
  assert.deepEqual(TABS_PROGRAMACAO,{kanban:22,agenda:17,calendario:12});
});

test('3D.5.2: contrato local e nao persistente, origem e canal obrigatorios',()=>{
  const source=readFileSync(new URL('../src/sgm_piloto_ponte_v557.mjs',import.meta.url),'utf8');
  assert.match(source,/event.source!==window.parent/);
  assert.match(source,/event.origin!==origemConfiavel/);
  assert.match(source,/canalEsperado/);
  assert.match(source,/v42Mode = \(\) => 'read'/);
  assert.match(source,/persistState = \(\) => \{\}/);
  assert.doesNotMatch(source,/sb_secret_|service_role|whjvmlcdomtmmgdzdheu|db reset|db push/);
  assert.throws(()=>injetarPonteV557('<div></div>',origin,channel));
  const shell='<html><head></head><body><div id="content"></div><script id="data"></script></body></html>';
  assert.throws(()=>injetarPonteV557(shell,'https://supabase.co',channel));
  assert.throws(()=>injetarPonteV557(shell,origin,'canal-curto'));
});

test('3D.5.2: carrega referência integral V55.7 sem modificar o conteúdo anterior',()=>{
  const referencia=readFileSync(new URL('../referencia/SGM_V55_7_interface_sem_dados.html',import.meta.url),'utf8');
  const injected=injetarPonteV557(referencia,origin,channel);
  assert.equal(injected.slice(0,referencia.lastIndexOf('</body>')),referencia.slice(0,referencia.lastIndexOf('</body>')));
  assert.equal((injected.match(/id="sgm-piloto-ponte-v557"/g)||[]).length,1);
  assert.ok(injected.includes('Kanban operacional'));
});
