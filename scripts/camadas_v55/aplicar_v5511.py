import re,sys
src,dst=sys.argv[1],sys.argv[2]
s=open(src,encoding='utf-8').read()
m=re.search(r'<script id="data"[^>]*>',s); e=s.find('</script>',m.end())
head,data,tail=s[:m.end()],s[m.end():e],s[e:]
def rep(txt,old,new,where):
    pat=re.compile(r'\s+'.join(re.escape(w) for w in old.split()))
    ms=list(pat.finditer(txt)); assert len(ms)==1,(where,len(ms))
    a,b=ms[0].span(); return txt[:a]+new+txt[b:]
head=rep(head,"Sistema de Gestão da Manutenção · V55.10</title>","Sistema de Gestão da Manutenção · V55.11</title>",'title')
tail=rep(tail,"Versão 55.10 · registros","Versão 55.11 · registros",'rodape')
patch=r'''<style id="sgm-v5511-operacao">
/* V55.11 — painel de motivos e lembrete de backup */
#sgmMotivos{border-left:4px solid #c9821b}
#sgmMotivos .sgm-m-topo{display:flex;flex-wrap:wrap;gap:10px 18px;align-items:baseline;justify-content:space-between}
#sgmMotivos .sgm-m-topo h2{margin:4px 0 0}
#sgmMotivos .sgm-m-resumo{font-size:13px;color:#3f5b6e}
#sgmMotivos .sgm-m-resumo b{color:#0b2545}
#sgmMotivos .sgm-m-barra{display:flex;height:12px;border-radius:99px;overflow:hidden;background:#e8eef3;margin:12px 0 14px}
#sgmMotivos .sgm-m-barra span{display:block;height:100%}
#sgmMotivos .sgm-m-grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
#sgmMotivos .sgm-m-item{display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:center;text-align:left;background:#fff;border:1px solid #d9e3ea;border-radius:10px;padding:10px 12px;cursor:pointer;font:inherit;color:#17354f}
#sgmMotivos .sgm-m-item:hover{border-color:#8fb6d1;background:#f6fafd}
#sgmMotivos .sgm-m-item i{width:10px;height:10px;border-radius:50%;display:block}
#sgmMotivos .sgm-m-item strong{font-size:20px;color:#0b2545}
#sgmMotivos .sgm-m-item small{display:block;font-size:11px;color:#5d7486;margin-top:2px}
#sgmMotivos .sgm-m-acao{margin-top:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:12px;color:#7a4a06;background:#fff7ea;border:1px solid #f0d6ad;border-radius:8px;padding:9px 12px}
#sgmMotivos .sgm-m-acao button{margin-left:auto}
.sgm-lista table{width:100%;border-collapse:collapse;font-size:13px}
.sgm-lista th,.sgm-lista td{text-align:left;padding:7px 8px;border-bottom:1px solid #e3eaf0;vertical-align:top}
.sgm-lista th{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#5d7486}
.sgm-lista .sgm-pag{display:flex;gap:8px;align-items:center;justify-content:flex-end;margin-top:10px;font-size:12px}
#sgmBackupAviso{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin:0 0 12px;padding:10px 14px;border:1px solid #f0c98a;background:#fff8ec;border-radius:10px;color:#6b4206;font-size:13px}
#sgmBackupAviso b{color:#4d2f03}
#sgmBackupAviso .sgm-b-acoes{margin-left:auto;display:flex;gap:8px}
@media print{#sgmMotivos,#sgmBackupAviso{display:none!important}}
</style>
<script id="sgm-v5511-operacao-js">
(function(){
 const LS={get(k){try{return localStorage.getItem(k)}catch(e){return null}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
 /* 1) Capacidade inicial da refrigeração: 7 auxiliares da Equipe 2 (relação de contratação).
    Vale enquanto ninguém editar a capacidade de refrigeração; depois prevalece o valor informado no simulador. */
 const EDITADO='sgm-v5511-cap-refrig-editada';
 function capRefrigPadrao(){
  if(LS.get(EDITADO))return false;
  const c=caps['Equipe 2|Refrigeração'];
  const aux=(D.staff.find(x=>x.team==='Equipe 2'&&x.role==='auxiliar de refrigeracao')||{}).count||0;
  if(c&&c.qty===0&&aux>0){c.qty=aux;return true}
  return false;
 }
 if(capRefrigPadrao()){try{render()}catch(e){}}
 document.addEventListener('change',e=>{const k=e.target&&e.target.dataset&&e.target.dataset.key;if(k&&/\|Refrigeração$/.test(k))LS.set(EDITADO,new Date().toISOString())},true);
 /* 2) Por que não está programável? */
 const CORES=['#c9821b','#d0533a','#7a5cc4','#2f8fb8','#4f9d69','#b8577e','#6b7f8f','#a0812a','#3f6fb0'];
 function base(){return D.rows.filter(r=>r.div==='Predial'&&r.date>=cut()).filter(isOperational).filter(r=>!isClosed(r))}
 function motivos(){
  const ativos=base(),bloq=ativos.filter(r=>!canSchedule(r)),g=new Map();
  for(const r of bloq){const k=blockedReason(r)||'Outro motivo';if(!g.has(k))g.set(k,[]);g.get(k).push(r)}
  const itens=[...g.entries()].sort((a,b)=>b[1].length-a[1].length);
  return {ativos:ativos.length,prontas:ativos.length-bloq.length,bloq:bloq.length,itens};
 }
 const DICA={'Sem capacidade cadastrada':'Informe profissionais da oficina','Aguardando material':'Depende de compra ou entrega','Viagem externa · transporte a agendar':'Planejar viagem ao campus','Destino territorial a confirmar':'Confirmar campus e edifício','Preventiva de refrigeração · etapa posterior':'Adiadas por decisão de gestão','Equipe a definir':'Definir equipe responsável'};
 let ultimo=null;
 function painel(){
  if(typeof tab==='undefined'||tab!==8)return;
  const c=document.getElementById('content');if(!c||c.querySelector('#sgmMotivos'))return;
  const x=motivos();ultimo=x;if(!x.bloq)return;
  const sec=document.createElement('section');sec.className='panel';sec.id='sgmMotivos';
  const semCap=(x.itens.find(([k])=>k==='Sem capacidade cadastrada')||[null,[]])[1];
  const porOficina={};semCap.forEach(r=>{const k=planTeam(r)+' · '+r.office;porOficina[k]=(porOficina[k]||0)+1});
  const listaSemCap=Object.entries(porOficina).sort((a,b)=>b[1]-a[1]).map(([k,n])=>`<b>${esc(k)}</b> (${fmt(n)})`).join(', ');
  sec.innerHTML=`<div class="sgm-m-topo"><div><span class="sectionlabel">GARGALOS DA PROGRAMAÇÃO</span><h2>Por que não está programável?</h2></div>
   <div class="sgm-m-resumo"><b>${fmt(x.prontas)}</b> programáveis · <b>${fmt(x.bloq)}</b> travadas · de <b>${fmt(x.ativos)}</b> pendentes</div></div>
   <div class="sgm-m-barra" aria-hidden="true">${x.itens.map(([k,rs],i)=>`<span title="${esc(k)}: ${fmt(rs.length)}" style="width:${(100*rs.length/x.ativos).toFixed(2)}%;background:${CORES[i%CORES.length]}"></span>`).join('')}<span title="Programáveis: ${fmt(x.prontas)}" style="width:${(100*x.prontas/x.ativos).toFixed(2)}%;background:#cfdde7"></span></div>
   <div class="sgm-m-grade">${x.itens.map(([k,rs],i)=>`<button type="button" class="sgm-m-item" data-sgm-motivo="${i}"><i style="background:${CORES[i%CORES.length]}"></i><span>${esc(k)}<small>${esc(DICA[k]||'Ver OS')}</small></span><strong>${fmt(rs.length)}</strong></button>`).join('')}</div>
   ${semCap.length?`<div class="sgm-m-acao" role="note"><span>Sem capacidade: ${listaSemCap}.</span><button type="button" class="secondary" data-sgm-capacidade>Informar capacidade →</button></div>`:''}`;
  const ref=c.querySelector(':scope>.manual-shortcut');
  ref?ref.after(sec):c.prepend(sec);
 }
 let lista={rows:[],titulo:'',pag:0};
 function abrirLista(){
  const P=50,total=lista.rows.length,pags=Math.max(1,Math.ceil(total/P));lista.pag=Math.min(Math.max(0,lista.pag),pags-1);
  const vis=lista.rows.slice(lista.pag*P,(lista.pag+1)*P);
  const box=document.getElementById('detailbox');if(!box)return;
  box.innerHTML=`<div class="row"><h2>${esc(lista.titulo)} · ${fmt(total)} OS</h2><button class="secondary" id="sgmFecharLista">Fechar</button></div>
   <div class="sgm-lista"><table><thead><tr><th>Requisição</th><th>Equipe</th><th>Oficina</th><th>Local</th><th>Prioridade</th></tr></thead><tbody>${vis.map(r=>`<tr><td><button type="button" class="link" data-sgm-os="${esc(r.id)}">${esc(r.req)}</button></td><td>${esc(planTeam(r))}</td><td>${esc(r.office)}</td><td>${esc(r.building||r.local||r.unit||'')}</td><td>${esc(r.priority||'')}</td></tr>`).join('')}</tbody></table>
   <div class="sgm-pag"><button type="button" class="secondary" data-sgm-pag="-1" ${lista.pag?'':'disabled'}>← Anterior</button><span>Página ${lista.pag+1} de ${pags}</span><button type="button" class="secondary" data-sgm-pag="1" ${lista.pag>=pags-1?'disabled':''}>Próxima →</button></div></div>`;
  document.getElementById('detail').classList.remove('hidden');
 }
 /* 3) Lembrete de backup */
 const BK='sgm-v5511-ultimo-backup',ADIA='sgm-v5511-backup-adiado';
 function temRegistros(){try{return Object.keys(execution||{}).length>0||((v42State&&v42State.audit)||[]).length>1}catch(e){return false}}
 function diasDesde(iso){const t=Date.parse(iso||'');return Number.isFinite(t)?(Date.now()-t)/864e5:Infinity}
 function avisoBackup(){
  const main=document.getElementById('content')?.parentElement;if(!main)return;
  const ex=document.getElementById('sgmBackupAviso');
  const mostrar=temRegistros()&&diasDesde(LS.get(BK))>7&&diasDesde(LS.get(ADIA))>1;
  if(!mostrar){if(ex)ex.remove();return}
  if(ex)return;
  const d=diasDesde(LS.get(BK));
  const el=document.createElement('div');el.id='sgmBackupAviso';el.setAttribute('role','status');
  el.innerHTML=`<span>💾 <b>${d===Infinity?'Nenhum backup feito ainda.':'Último backup há '+Math.floor(d)+' dias.'}</b> Os registros de execução ficam só neste navegador até a implantação do banco de dados.</span><span class="sgm-b-acoes"><button type="button" class="action" data-sgm-backup="agora">Fazer backup agora</button><button type="button" class="secondary" data-sgm-backup="adiar">Lembrar amanhã</button></span>`;
  main.insertBefore(el,document.getElementById('content'));
 }
 function baixarBackup(){
  if(typeof v42Role==='function'&&v42Role()==='Gestor'&&typeof v42FullBackup==='function'){v42FullBackup();}
  else{const b=new Blob([JSON.stringify(snapshot(),null,2)],{type:'application/json'}),u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download='SEINFRA_backup_'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1500);}
 }
 document.addEventListener('click',e=>{
  const t=e.target.closest?e.target:null;if(!t)return;
  if(t.closest('#v42FullBackup,#v42FullBackup2,#backupExport'))LS.set(BK,new Date().toISOString());
  const bk=t.closest('[data-sgm-backup]');
  if(bk){if(bk.dataset.sgmBackup==='agora'){baixarBackup();LS.set(BK,new Date().toISOString())}else LS.set(ADIA,new Date().toISOString());avisoBackup();return}
  const mo=t.closest('[data-sgm-motivo]');
  if(mo){const x=motivos(),it=x.itens[+mo.dataset.sgmMotivo];if(!it)return;lista={rows:it[1].slice().sort(sortRows),titulo:it[0],pag:0};abrirLista();return}
  if(t.closest('[data-sgm-capacidade]')){tab=4;page=0;render();setTimeout(()=>{const h=[...document.querySelectorAll('#content h2,#content h3')].find(x=>/Simulador de capacidade/.test(x.textContent));if(h)h.scrollIntoView({behavior:'smooth',block:'start'})},60);return}
  const pg=t.closest('[data-sgm-pag]');if(pg){lista.pag+=+pg.dataset.sgmPag;abrirLista();return}
  if(t.closest('#sgmFecharLista')){document.getElementById('detail').classList.add('hidden');return}
  const os=t.closest('[data-sgm-os]');if(os){const r=D.rows.find(x=>x.id===os.dataset.sgmOs);if(r)showDetail(r);return}
 });
 let q=0;
 new MutationObserver(()=>{cancelAnimationFrame(q);q=requestAnimationFrame(()=>{painel();avisoBackup()})}).observe(document.body,{childList:true,subtree:true});
 painel();avisoBackup();
})();
</script>
'''
i=tail.rfind('</body>');tail=tail[:i]+patch+tail[i:]
assert data==s[m.end():e]
open(dst,'w',encoding='utf-8').write(head+data+tail);print('ok')
