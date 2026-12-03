// Atualiza os testes do piloto original: o estado deve ser apresentado nos
// componentes Nativos V55.7, sem recriar outra UI de Kanban/Agenda/Calendario.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { baseFicticiaV557, CODIGO_CAMPANHA_DEMO } from '../src/sgm_piloto_base_v557.mjs';
import { injetarPonteV557, TABS_PROGRAMACAO } from '../src/sgm_piloto_ponte_v557.mjs';

const canal='01234567-89ab-4cde-a012-3456789abcde';

test('base isolada possui quatro OS fictícias sem origem institucional',()=>{
  const base=baseFicticiaV557();
  assert.equal(base.rows.length,4);
  assert.deepEqual(base.rows.map(r=>r.id),['OS-DEMO-001','OS-DEMO-002','OS-DEMO-003','OS-DEMO-004']);
  assert.ok(base.rows.every(r=>r.archive.length===0&&r.building.includes('fictício')));
  assert.equal(CODIGO_CAMPANHA_DEMO,'sgm-homologacao-ficticia-v557');
  assert.ok(!JSON.stringify(base).includes('3366'));
});

test('ponte usa menus originais sem criar painéis alternativos',()=>{
  const html='<html><body><div id="nav"></div><div id="content"></div><script id="data" type="application/json">{"rows":[]}</script></body></html>';
  const out=injetarPonteV557(html,'http://127.0.0.1:5173',canal);
  assert.match(out,/<div id="nav"><\/div>/);
  assert.match(out,/id="sgm-piloto-visual-v557"/);
  assert.match(out,/SGM_PILOTO_PROGRAMACAO_V557/);
  assert.match(out,/event.source!==window.parent/);
  assert.match(out,/event.origin!==origemConfiavel/);
  assert.match(out,/v42State.routes = x.routes/);
  assert.doesNotMatch(out,/id="sgm-piloto-v557"/);
  assert.equal((out.match(/<\/body>/g)||[]).length,1);
  assert.deepEqual(TABS_PROGRAMACAO,{kanban:22,agenda:17,calendario:12});
});

test('ponte rejeita documento incorreto e origem não local',()=>{
  assert.throws(()=>injetarPonteV557('<html></html>','http://127.0.0.1:5173',canal));
  const html='<body><div id="content"></div><script id="data"></script></body>';
  assert.throws(()=>injetarPonteV557(html,'https://supabase.co',canal));
  assert.throws(()=>injetarPonteV557(html,'http://127.0.0.1:5173','1234'));
});

test('piloto local não acessa cliente ou dados institucionais',()=>{
  const source=readFileSync(new URL('../src/sgm_piloto_original_v557.mjs',import.meta.url),'utf8');
  assert.match(source,/http:\/\/127\.0\.0\.1:54321/);
  assert.match(source,/VITE_SGM_HOMOLOGACAO_LOCAL_KEY/);
  assert.doesNotMatch(source,/whjvmlcdomtmmgdzdheu|VITE_SGM_SUPABASE_PUBLISHABLE_KEY|service_role|sb_secret_/);
  assert.doesNotMatch(source,/\.rpc\('sgm_criar_ot'|\.rpc\('sgm_posicionar_ot'/);
  assert.match(source,/referencia\/SGM_V55_14_interface_sem_dados\.html\?raw/);
});
