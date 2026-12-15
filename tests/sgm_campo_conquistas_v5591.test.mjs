import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { textosConquistas } from '../src/sgm_campo_conquistas.mjs';

const ler = c => readFileSync(new URL(c, import.meta.url), 'utf8');

test('V55.91 cartão de concluídas: equipe e oficina da pessoa e comparação com a semana passada', () => {
  const t = textosConquistas({ concluidas: 213, total: 2198, semana_atual: 19, semana_passada: 22,
    escopos: [{ equipe: 'Equipe 1', oficina: 'Elétrica', concluidas: 41, equipe_concluidas: 112 }] });
  assert.equal(t.total, '213'); assert.equal(t.semana, '19');
  assert.deepEqual(t.segundo, { numero: '112', rotulo: 'Equipe 1 · Elétrica: 41' });
  assert.equal(t.meta, 'Semana passada: 22 · faltam 3 para igualar'); assert.equal(t.barra, 86);
  const sup = textosConquistas({ concluidas: 5, total: 10, semana_atual: 7, semana_passada: 4, escopos: [] });
  assert.equal(sup.meta, 'Semana passada: 4 · já superamos!'); assert.equal(sup.barra, 100);
  assert.deepEqual(sup.segundo, { numero: '50%', rotulo: 'do passivo resolvido' });
});

test('V55.91 tela de campo mostra o cartão e o banco só devolve contagens', () => {
  assert.match(ler('../campo/index.html'), /id="conquistas"/);
  assert.match(ler('../src/sgm_campo.mjs'), /mostrarConquistas\(\$\('conquistas'\)/);
  const mig = ler('../supabase/migrations/20261215200000_sgm_v5591_campo_conquistas.sql');
  assert.match(mig, /FUNCTION sgm_internal\.campo_conquistas\(p_campaign_code text\)/);
  assert.ok(!/motivo'|original_os->>'desc'|full_name/.test(mig));
  assert.ok(!/GRANT (SELECT|INSERT|UPDATE|DELETE)/.test(mig));
});
