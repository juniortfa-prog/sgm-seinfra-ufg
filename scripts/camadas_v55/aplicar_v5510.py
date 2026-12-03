import re,sys
src,dst=sys.argv[1],sys.argv[2]
s=open(src,encoding='utf-8').read()
m=re.search(r'<script id="data"[^>]*>',s); e=s.find('</script>',m.end())
head,data,tail=s[:m.end()],s[m.end():e],s[e:]
def rep(txt,old,new,where):
    pat=re.compile(r'\s+'.join(re.escape(w) for w in old.split()))
    ms=list(pat.finditer(txt)); assert len(ms)==1,(where,len(ms))
    a,b=ms[0].span(); return txt[:a]+new+txt[b:]
head=rep(head,"Sistema de Gestão da Manutenção · V55.9</title>","Sistema de Gestão da Manutenção · V55.10</title>",'title')
tail=rep(tail,"Versão 55.9 · registros","Versão 55.10 · registros",'rodape')

# --- Manual e Fluxos (revisão V55.10) ---
T=[
("pode diferir da V50","pode diferir da versão atual"),
("referência atual da V50","referência da versão atual"),
("ORIENTAÇÃO OPERACIONAL · V50","ORIENTAÇÃO OPERACIONAL"),
("Versão 50 — operação local","Versão 55.10 — operação local"),
("Clique nos indicadores (predial, refrigeração, programáveis, viagens, concluídas e local a confirmar)","Clique nos indicadores (total pendente, programáveis, concluídas, viagens e local a confirmar)"),
("selecione um roteiro aprovado e clique em PDF, Imprimir ou Compartilhar","selecione um roteiro aprovado e abra o menu Documento (PDF ou Imprimir); depois da aprovação, o botão Compartilhar fica visível ao lado"),
("preservar também os dados novos da V42","preservar também OT, roteiros e registros de execução"),
("Tabelas longas mostram 25 linhas por página","Tabelas longas são divididas em páginas"),
("expanda Capacidade ajustável por oficina","expanda Capacidade ajustável por oficina (inclusive Refrigeração, que começa sem técnicos cadastrados)"),
("Abra Planejamento → Relatório semanal e selecione a semana desejada.","Abra Planejamento → Relatório semanal e selecione a semana desejada. As folhas de cada equipe e oficina ficam recolhidas: clique no título ou em Abrir todas. A impressão sai sempre completa."),
("No Kanban, a borda colorida identifica a oficina","No Kanban, cada coluna do dia tem rolagem própria e a borda colorida identifica a oficina"),
("O botão “?” no cabeçalho abre o manual","O botão Orientações, à direita da barra de páginas, mostra ou oculta os textos explicativos de cada página. O botão “?” no cabeçalho abre o manual"),
("Veja o passo a passo do <b>Gestor, Supervisor e Encarregado</b>","Veja o passo a passo do <b>Gestor, Supervisor, Encarregado e Secretaria de OS</b>"),
("Clique em <b>Gerar PDF</b> para baixar o arquivo; <b>Compartilhar</b> usa","Abra <b>Documento → PDF</b> para baixar o arquivo; <b>Compartilhar</b> (visível depois da aprovação) usa"),
("Use PDF ou Imprimir se precisar arquivar a programação.","Use o menu Documento (PDF ou Imprimir) se precisar arquivar a programação."),
("Gere o PDF ou compartilhe pelo WhatsApp do celular; a impressão é opcional.","Abra Documento → PDF ou use Compartilhar pelo WhatsApp do celular; a impressão é opcional."),
("Alterações não eliminam OS e exigem verificar roteiros previamente aprovados.</div>","Alterações não eliminam OS e exigem verificar roteiros previamente aprovados.</div><div class=\"v554-guidance\"><strong>V55.8 a V55.10 · Oficinas, leitura e documentos</strong> <b>Refrigeração é uma oficina como as demais:</b> entra na mesma programação, usa a prioridade GUT original e aparece no filtro <b>Oficina = Refrigeração</b>; a antiga página própria saiu do Planejamento. As preventivas de refrigeração continuam <b>adiadas</b>, visíveis no passivo. Informe os técnicos de refrigeração em <b>Planejamento → Profissionais → Simulador de capacidade</b>. Os indicadores mostram o <b>Total pendente</b> de todas as oficinas, e Resultados apresenta o avanço <b>por oficina</b>. <b>Leitura:</b> os textos explicativos ficam recolhidos; use o botão <b>Orientações</b> para exibi-los. Na Agenda diária, os roteiros aparecem em duas colunas e PDF/Imprimir ficam no menu <b>Documento</b>; o Kanban rola por coluna; o Relatório semanal recolhe as folhas por equipe e oficina; o Resumo mostra as duas primeiras frentes de cada oficina, com <b>Ver todas</b>.</div>"),
("<b>A Agenda diária permanece na Execução</b>, para conferência, aprovação e compartilhamento, não sendo duplicada na Mobilização.</p></section>","<b>A Agenda diária permanece na Execução</b>, para conferência, aprovação e compartilhamento, não sendo duplicada na Mobilização.</p><p><b>Atualização (V55.8 a V55.10):</b> a Refrigeração segue o mesmo fluxo das demais oficinas (programação, GUT original, filtro por oficina); as preventivas continuam adiadas. Na Agenda diária, PDF e Imprimir ficam no menu <b>Documento</b>, e <b>Compartilhar</b> aparece somente depois da aprovação. Os textos explicativos de cada página podem ser exibidos pelo botão <b>Orientações</b>.</p></section>"),
]
for a,b in T: tail=rep(tail,a,b,a[:30])

patch=r'''<style id="sgm-v5510-telas">
/* V55.10 — 1) menu Documento nos roteiros */
.sgm-doc{position:relative;display:inline-block}
.sgm-doc>summary{list-style:none;cursor:pointer;user-select:none}
.sgm-doc>summary::-webkit-details-marker{display:none}
.sgm-doc>summary::after{content:" ▾";font-size:10px}
.sgm-doc[open]>summary::after{content:" ▴"}
.sgm-doc-menu{position:absolute;right:0;bottom:calc(100% + 6px);z-index:30;display:grid;gap:4px;min-width:170px;padding:6px;background:#fff;border:1px solid #cfdbe5;border-radius:10px;box-shadow:0 10px 28px #13283b33}
.sgm-doc-menu>button{width:100%;text-align:left;justify-content:flex-start}
/* 2a) Kanban: rolagem por coluna (a página cabe na tela) */
@media screen and (min-width:1100px){
 #content .v545-column-body{max-height:calc(100vh - 250px);overflow-y:auto;scrollbar-width:thin}
}
/* 2b) Relatório semanal: folhas recolhíveis (a impressão continua completa) */
@media screen{
 .weeklySheet.sgm-recolhivel>h3:first-of-type{cursor:pointer;user-select:none;position:relative;padding-left:22px}
 .weeklySheet.sgm-recolhivel>h3:first-of-type::before{content:"▾";position:absolute;left:2px;color:#0b6f9e}
 .weeklySheet.sgm-recolhido>h3:first-of-type::before{content:"▸"}
 .weeklySheet.sgm-recolhido>*:not(h3:first-of-type){display:none!important}
 .weeklySheet.sgm-recolhido{padding-top:12px!important;padding-bottom:12px!important;min-height:0!important}
 .weeklySheet.sgm-recolhido>h3:first-of-type{margin:0!important}
 #sgmSemanalBarra{display:flex;gap:8px;align-items:center;justify-content:flex-end;margin:10px 0}
 #sgmSemanalBarra small{margin-right:auto;color:#55707f}
}
/* 3) Resumo: só as duas primeiras frentes de cada oficina */
.firstoffice.sgm-mais-recolhido>.firstline:nth-of-type(n+3){display:none}
.sgm-frentes-mais{margin-top:6px;font-size:12px;font-weight:700;color:#0b5f86;background:none;border:0;padding:4px 0;cursor:pointer}
.sgm-frentes-mais:hover{text-decoration:underline}
</style>
<script id="sgm-v5510-telas-js">
(function(){
 const abertas=new Set();
 function documento(){
  document.querySelectorAll('.v47-route-card .v47-actions:not([data-sgm-doc])').forEach(a=>{
   a.dataset.sgmDoc='1';
   const pdf=a.querySelector('[data-v42-pdf]'),imp=a.querySelector('[data-v42-print]'),comp=a.querySelector('[data-v42-share]');
   const itens=[pdf,imp].filter(Boolean);if(comp&&comp.disabled)itens.push(comp);
   if(itens.length<2)return;
   const d=document.createElement('details');d.className='sgm-doc';
   const sm=document.createElement('summary');sm.className='secondary';sm.textContent='Documento';sm.setAttribute('role','button');
   const menu=document.createElement('div');menu.className='sgm-doc-menu';
   itens.forEach(b=>menu.appendChild(b));
   d.append(sm,menu);
   a.appendChild(d);
   if(comp&&!comp.disabled)a.appendChild(comp);
  });
 }
 function semanal(){
  const out=document.getElementById('weeklyOutput');if(!out)return;
  const folhas=[...out.querySelectorAll(':scope>.weeklySheet')];if(!folhas.length)return;
  folhas.forEach(f=>{if(f.classList.contains('sgm-recolhivel'))return;f.classList.add('sgm-recolhivel');
   const h=f.querySelector(':scope>h3');const k=h?h.textContent.trim():'';if(!abertas.has(k))f.classList.add('sgm-recolhido');});
  if(!document.getElementById('sgmSemanalBarra')){
   const b=document.createElement('div');b.id='sgmSemanalBarra';
   b.innerHTML='<small>'+folhas.length+' folhas (equipe · oficina). Clique no título para abrir. A impressão sai completa.</small><button type="button" class="secondary" data-sgm-semanal="abrir">Abrir todas</button><button type="button" class="secondary" data-sgm-semanal="fechar">Recolher todas</button>';
   out.parentNode.insertBefore(b,out);
  }
 }
 function milhar(){document.querySelectorAll('#content .teamfig>strong').forEach(e=>{const t=e.textContent.trim();if(/^\d{4,}$/.test(t))e.textContent=Number(t).toLocaleString('pt-BR')})}
 function frentes(){
  document.querySelectorAll('#content .firstoffice:not([data-sgm-frentes])').forEach(o=>{
   o.dataset.sgmFrentes='1';const n=o.querySelectorAll(':scope>.firstline').length;if(n<=2)return;
   o.classList.add('sgm-mais-recolhido');
   const b=document.createElement('button');b.type='button';b.className='sgm-frentes-mais';b.textContent='Ver todas as '+n+' frentes';
   b.onclick=()=>{const r=o.classList.toggle('sgm-mais-recolhido');b.textContent=r?'Ver todas as '+n+' frentes':'Mostrar só as 2 primeiras'};
   o.appendChild(b);
  });
 }
 document.addEventListener('click',e=>{
  const h=e.target.closest&&e.target.closest('#weeklyOutput>.weeklySheet.sgm-recolhivel>h3:first-of-type');
  if(h){const f=h.parentElement,k=h.textContent.trim();if(f.classList.toggle('sgm-recolhido'))abertas.delete(k);else abertas.add(k);return;}
  const t=e.target.closest&&e.target.closest('[data-sgm-semanal]');
  if(t){const abrir=t.dataset.sgmSemanal==='abrir';document.querySelectorAll('#weeklyOutput>.weeklySheet.sgm-recolhivel').forEach(f=>{const k=(f.querySelector(':scope>h3')||{}).textContent?.trim()||'';f.classList.toggle('sgm-recolhido',!abrir);abrir?abertas.add(k):abertas.delete(k)});return;}
  document.querySelectorAll('details.sgm-doc[open]').forEach(d=>{if(!d.contains(e.target))d.open=false});
  if(e.target.closest&&e.target.closest('.sgm-doc-menu>button')){const d=e.target.closest('details.sgm-doc');if(d)setTimeout(()=>{d.open=false},0)}
 });
 let q=0;
 new MutationObserver(()=>{cancelAnimationFrame(q);q=requestAnimationFrame(()=>{documento();semanal();frentes();milhar()})}).observe(document.body,{childList:true,subtree:true});
 documento();semanal();frentes();milhar();
})();
</script>
'''
i=tail.rfind('</body>');tail=tail[:i]+patch+tail[i:]
assert data==s[m.end():e]
open(dst,'w',encoding='utf-8').write(head+data+tail);print('ok')
