import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {criarRotulosDeTesteEstaveis, injetarPonteV557} from '../src/sgm_piloto_ponte_v557.mjs';

const id=(n)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const dados=()=>[
  {id:id(15),ot:[{work_order_id:id(101)},{work_order_id:id(103)}]},
  {id:id(12),ot:[{work_order_id:id(102)}]},
  {id:id(19),ot:[]},
];
test('3D.7.1: os mesmos UUID recebem rotulos iguais apos mudar dia e ordem',()=>{
  const original=criarRotulosDeTesteEstaveis(dados());
  const movido=dados();
  movido[2].ot=[movido[0].ot.shift()];
  movido.reverse();
  const seguinte=criarRotulosDeTesteEstaveis(movido);
  assert.deepEqual([...seguinte].sort(),[...original].sort());
  assert.equal(original.get(id(101)),'OT teste 01');
  assert.equal(seguinte.get(id(101)),'OT teste 01');
  assert.equal(seguinte.get(id(102)),'OT teste 02');
  assert.equal(seguinte.get(id(103)),'OT teste 03');
  assert.equal(seguinte.get(id(12)),'Roteiro teste 01');
  assert.equal(seguinte.get(id(15)),'Roteiro teste 02');
});
test('3D.7.1: impede rotulos ambíguos por UUID repetido',()=>{
  const errado=dados(); errado[0].ot.push({work_order_id:id(102)});
  assert.throws(()=>criarRotulosDeTesteEstaveis(errado),/repetidos/);
  assert.throws(()=>criarRotulosDeTesteEstaveis([{id:id(1),ot:[{work_order_id:'invalido'}]}]),/UUID/);
});
test('3D.7.1: rotulos sao transmitidos a ponte do iframe, nao alteram IDs RPC',()=>{
  const src=readFileSync(new URL('../src/sgm_piloto_ponte_v557.mjs',import.meta.url),'utf8');
  const template='<html><head></head><body><div id="content"></div><script id="data">{"rows":[]}</script></body></html>';
  const rendered=injetarPonteV557(template,'http://127.0.0.1:5173',id(50));
  assert.match(rendered,/const criarRotulosDeTesteEstaveis=/);
  assert.match(rendered,/rotulosDeTeste\.clear\(\)/);
  assert.match(src,/criarRotulosDeTesteEstaveis\(modelo\.kanban\)/);
  assert.match(src,/const id=card\.dataset\.v545Card/);
  assert.match(src,/workOrderId:ot/);
  assert.doesNotMatch(src,/service_role|sb_secret_|whjvmlcdomtmmgdzdheu/);
});
