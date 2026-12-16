import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('V55.96 Finalizar OT: qualquer OT aberta pode ser marcada; banco libera só dentro do lote', () => {
  const s = readFileSync(new URL('../src/sgm_operacao_ponte.mjs', import.meta.url), 'utf8');
  assert.match(s, /const apta=!concluida&&!cancelada&&abertas>0;/);
  assert.match(s, /#sgmConcluir \[data-sgmc-search\]\{height:38px!important/);
  const m = readFileSync(new URL('../supabase/migrations/20261216120000_sgm_v5596_finalizar_ot_liberado.sql', import.meta.url), 'utf8');
  assert.match(m, /IF v_role IS NULL OR v_role = 'acompanhamento' THEN/);
  assert.match(m, /PERFORM set_config\('sgm\.conclusao_livre', to_char\(transaction_timestamp\(\), 'YYYYMMDDHH24MISSUS'\), true\);/);
  assert.match(m, /PERFORM set_config\('sgm\.conclusao_livre', '', true\);/);
  assert.equal((m.match(/IF NOT sgm_internal\.conclusao_livre\(\) AND/g) || []).length, 8);
});
