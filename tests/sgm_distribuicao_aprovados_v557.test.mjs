import test from 'node:test';
import assert from 'node:assert/strict';
import { selecionarRoteirosAprovados, htmlRoteirosDia } from '../src/sgm_piloto_impressao_local.mjs';
const rota = (id, dia, revisao, equipe='Equipe 1', oficina='Elétrica') => ({
  id, dia, revisao, equipe, oficina,
  ot:[{ work_order_id: `ot-${id}`, title:'Inspeção elétrica',location_label:'Centro de Aulas — prédio fictício',os_count:2 }],
});
const modelo = {kanban:[rota('r1','2026-12-01','aprovado'),rota('r2','2026-12-01','rascunho'),rota('r3','2026-12-02','aprovado'),rota('r4','2026-12-01','revisar','Equipe 2','Hidráulica')]};
test('somente roteiros aprovados da data selecionada',()=>{
  assert.deepEqual(selecionarRoteirosAprovados(modelo,'2026-12-01').map(x=>x.id),['r1']);
});
test('contagem e rotulo da distribuicao',()=>{
  const html=htmlRoteirosDia(modelo,'2026-12-01','Supervisor');
  assert.match(html,/Roteiros aprovados:<\/b> 1/);
  assert.match(html,/<b>OT:<\/b> 1/);
  assert.match(html,/<b>OS vinculadas:<\/b> 2/);
  assert.match(html,/Inspeção elétrica/);
});
test('nao inclui roteiro pendente, mesmo quando presente na consulta',()=>{
  const html=htmlRoteirosDia(modelo,'2026-12-01','Supervisor');
  assert.doesNotMatch(html,/ot-r2|ot-r4/);
});
test('roteiro de outra data nao e incluido',()=>{
  const html=htmlRoteirosDia(modelo,'2026-12-02','Gestor');
  assert.match(html,/ot-r3/); assert.doesNotMatch(html,/ot-r1/);
});
test('data sem aprovados nao gera liberacao',()=>{
  assert.throws(()=>htmlRoteirosDia(modelo,'2026-12-03','Gestor'),/Não há roteiros aprovados/);
});
test('escapa texto nao confiavel',()=>{
  const estranho={kanban:[{...rota('a','2026-12-01','aprovado'),ot:[{
    work_order_id:'<script>alert(1)</script>',title:'<img src=x onerror=alert(1)>',
    location_label:'A & B',os_count:1,
  }]}]};
  const html=htmlRoteirosDia(estranho,'2026-12-01','<img>');
  assert.doesNotMatch(html,/<script>alert|<img src=x|<img>/);
  assert.match(html,/&lt;img/);assert.match(html,/A &amp; B/);
});
test('rejeita duplicidade e conteudo de rota inconsistente',()=>{
  const ruim={kanban:[rota('r1','2026-12-01','aprovado'),rota('r1','2026-12-01','aprovado')]};
  assert.throws(()=>selecionarRoteirosAprovados(ruim,'2026-12-01'),/inconsistente/);
});
test('dados sem perfil ou data invalida sao recusados',()=>{
  assert.throws(()=>htmlRoteirosDia(modelo,'amanha','Gestor'));
  assert.throws(()=>htmlRoteirosDia(modelo,'2026-12-01',''));
});
