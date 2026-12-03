import re,sys
src,dst=sys.argv[1],sys.argv[2]
s=open(src,encoding='utf-8').read()
m=re.search(r'<script id="data"[^>]*>',s); e=s.find('</script>',m.end())
head,data,tail=s[:m.end()],s[m.end():e],s[e:]
def rep(txt,old,new,where):
    pat=re.compile(r'\s+'.join(re.escape(w) for w in old.split()))
    ms=list(pat.finditer(txt)); assert len(ms)==1,(where,len(ms))
    a,b=ms[0].span(); return txt[:a]+new+txt[b:]
# Textos desatualizados após a V55.8
tail=rep(tail,"Prioridade do plano: predial pela matriz GUT; refrigeração reclassificada (centros de aulas = Alta; demais = Média/Baixa). Por isso difere da prioridade original do sistema.",
 "Prioridade pela matriz GUT, com o mesmo critério para todas as oficinas, inclusive refrigeração.",'diag')
tail=rep(tail,"Calculada pelo dashboard (matriz GUT; refrigeração por tipo de ambiente). O sistema da UFG não informa prioridade.",
 "Calculada pela matriz GUT, com o mesmo critério para todas as oficinas. O sistema da UFG não informa prioridade.",'manual')
tail=rep(tail,"Refrigeração/DMEQ, vidraçaria e outras oficinas sem correspondência de posto não recebem capacidade presumida.",
 "A capacidade de refrigeração deve ser informada no simulador abaixo; vidraçaria e outras oficinas sem correspondência de posto não recebem capacidade presumida.",'cap')
ms=list(re.finditer(r'Versão 55\.5 · [^<]*',tail)); assert len(ms)==1
tail=tail[:ms[0].start()]+'Versão 55.9 · registros de execução salvos neste navegador — exporte o backup periodicamente'+tail[ms[0].end():]
head=rep(head,"Sistema de Gestão da Manutenção · V55.8</title>","Sistema de Gestão da Manutenção · V55.9</title>",'title')
patch=r'''<style id="sgm-v559-leitura">
/* V55.9 — leitura mais rápida: orientações longas ficam recolhidas (botão "Orientações" no cabeçalho). */
body.sgm-enxuto .sgm-ajuda{display:none!important}
body .nav-secondary #sgmOrientacoes{margin:0 0 0 auto!important;align-self:center!important;display:inline-flex!important;align-items:center;gap:6px;white-space:nowrap;font-size:12px!important;font-weight:700!important;color:#24506d!important;background:#f2f7fb!important;border:1px solid #cddbe6!important;border-radius:999px!important;padding:5px 12px!important;min-height:0!important;height:auto!important;box-shadow:none!important;cursor:pointer}
body .nav-secondary #sgmOrientacoes::after,body .nav-secondary #sgmOrientacoes::before{display:none!important}
body .nav-secondary #sgmOrientacoes:hover{background:#e6f1f8!important}
#sgmOrientacoes .sgm-estado{font-weight:600;color:#6a8296}
body .nav-secondary #sgmOrientacoes[aria-pressed="true"]{background:#e3f4fb!important;border-color:#7cc3e3!important;color:#0b5f86!important}
#sgmOrientacoes[aria-pressed="true"] .sgm-estado{color:#0b5f86}
body .nav-secondary:has(#sgmOrientacoes){display:flex!important;align-items:center}
@media(max-width:730px){#sgmOrientacoes .sgm-estado{display:none}}
/* Agenda diária: roteiros em duas colunas nas telas largas (metade da rolagem) */
@media(min-width:1280px){
 #content:has(>.v47-route-card){display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:14px;align-items:stretch}
 #content:has(>.v47-route-card)>*:not(.v47-route-card){grid-column:1/-1}
 #content>.v47-route-card{margin:0 0 14px;display:flex;flex-direction:column}
 #content>.v47-route-card>.v47-route-bottom{margin-top:auto;flex-wrap:wrap;row-gap:8px}
 #content>.v47-route-card>.v47-route-bottom .v47-actions{gap:6px;flex-wrap:wrap}
 body #content>.v47-route-card .v47-actions>button{padding:6px 9px!important;font-size:12px!important;min-width:0!important;min-height:0!important}
}
/* Contraste: número branco no cartão escuro "Total pendente" */
body[data-v52="full"] #headerMetrics .headerMetric:nth-child(3) strong{color:#fff!important}
</style>
<script id="sgm-v559-leitura-js">
(function(){
 const KEY='sgm-v559-orientacoes';
 let mostrar=false;try{mostrar=localStorage.getItem(KEY)==='1'}catch(e){}
 const PAGINAS_DE_DOCUMENTACAO=new Set([16,19,21]);
 const NAO_RECOLHER='table,dialog,#detail,form,.warn,[role="alert"],[class*="empty"],[class*="metric"],[class*="stats"],[class*="Badges"],button,select,label';
 const SEMPRE=['.v47-review-info','.v549-note','.v33-hint','.week-intro','.v555-start-explainer'];
 function marcar(){
  const c=document.getElementById('content');if(!c)return;
  const doc=typeof tab!=='undefined'&&PAGINAS_DE_DOCUMENTACAO.has(tab);
  if(doc){c.querySelectorAll('.sgm-ajuda').forEach(e=>e.classList.remove('sgm-ajuda'));return;}
  c.querySelectorAll('p,small,div.sub,'+SEMPRE.join(',')).forEach(e=>{
   if(e.classList.contains('sgm-ajuda')||e.closest(NAO_RECOLHER))return;
   if(e.querySelector('input,button,select,textarea'))return;
   const fixo=SEMPRE.some(s=>e.matches(s));
   if(fixo||(e.textContent||'').trim().length>110)e.classList.add('sgm-ajuda');
  });
  c.querySelectorAll('h2').forEach(h=>{if(/Como vamos recuperar os edif/.test(h.textContent)){const p=h.closest('.panel,section');if(p)p.classList.add('sgm-ajuda')}});
 }
 function aplicar(){
  document.body.classList.toggle('sgm-enxuto',!mostrar);
  const b=document.getElementById('sgmOrientacoes');
  if(b){b.setAttribute('aria-pressed',String(mostrar));const est=b.querySelector('.sgm-estado'),txt=mostrar?'visíveis':'ocultas';if(est.textContent!==txt)est.textContent=txt;b.title=mostrar?'Ocultar textos de orientação':'Mostrar textos de orientação'}
 }
 function botao(){
  if(document.getElementById('sgmOrientacoes'))return;
  const nav=document.querySelector('.nav-secondary');if(!nav)return;
  const b=document.createElement('button');b.type='button';b.id='sgmOrientacoes';
  b.innerHTML='<span aria-hidden="true">ⓘ</span><span class="sgm-rotulo">Orientações</span><span class="sgm-estado"></span>';
  b.onclick=()=>{mostrar=!mostrar;try{localStorage.setItem(KEY,mostrar?'1':'0')}catch(e){}aplicar()};
  nav.appendChild(b);
 }
 let quadro=0;
 const observar=()=>{cancelAnimationFrame(quadro);quadro=requestAnimationFrame(()=>{botao();marcar();aplicar()})};
 new MutationObserver(observar).observe(document.body,{childList:true,subtree:true});
 observar();
})();
</script>
'''
i=tail.rfind('</body>');tail=tail[:i]+patch+tail[i:]
assert data==s[m.end():e]
open(dst,'w',encoding='utf-8').write(head+data+tail);print('ok')
