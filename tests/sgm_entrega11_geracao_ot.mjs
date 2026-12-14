// Entrega 11: validação isolada da pré-geração de OT. Não grava no PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { montarPropostasOT } from '../src/sgm_operacao_ponte.mjs';

const job=(osIds, dia='2026-12-14')=>({dia,team:'Equipe 1',office:'Elétrica',building:'Centro de Aulas',osIds});
const opts={dias:['2026-12-14'],inicio:'2026-12-14',hoje:'2026-12-13',usadas:[]};
test('mesma OS repetida na pré-programação gera um só vínculo',()=>{
  const r=montarPropostasOT([job(['OS-01','OS-01','OS-02'])],opts);
  assert.deepEqual(r.flatMap(x=>x.os_ids),['OS-01','OS-02']);
});
test('mesma OS em trabalhos diferentes não gera duplicidade',()=>{
  const r=montarPropostasOT([job(['OS-01']),job(['OS-01','OS-02'])],opts);
  assert.deepEqual(r.flatMap(x=>x.os_ids),['OS-01','OS-02']);
});
test('OS já utilizada é excluída',()=>{
  const r=montarPropostasOT([job(['OS-01','OS-02'])],{...opts,usadas:['OS-01']});
  assert.deepEqual(r.flatMap(x=>x.os_ids),['OS-02']);
});
test('máximo inválido não causa loop infinito e limita a 100 OS',()=>{
  const ids=Array.from({length:201},(_,i)=>'OS-'+i);
  const r=montarPropostasOT([job(ids)],{...opts,maxOS:0});
  assert.deepEqual(r.map(x=>x.os_ids.length),[100,100,1]);
});
test('data anterior ao início do serviço não é programada',()=>{
  assert.deepEqual(montarPropostasOT([job(['OS-01'],'2026-12-13')],opts),[]);
});
