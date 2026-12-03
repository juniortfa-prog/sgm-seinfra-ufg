import re,sys
src,dst=sys.argv[1],sys.argv[2]
s=open(src,encoding='utf-8').read()
m=re.search(r'<script id="data"[^>]*>',s); e=s.find('</script>',m.end())
head,data,tail=s[:m.end()],s[m.end():e],s[e:]
def rep(txt,old,new,where):
    pat=re.compile(r'\s+'.join(re.escape(w) for w in old.split()))
    ms=list(pat.finditer(txt)); assert len(ms)==1,(where,len(ms))
    a,b=ms[0].span(); return txt[:a]+new+txt[b:]
head=rep(head,"Sistema de Gestão da Manutenção · V55.12</title>","Sistema de Gestão da Manutenção · V55.13</title>",'title')
tail=rep(tail,"Versão 55.12 · registros","Versão 55.13 · registros",'rodape')
n=tail.count('Data de início da atuação'); assert n>=1, n
tail=tail.replace('Data de início da atuação','Data de início do serviço (prevista)')
tail=rep(tail,"o Resumo mostra as duas primeiras frentes de cada oficina, com <b>Ver todas</b>.</div>",
 "o Resumo mostra as duas primeiras frentes de cada oficina, com <b>Ver todas</b>.</div><div class=\"v554-guidance\"><strong>V55.13 · Data de início do serviço</strong> A data de início fica sempre visível no cabeçalho (<b>📅 Início do serviço</b>). Enquanto não houver data oficial, ela aparece como <b>prevista</b> (âmbar); marque <b>Data confirmada</b> quando for definida (verde). Somente o gestor altera a data. Toda a programação — Kanban, Calendário, roteiros da Agenda diária e Relatório semanal — é calculada a partir dela: ao mudar, os roteiros ainda não aprovados são recalculados e a Agenda passa para o novo primeiro dia. Roteiros <b>já aprovados</b> mantêm a data original e o sistema avisa quando ficarem antes do novo início. Para mudar o dia de uma equipe ou de uma OT específica, use o <b>Kanban</b>; a data de início só define quando o serviço começa.</div>",'manual')
patch=r'''<style id="sgm-v5513-inicio">
/* V55.13 — data de início do serviço visível e clara */
#sgmInicio{display:inline-flex;align-items:center;gap:6px;margin-left:8px;padding:2px 9px;border-radius:999px;font:inherit;font-size:11px;font-weight:700;cursor:pointer;border:1px solid #f0c27a;background:#fff3dc;color:#7a4a06;vertical-align:middle}
#sgmInicio[data-ok="1"]{border-color:#8fd0b0;background:#e4f6ec;color:#155c3b}
#sgmInicio:hover{filter:brightness(.96)}
#sgmInicioPop{position:fixed;z-index:70;width:min(360px,calc(100vw - 20px));background:#fff;color:#17354f;border:1px solid #c9d7e2;border-radius:12px;box-shadow:0 14px 40px #0b254540;padding:14px 16px;font-size:13px;line-height:1.5}
#sgmInicioPop h3{margin:0 0 6px;font-size:15px}
#sgmInicioPop p{margin:6px 0;color:#456377}
#sgmInicioPop .sgm-i-linha{display:flex;gap:8px;align-items:center;margin:10px 0}
#sgmInicioPop input[type=date]{font:inherit;padding:6px 8px;border:1px solid #b9cbd8;border-radius:7px}
#sgmInicioPop label.sgm-i-ok{display:flex!important;justify-content:flex-start;gap:8px;align-items:center;font-weight:600;color:#17354f;margin:4px 0}
#sgmInicioPop label.sgm-i-ok input{width:16px!important;height:16px;flex:0 0 16px;margin:0!important;padding:0!important}
#sgmInicioPop .sgm-i-acoes{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}
#sgmInicioPop .sgm-i-erro{color:#ad351e;font-weight:600}
#sgmInicioFaixa{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;margin:0 0 12px;padding:8px 12px;border-radius:9px;background:#f2f7fb;border:1px solid #d6e3ec;font-size:12.5px;color:#35546a}
#sgmInicioFaixa b{color:#0b2545}
#sgmInicioFaixa .sgm-i-prev{color:#8a5208}
#sgmInicioFaixa .sgm-i-conf{color:#167048}
#sgmInicioFaixa .sgm-i-alerta{flex-basis:100%;color:#8a4b06}
#sgmInicioFaixa button{margin-left:auto;font-size:12px}
@media print{#sgmInicioFaixa,#sgmInicioPop{display:none!important}}
</style>
<script id="sgm-v5513-inicio-js">
(function(){
 const KEY='sgm-v5513-inicio-confirmado';
 const LS={get(k){try{return localStorage.getItem(k)}catch(e){return null}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}},del(k){try{localStorage.removeItem(k)}catch(e){}}};
 const br=iso=>iso?iso.split('-').reverse().join('/'):'a definir';
 const confirmado=()=>!!settings.start&&LS.get(KEY)===settings.start;
 const podeAlterar=()=>typeof v42Role!=='function'||v42Role()==='Gestor';
 function primeiroDiaUtil(iso){let d=iso;try{let n=0;while(isClosedDay(d)&&n++<15)d=shiftDay(d,1)}catch(e){}return d}
 function aprovadosAntes(iso){return ((v42State&&v42State.routes)||[]).filter(r=>r.review==='Aprovado'&&r.date&&r.date<iso)}
 /* A Agenda diária acompanha a nova data de início */
 const original=applyStart;
 applyStart=function(v){const antes=settings.start;original(v);if(settings.start&&settings.start!==antes){try{v42Day=primeiroDiaUtil(settings.start)}catch(e){}try{render()}catch(e){}}};
 function selo(){
  let b=document.getElementById('sgmInicio');
  const sub=document.querySelector('.headerTitle .headerSub');if(!sub)return;
  if(!b){b=document.createElement('button');b.type='button';b.id='sgmInicio';sub.after(b)}
  const ok=confirmado(),txt=`📅 Início do serviço: ${br(settings.start)} · ${ok?'confirmado':'previsto'}`;
  if(b.textContent!==txt)b.textContent=txt;
  const okv=ok?'1':'0';if(b.dataset.ok!==okv)b.dataset.ok=okv;
  b.title=podeAlterar()?'Alterar a data de início do serviço':'Data de início do serviço (alteração restrita ao gestor)';
 }
 function faixa(){
  if(typeof tab==='undefined'||![0,9,12,17,22].includes(tab))return;
  const c=document.getElementById('content');if(!c||c.querySelector('#sgmInicioFaixa'))return;
  const ok=confirmado(),antes=aprovadosAntes(settings.start||'');
  const f=document.createElement('div');f.id='sgmInicioFaixa';f.setAttribute('role','note');
  f.innerHTML=`<span>📅 Programação a partir de <b>${br(settings.start)}</b> · ${ok?'<b class="sgm-i-conf">data confirmada</b>':'<b class="sgm-i-prev">data prevista</b>, ainda sem confirmação'}. Para ajustar uma equipe ou um dia, arraste a OT no <b>Kanban</b>.</span>${podeAlterar()?'<button type="button" class="secondary" data-sgm-inicio-abrir>Alterar data de início</button>':''}${antes.length?`<span class="sgm-i-alerta">⚠ ${antes.length} roteiro(s) aprovado(s) com data anterior ao início (${[...new Set(antes.map(r=>br(r.date)))].join(', ')}). Revise na Agenda diária.</span>`:''}`;
  const ref=c.querySelector(':scope>.manual-shortcut');ref?ref.after(f):c.prepend(f);
 }
 function fechar(){const p=document.getElementById('sgmInicioPop');if(p)p.remove()}
 function abrir(ancora){
  fechar();const pode=podeAlterar();
  const p=document.createElement('div');p.id='sgmInicioPop';p.setAttribute('role','dialog');p.setAttribute('aria-label','Data de início do serviço');
  p.innerHTML=`<h3>Data de início do serviço</h3><p>Toda a programação (Kanban, Calendário, roteiros e Relatório semanal) parte desta data. Ajustes de uma equipe ou de um dia específico são feitos no Kanban.</p>
   ${pode?`<div class="sgm-i-linha"><input type="date" id="sgmInicioData" value="${settings.start||''}" min="2020-01-01" max="2100-12-31" aria-label="Nova data de início"></div>
   <label class="sgm-i-ok"><input type="checkbox" id="sgmInicioOk" ${confirmado()?'checked':''}> Data confirmada pela gestão</label>
   <p class="sgm-i-erro" id="sgmInicioErro" hidden></p>
   <div class="sgm-i-acoes"><button type="button" class="secondary" data-sgm-inicio-fechar>Cancelar</button><button type="button" class="action" data-sgm-inicio-aplicar>Aplicar</button></div>`
   :`<p><b>${br(settings.start)}</b> · ${confirmado()?'confirmada':'prevista'}</p><p>Somente o gestor pode alterar esta data.</p><div class="sgm-i-acoes"><button type="button" class="secondary" data-sgm-inicio-fechar>Fechar</button></div>`}`;
  document.body.appendChild(p);
  const r=(ancora||document.getElementById('sgmInicio')).getBoundingClientRect(),w=p.offsetWidth;
  p.style.top=Math.min(r.bottom+8,innerHeight-p.offsetHeight-10)+'px';p.style.left=Math.max(10,Math.min(r.left,innerWidth-w-10))+'px';
  const inp=p.querySelector('#sgmInicioData');if(inp)inp.focus();
 }
 async function aplicar(){
  const inp=document.getElementById('sgmInicioData'),ok=document.getElementById('sgmInicioOk'),erro=document.getElementById('sgmInicioErro');
  const iso=inp&&inp.value;
  if(!iso||!/^\d{4}-\d{2}-\d{2}$/.test(iso)){erro.textContent='Informe uma data válida.';erro.hidden=false;return}
  if(iso!==settings.start){
   const antes=aprovadosAntes(iso);
   if(antes.length){const msg=`${antes.length} roteiro(s) já aprovado(s) ficarão com data anterior ao novo início (${br(iso)}). Eles mantêm a data original e a aprovação; revise-os na Agenda diária. Os roteiros ainda não aprovados serão recalculados. Confirmar a nova data?`;
    let sim=true;try{sim=typeof uiConfirm==='function'?await uiConfirm(msg):confirm(msg)}catch(e){sim=false}if(!sim)return}
   applyStart(br(iso));
  }
  if(ok&&ok.checked)LS.set(KEY,settings.start);else LS.del(KEY);
  fechar();const fx=document.getElementById('sgmInicioFaixa');if(fx)fx.remove();try{render()}catch(e){}selo();faixa();
 }
 document.addEventListener('click',e=>{
  const t=e.target.closest?e.target:null;if(!t)return;
  const s=t.closest('#sgmInicio,[data-sgm-inicio-abrir]');if(s){const p=document.getElementById('sgmInicioPop');if(p&&s.id==='sgmInicio'){fechar();return}abrir(s);return}
  if(t.closest('[data-sgm-inicio-fechar]')){fechar();return}
  if(t.closest('[data-sgm-inicio-aplicar]')){aplicar();return}
  if(!t.closest('#sgmInicioPop'))fechar();
 });
 document.addEventListener('input',e=>{if(e.target&&e.target.id==='sgmInicioData'){const ok=document.getElementById('sgmInicioOk');if(ok&&e.target.value!==settings.start)ok.checked=false}});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')fechar();if(e.key==='Enter'&&e.target&&e.target.id==='sgmInicioData'){e.preventDefault();aplicar()}});
 let q=0;new MutationObserver(()=>{cancelAnimationFrame(q);q=requestAnimationFrame(()=>{selo();faixa()})}).observe(document.body,{childList:true,subtree:true});
 selo();faixa();
})();
</script>
'''
i=tail.rfind('</body>');tail=tail[:i]+patch+tail[i:]
assert data==s[m.end():e]
open(dst,'w',encoding='utf-8').write(head+data+tail);print('ok',n)
