import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTAS_TESTE, validarContaPiloto, restringirBaseFicticia } from '../src/sgm_piloto_escopo_local.mjs';
import { htmlRoteirosDia } from '../src/sgm_piloto_impressao_local.mjs';
import { criarRotulosDeTesteEstaveis } from '../src/sgm_piloto_ponte_v557.mjs';
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const rows=[
 {id:'a',team:'Equipe 1',office:'Elétrica',building:'Centro de Aulas — prédio fictício',site:'Colemar'},
 {id:'b',team:'Equipe 1',office:'Elétrica',building:'Centro de Aulas — prédio fictício',site:'Colemar'},
 {id:'c',team:'Equipe 1',office:'Elétrica',building:'Casa de Estudantes — prédio fictício',site:'Colemar'},
 {id:'d',team:'Equipe 2',office:'Hidráulica',building:'Bloco de Aulas — prédio fictício',site:'Samambaia'},
];
const base={rows,sites:[{site:'Colemar',team:'Equipe 1'},{site:'Samambaia',team:'Equipe 2'}],staff:[{team:'Equipe 1',role:'X'}],raw:4,reqoffice:4};
const e1=[
 {id:uuid(5),dia:'2026-12-01',equipe:'Equipe 1',oficina:'Eletrica',revisao:'rascunho',ot:[{work_order_id:uuid(100),title:'Casa',os_count:1,team:'Equipe 1',office:'Eletrica',location_label:rows[2].building,revision:2}]},
 {id:uuid(1),dia:'2026-12-02',equipe:'Equipe 1',oficina:'Eletrica',revisao:'rascunho',ot:[{work_order_id:uuid(200),title:'Centro',os_count:2,team:'Equipe 1',office:'Eletrica',location_label:rows[0].building,revision:3}]},
];
const e2={id:uuid(9),dia:'2026-12-01',equipe:'Equipe 2',oficina:'Hidraulica',revisao:'rascunho',ot:[{work_order_id:uuid(300),title:'Bloco',os_count:1,team:'Equipe 2',office:'Hidraulica',location_label:rows[3].building,revision:1}]};
const m=kanban=>({kanban,agenda:[],calendario:[],periodo:['2026-11-30','2026-12-07'],rotaTotal:kanban.length,otTotal:kanban.reduce((n,r)=>n+r.ot.length,0)});
test('somente contas fictícias autorizadas e com o perfil obtido do banco',()=>{
 assert.deepEqual(Object.keys(CONTAS_TESTE).sort(),['sgm-encarregado@example.test','sgm-piloto@example.test',
   'sgm-secretaria@example.test','sgm-supervisor@example.test']);
 assert.equal(validarContaPiloto('SGM-SUPERVISOR@example.test','supervisor'),'sgm-supervisor@example.test');
 assert.throws(()=>validarContaPiloto('sgm-supervisor@example.test','gestor'),/perfil/);
 assert.throws(()=>validarContaPiloto('real@ufg.br','gestor'),/perfil/);
});
test('3D9B: gestor recebe 4 OS ficticias, supervisor recebe apenas 3',()=>{
 const gestor=restringirBaseFicticia(base,m([...e1,e2]),'gestor');
 const supervisor=restringirBaseFicticia(base,m(e1),'supervisor');
 const enc=restringirBaseFicticia(base,m(e1),'encarregado');
 assert.equal(gestor.rows.length,4);assert.equal(supervisor.rows.length,3);
 assert.equal(enc.rows.length,3);assert.deepEqual(supervisor.rows.map(r=>r.id),['c','a','b']);
 assert.equal(supervisor.sites.length,1); assert.equal(supervisor.staff.length,0);
 assert.equal(base.rows.length,4); // original nao foi alterada
});
test('3D9B: bloqueia vazamento da Equipe 2 a supervisor e falta de reconciliacao',()=>{
 assert.throws(()=>restringirBaseFicticia(base,m([...e1,e2]),'supervisor'),/incompatível/);
 const errado=structuredClone(e1); errado[0].ot[0].os_count=2;
 assert.throws(()=>restringirBaseFicticia(base,m(errado),'supervisor'),/reconciliar/);
 assert.throws(()=>restringirBaseFicticia(base,m([]),'supervisor'),/Nenhum roteiro/);
});
test('3D9B: apelidos demonstrativos nao mudam com escopo e posicao',()=>{
 const gestor=criarRotulosDeTesteEstaveis([...e1,e2]);
 const supervisor=criarRotulosDeTesteEstaveis(e1);
 assert.equal(gestor.get(uuid(200)),'OT teste 03');
 assert.equal(supervisor.get(uuid(200)),'OT teste 03');
 assert.equal(supervisor.get(uuid(100)),'OT teste 02');
 assert.equal(supervisor.get(uuid(1)),'Roteiro teste 02');
});
test('3D9B atualizado na 3D11A: so imprime roteiro aprovado do escopo sem executar HTML',()=>{
 const aprovadas=structuredClone(e1); aprovadas[0].revisao='aprovado';
 const html=htmlRoteirosDia(m(aprovadas),'2026-12-01','Supervisor');
 assert.match(html,/HOMOLOGAÇÃO LOCAL/);
 assert.match(html,/Equipe 1/);assert.doesNotMatch(html,/Equipe 2/);
 assert.match(html,/window.print/);
 assert.doesNotMatch(html,/ot-999999/);
 assert.throws(()=>htmlRoteirosDia(m(e1),'2026-12-01','Supervisor'),/Não há roteiros aprovados/);
 const ataque=structuredClone(aprovadas); ataque[0].ot[0].title='<script>alert(1)</script>';
 const saida=htmlRoteirosDia(m(ataque),'2026-12-01','Supervisor');
 assert.doesNotMatch(saida,/<script>alert/);assert.match(saida,/&lt;script&gt;/);
});
test('3D9B: interface usa URL local, iframe sandbox e nao concede acesso via seletor',()=>{
 const code=readFileSync(new URL('../src/sgm_piloto_original_v557.mjs',import.meta.url),'utf8');
 const html=readFileSync(new URL('../homologacao-v557/index.html',import.meta.url),'utf8');
 assert.match(code,/validarContaPiloto\(email,perfil.data.role\)/);
 assert.match(code,/restringirBaseFicticia\(baseFicticiaV557\(\),model,perfilAtivo\)/);
 assert.match(code,/signInWithPassword\(\{email,password:senha\}\)/);
 assert.match(code,/iframe.setAttribute\('sandbox','allow-scripts'\)/);
 assert.match(code,/http:\/\/127.0.0.1:54321/);
 assert.match(html,/<select id="email"/);
 assert.doesNotMatch(code+html,/sb_secret_|service_role|whjvmlcdomtmmgdzdheu/);
});
