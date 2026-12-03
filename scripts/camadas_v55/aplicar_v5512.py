import re,sys
src,dst=sys.argv[1],sys.argv[2]
s=open(src,encoding='utf-8').read()
m=re.search(r'<script id="data"[^>]*>',s); e=s.find('</script>',m.end())
head,data,tail=s[:m.end()],s[m.end():e],s[e:]
def rep(txt,old,new,where):
    pat=re.compile(r'\s+'.join(re.escape(w) for w in old.split()))
    ms=list(pat.finditer(txt)); assert len(ms)==1,(where,len(ms))
    a,b=ms[0].span(); return txt[:a]+new+txt[b:]
head=rep(head,"Sistema de Gestão da Manutenção · V55.11</title>","Sistema de Gestão da Manutenção · V55.12</title>",'title')
tail=rep(tail,"Versão 55.11 · registros","Versão 55.12 · registros",'rodape')
patch=r'''<style id="sgm-v5512-mapa">
/* V55.12 — Mapa do passivo: blocos e edifícios (treemap interativo) */
#sgmMapa .sgm-mp-topo{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:flex-end;justify-content:space-between;margin-bottom:12px}
#sgmMapa .sgm-mp-topo h2{margin:4px 0 0}
#sgmMapa .sgm-mp-abas{display:inline-flex;background:#eef3f7;border-radius:999px;padding:3px;gap:2px}
#sgmMapa .sgm-mp-abas button{border:0;background:transparent;border-radius:999px;padding:6px 14px;font:inherit;font-size:12px;font-weight:700;color:#3d5a6e;cursor:pointer}
#sgmMapa .sgm-mp-abas button[aria-selected="true"]{background:#fff;color:#0b2545;box-shadow:0 1px 3px #0b254522}
#sgmMapa .sgm-mp-ctrl{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:0 0 10px;font-size:12px;color:#456377}
#sgmMapa .sgm-mp-ctrl select{font:inherit;font-size:12px;padding:5px 8px;border:1px solid #c9d7e2;border-radius:7px;background:#fff;color:#17354f}
#sgmMapa .sgm-mp-trilha{font-weight:700;color:#0b2545}
#sgmMapa .sgm-mp-trilha button{border:0;background:none;color:#0b6f9e;font:inherit;font-weight:700;cursor:pointer;padding:0}
#sgmMapa .sgm-mp-leg{margin-left:auto;display:flex;align-items:center;gap:8px}
#sgmMapa .sgm-mp-grad{width:120px;height:10px;border-radius:99px;background:linear-gradient(90deg,#dfe9f0,#f3cf8f,#e48a52,#c63c2b)}
#sgmTreemap{position:relative;width:100%;height:540px;border-radius:12px;overflow:hidden;background:#f4f7fa;border:1px solid #dbe5ec}
#sgmTreemap .sgm-g{position:absolute;box-sizing:border-box;border:2px solid #fff;background:#e9eff4;border-radius:6px;overflow:hidden}
#sgmTreemap .sgm-g>header{position:absolute;left:0;right:0;top:0;height:20px;padding:2px 7px;font-size:11px;font-weight:800;color:#0b2545;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:zoom-in;background:#ffffffd9;z-index:2}
#sgmTreemap .sgm-g>header small{font-weight:600;color:#55707f;margin-left:6px}
#sgmTreemap .sgm-g.sgm-semblc{background:repeating-linear-gradient(45deg,#eef2f5,#eef2f5 8px,#e4eaef 8px,#e4eaef 16px)}
#sgmTreemap .sgm-g.sgm-semblc>header{color:#8a4b06}
#sgmTreemap .sgm-t{position:absolute;box-sizing:border-box;border:1px solid #ffffffcc;cursor:pointer;overflow:hidden;padding:3px 5px;color:#13283b;transition:filter .12s}
#sgmTreemap .sgm-t:hover,#sgmTreemap .sgm-t:focus{filter:brightness(.92);outline:2px solid #0b2545;outline-offset:-2px;z-index:3}
#sgmTreemap .sgm-t b{display:block;font-size:15px;line-height:1.1}
#sgmTreemap .sgm-t span{display:block;font-size:10.5px;line-height:1.2;max-height:2.5em;overflow:hidden}
#sgmTreemap .sgm-t.sgm-esc{color:#fff}
#sgmMapaDica{position:fixed;z-index:60;pointer-events:none;max-width:300px;background:#0b2545;color:#fff;border-radius:9px;padding:9px 11px;font-size:12px;line-height:1.45;box-shadow:0 10px 30px #0b254555;display:none}
#sgmMapaDica b{font-size:13px}
#sgmMapaDica .sgm-d-bar{display:flex;height:6px;border-radius:99px;overflow:hidden;margin:6px 0 4px;background:#ffffff33}
#sgmMapa .sgm-mp-rodape{display:flex;flex-wrap:wrap;gap:8px 18px;margin-top:10px;font-size:12px;color:#456377}
#sgmMapa .sgm-mp-alerta{color:#8a4b06;background:#fff7ea;border:1px solid #f0d6ad;border-radius:8px;padding:7px 11px}
@media(max-width:730px){#sgmTreemap{height:440px}#sgmMapa .sgm-mp-leg{margin-left:0}}
@media print{#sgmMapa{display:none!important}}
</style>
<script id="sgm-v5512-mapa-js">
(function(){
 const st={aba:'blocos',equipe:'',oficina:'',zoom:''};
 const rotulo=t=>String(t||'').replace(/Ǫ/g,'Q').replace(/ǫ/g,'q');
 function base(){return D.rows.filter(r=>r.div==='Predial'&&r.date>=cut()).filter(isOperational).filter(r=>!isClosed(r))}
 function grupoDe(r){
  let a=null;try{a=v55AreaFor(v55BuildingKey(r))}catch(e){}
  if(a)return {id:a.id,nome:a.name,curto:(a.name.match(/Bloco\s*\d+/)||[a.name])[0],sem:false};
  if(/Samambaia/.test(r.site))return {id:'sem-c2',nome:'Sem bloco vinculado · Campus II',curto:'Sem bloco · Campus II',sem:true};
  if(/Colemar/.test(r.site))return {id:'sem-c1',nome:'Sem bloco vinculado · Campus I',curto:'Sem bloco · Campus I',sem:true};
  return {id:'outros',nome:'Interior e outras localidades',curto:'Interior e outras',sem:true};
 }
 function dados(){
  const rows=base().filter(r=>(!st.equipe||planTeam(r)===st.equipe)&&(!st.oficina||r.office===st.oficina));
  const gs=new Map();
  for(const r of rows){const g=grupoDe(r);if(!gs.has(g.id))gs.set(g.id,{...g,edif:new Map(),n:0});const G=gs.get(g.id);G.n++;
   const nome=(r.site&&g.id==='outros'?r.site+' · ':'')+v55BuildingLabel(r);const k=nome;if(!G.edif.has(k))G.edif.set(k,{nome,rows:[]});G.edif.get(k).rows.push(r)}
  return {rows,grupos:[...gs.values()].sort((a,b)=>b.n-a.n)};
 }
 function pior(lin,lado){const s=lin.reduce((a,b)=>a+b.a,0),mx=Math.max(...lin.map(x=>x.a)),mn=Math.min(...lin.map(x=>x.a));return Math.max(lado*lado*mx/(s*s),(s*s)/(lado*lado*mn))}
 function squarify(itens,x,y,w,h){
  const tot=itens.reduce((a,b)=>a+b.v,0);if(!tot||w<=0||h<=0)return [];
  const k=w*h/tot;let resto=itens.map(it=>({...it,a:it.v*k}));const out=[];
  while(resto.length){const lado=Math.min(w,h);let lin=[],mel=Infinity;
   while(resto.length){const c=lin.concat([resto[0]]),p=pior(c,lado);if(lin.length&&p>mel)break;lin=c;mel=p;resto.shift()}
   const s=lin.reduce((a,b)=>a+b.a,0),esp=s/lado;
   if(w>=h){let yy=y;lin.forEach(it=>{const hh=it.a/esp;out.push({...it,x,y:yy,w:esp,h:hh});yy+=hh});x+=esp;w-=esp}
   else{let xx=x;lin.forEach(it=>{const ww=it.a/esp;out.push({...it,x:xx,y,w:ww,h:esp});xx+=ww});y+=esp;h-=esp}}
  return out;
 }
 function urg(rows){let h1=0,h2=0;rows.forEach(r=>{const t=v543Tier(r);if(t===1)h1++;else if(t===2)h2++});return {h1,h2,h3:rows.length-h1-h2,u:rows.length?(h1+h2)/rows.length:0}}
 function cor(u){const p=[[0,[223,233,240]],[.35,[243,207,143]],[.65,[228,138,82]],[1,[198,60,43]]];for(let i=1;i<p.length;i++){if(u<=p[i][0]){const [a,ca]=p[i-1],[b,cb]=p[i],t=(u-a)/(b-a);return 'rgb('+ca.map((c,j)=>Math.round(c+(cb[j]-c)*t)).join(',')+')'}}return 'rgb(198,60,43)'}
 const fmtN=n=>typeof fmt==='function'?fmt(n):String(n);
 let cache=null;
 function desenhar(){
  const box=document.getElementById('sgmTreemap');if(!box)return;
  const W=box.clientWidth,H=box.clientHeight;const x=dados();cache=x;box.innerHTML='';
  const trilha=document.getElementById('sgmMapaTrilha');
  let grupos=x.grupos;if(st.zoom){grupos=grupos.filter(g=>g.id===st.zoom);if(!grupos.length)st.zoom=''}
  if(trilha)trilha.innerHTML=st.zoom?`<button type="button" data-sgm-zoom="">Todos os blocos</button> › ${esc(grupos[0].nome)} · ${fmtN(grupos[0].n)} OS`:`Todos os blocos · ${fmtN(x.rows.length)} OS pendentes`;
  if(!x.rows.length){box.innerHTML='<p style="padding:20px;color:#55707f">Nenhuma OS pendente para o filtro escolhido.</p>';return}
  const G=squarify(grupos.map(g=>({v:g.n,g})),0,0,W,H);
  let html='';
  for(const R of G){const g=R.g,cab=(!st.zoom&&R.h>44&&R.w>60)?20:0,pad=3;
   html+=`<div class="sgm-g ${g.sem?'sgm-semblc':''}" style="left:${R.x}px;top:${R.y}px;width:${R.w}px;height:${R.h}px">${cab?`<header data-sgm-zoom="${esc(g.id)}" title="Ampliar ${esc(g.nome)}">${esc(g.curto)}<small>${fmtN(g.n)} OS</small></header>`:''}`;
   const ed=[...g.edif.values()].sort((a,b)=>b.rows.length-a.rows.length);
   const T=squarify(ed.map(e=>({v:e.rows.length,e})),pad,cab+pad,R.w-2*pad,R.h-cab-2*pad);
   for(const t of T){const u=urg(t.e.rows),c=cor(u.u),escuro=u.u>.6,cabe=t.w>58&&t.h>30;
    html+=`<div class="sgm-t ${escuro?'sgm-esc':''}" tabindex="0" role="button" data-sgm-edif="${esc(g.id)}|${esc(t.e.nome)}" style="left:${t.x}px;top:${t.y}px;width:${t.w}px;height:${t.h}px;background:${c}" aria-label="${esc(rotulo(t.e.nome))}: ${t.e.rows.length} OS">${cabe?`<b>${fmtN(t.e.rows.length)}</b><span>${esc(rotulo(t.e.nome))}</span>`:''}</div>`}
   html+='</div>'}
  box.innerHTML=html;
  const semB=x.grupos.filter(g=>g.sem&&g.id!=='outros').reduce((a,g)=>a+g.n,0);
  const rod=document.getElementById('sgmMapaRodape');
  if(rod){const top=x.grupos.flatMap(g=>[...g.edif.values()]).sort((a,b)=>b.rows.length-a.rows.length)[0];
   rod.innerHTML=`<span><b>${fmtN(x.grupos.filter(g=>!g.sem).length)}</b> blocos · <b>${fmtN(x.grupos.reduce((a,g)=>a+g.edif.size,0))}</b> edifícios com pendência</span>${top?`<span>Maior concentração: <b>${esc(rotulo(top.nome))}</b> (${fmtN(top.rows.length)} OS)</span>`:''}${semB?`<span class="sgm-mp-alerta">${fmtN(semB)} OS (${Math.round(100*semB/x.rows.length)}%) estão em edifícios <b>sem bloco vinculado</b>. Vincule em Planejamento → Áreas e zeladoria.</span>`:''}`}
 }
 function dica(e,alvo){
  const d=document.getElementById('sgmMapaDica');if(!d||!cache)return;
  if(!alvo){d.style.display='none';return}
  const [gid,...p]=alvo.dataset.sgmEdif.split('|'),nome=p.join('|');const g=cache.grupos.find(x=>x.id===gid);const ed=g&&g.edif.get(nome);if(!ed){d.style.display='none';return}
  const u=urg(ed.rows),of={};ed.rows.forEach(r=>{of[r.office]=(of[r.office]||0)+1});
  const ofs=Object.entries(of).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([k,n])=>esc(k)+' '+n).join(' · ');
  const n=ed.rows.length;
  d.innerHTML=`<b>${esc(rotulo(nome))}</b><br>${esc(g.nome)}<br><b>${fmtN(n)}</b> OS pendentes<div class="sgm-d-bar"><span style="width:${100*u.h1/n}%;background:#ff6b57"></span><span style="width:${100*u.h2/n}%;background:#f3b25a"></span><span style="width:${100*u.h3/n}%;background:#9fb4c4"></span></div>H1 ${u.h1} · H2 ${u.h2} · H3 ${u.h3}<br>${ofs}<br><i>Clique para ver as OS</i>`;
  d.style.display='block';const r=d.getBoundingClientRect();let L=e.clientX+14,Tp=e.clientY+14;if(L+r.width>innerWidth-8)L=e.clientX-r.width-14;if(Tp+r.height>innerHeight-8)Tp=e.clientY-r.height-14;d.style.left=L+'px';d.style.top=Tp+'px';
 }
 let lista={rows:[],titulo:'',pag:0};
 function abrirLista(){
  const P=50,total=lista.rows.length,pags=Math.max(1,Math.ceil(total/P));lista.pag=Math.min(Math.max(0,lista.pag),pags-1);
  const vis=lista.rows.slice(lista.pag*P,(lista.pag+1)*P);const box=document.getElementById('detailbox');if(!box)return;
  box.innerHTML=`<div class="row"><h2>${esc(lista.titulo)} · ${fmtN(total)} OS</h2><button class="secondary" id="sgmMpFechar">Fechar</button></div><div class="sgm-lista"><table><thead><tr><th>Requisição</th><th>Hierarquia</th><th>Oficina</th><th>Equipe</th><th>Prioridade / GUT</th><th>Descrição</th></tr></thead><tbody>${vis.map(r=>{const t=v543Tier(r);return `<tr><td><button type="button" class="link" data-sgm-mp-os="${esc(r.id)}">${esc(r.req)}</button></td><td>H${t}</td><td>${esc(r.office)}</td><td>${esc(planTeam(r))}</td><td>${esc(r.priority||'')} · ${esc(r.gut??'')}</td><td>${esc(String(r.desc||'').slice(0,110))}</td></tr>`}).join('')}</tbody></table><div class="sgm-pag"><button type="button" class="secondary" data-sgm-mp-pag="-1" ${lista.pag?'':'disabled'}>← Anterior</button><span>Página ${lista.pag+1} de ${pags}</span><button type="button" class="secondary" data-sgm-mp-pag="1" ${lista.pag>=pags-1?'disabled':''}>Próxima →</button></div></div>`;
  document.getElementById('detail').classList.remove('hidden');
 }
 function montar(){
  if(typeof tab==='undefined'||tab!==8)return;
  const c=document.getElementById('content');if(!c||c.querySelector('#sgmMapa'))return;
  const h=[...c.querySelectorAll('h2')].find(x=>/Mapa de cobertura/.test(x.textContent));if(!h)return;
  const antigo=h.closest('section');const goias=antigo.querySelector('.maplayout');
  const ofs=[...new Set(base().map(r=>r.office))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  const sec=document.createElement('section');sec.className='panel';sec.id='sgmMapa';
  sec.innerHTML=`<div class="sgm-mp-topo"><div><div class="sectionlabel">03 / TERRITÓRIO</div><h2>Mapa do passivo</h2></div><div class="sgm-mp-abas" role="tablist"><button type="button" role="tab" data-sgm-aba="blocos">Blocos e edifícios</button><button type="button" role="tab" data-sgm-aba="goias">Goiás · interior</button></div></div>
   <div data-sgm-pane="blocos"><div class="sgm-mp-ctrl"><span class="sgm-mp-trilha" id="sgmMapaTrilha"></span>
    <label>Equipe <select data-sgm-f="equipe"><option value="">Todas</option><option>Equipe 1</option><option>Equipe 2</option></select></label>
    <label>Oficina <select data-sgm-f="oficina"><option value="">Todas</option>${ofs.map(o=>`<option>${esc(o)}</option>`).join('')}</select></label>
    <span class="sgm-mp-leg">Tamanho = nº de OS · Cor = urgência (H1+H2) <span>baixa</span><i class="sgm-mp-grad"></i><span>alta</span></span></div>
    <div id="sgmTreemap" aria-label="Mapa do passivo por bloco e edifício"></div><div class="sgm-mp-rodape" id="sgmMapaRodape"></div></div>
   <div data-sgm-pane="goias"></div>`;
  antigo.before(sec);
  if(goias)sec.querySelector('[data-sgm-pane="goias"]').appendChild(goias);
  antigo.style.display='none';
  if(!document.getElementById('sgmMapaDica')){const d=document.createElement('div');d.id='sgmMapaDica';document.body.appendChild(d)}
  sec.querySelector('[data-sgm-f="equipe"]').value=st.equipe;sec.querySelector('[data-sgm-f="oficina"]').value=st.oficina;
  abas();desenhar();
 }
 function abas(){const sec=document.getElementById('sgmMapa');if(!sec)return;sec.querySelectorAll('[data-sgm-aba]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.sgmAba===st.aba)));sec.querySelectorAll('[data-sgm-pane]').forEach(p=>p.hidden=p.dataset.sgmPane!==st.aba)}
 document.addEventListener('click',e=>{
  const t=e.target.closest?e.target:null;if(!t)return;
  const ab=t.closest('[data-sgm-aba]');if(ab){st.aba=ab.dataset.sgmAba;abas();if(st.aba==='blocos')desenhar();return}
  const z=t.closest('[data-sgm-zoom]');if(z){st.zoom=z.dataset.sgmZoom;desenhar();return}
  const ed=t.closest('[data-sgm-edif]');if(ed&&cache){const [gid,...p]=ed.dataset.sgmEdif.split('|'),nome=p.join('|');const g=cache.grupos.find(x=>x.id===gid);const it=g&&g.edif.get(nome);if(it){dica(e,null);lista={rows:it.rows.slice().sort((a,b)=>v543Tier(a)-v543Tier(b)||sortRows(a,b)),titulo:rotulo(nome),pag:0};abrirLista()}return}
  const pg=t.closest('[data-sgm-mp-pag]');if(pg){lista.pag+=+pg.dataset.sgmMpPag;abrirLista();return}
  if(t.closest('#sgmMpFechar')){document.getElementById('detail').classList.add('hidden');return}
  const os=t.closest('[data-sgm-mp-os]');if(os){const r=D.rows.find(x=>x.id===os.dataset.sgmMpOs);if(r)showDetail(r);return}
 });
 document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.closest&&e.target.closest('[data-sgm-edif]')){e.preventDefault();e.target.click()}});
 document.addEventListener('change',e=>{const f=e.target.closest&&e.target.closest('[data-sgm-f]');if(f){st[f.dataset.sgmF]=f.value;st.zoom='';desenhar()}});
 document.addEventListener('mousemove',e=>{const a=e.target.closest&&e.target.closest('#sgmTreemap [data-sgm-edif]');dica(e,a)});
 document.addEventListener('scroll',()=>dica(null,null),true);
 let rz=0;addEventListener('resize',()=>{clearTimeout(rz);rz=setTimeout(desenhar,150)});
 let q=0;new MutationObserver(()=>{cancelAnimationFrame(q);q=requestAnimationFrame(montar)}).observe(document.body,{childList:true,subtree:true});
 montar();
})();
</script>
'''
i=tail.rfind('</body>');tail=tail[:i]+patch+tail[i:]
assert data==s[m.end():e]
open(dst,'w',encoding='utf-8').write(head+data+tail);print('ok')
