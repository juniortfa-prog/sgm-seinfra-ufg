import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const bridge=readFileSync(new URL('../src/sgm_operacao_ponte.mjs',import.meta.url),'utf8');
const html=readFileSync(new URL('../referencia/SGM_V55_14_interface_sem_dados.html',import.meta.url),'utf8');

test('V55.75: antecipação permanece no Kanban e geração ocorre pelo Banco de OS',()=>{
 assert.match(bridge,/function decorarPreprogramacao\(\)\s*\{\s*\/\/ A geração em lote e a antecipação do horizonte pertencem ao Kanban\.\s*if \(tab !== 22\) return;/);
 assert.match(bridge,/if \(pendente \|\| tab !== 22 \|\| sgmPlanoInicio\) return/);
 assert.match(bridge,/function bancoSelecionarFiltradas\(\)/);
});
test('V55.74: horizonte permite selecionar até quatro semanas',()=>{
 assert.match(bridge,/for \(let i = 1; i <= 4; i\+\+\)/);
 assert.match(bridge,/sgmPlanoSemanas = Math\.min\(4,/);
});
test('V55.74: filtros ativos ficam identificados e abertos automaticamente',()=>{
 assert.match(html,/if\(active\)v52FiltersOpen=true/);
 assert.match(html,/Restringindo a base:/);
 assert.match(html,/#filters\.v52-collapsed #v52FilterState/);
});

test('Resultados: todos os perfis consultam a visão geral e filtros são locais à página',()=>{
 assert.match(html,/function v42CanTab\(t\).*?return t===11\|\|/s);
 assert.match(html,/const useFilters=tab===11/);
 assert.match(html,/Esta visão considera todas as equipes, oficinas e localidades, sem restrição pelo perfil de acesso/);
 assert.match(html,/Os filtros acima são individuais: alteram somente o que você visualiza nesta página de Resultados/);
});
