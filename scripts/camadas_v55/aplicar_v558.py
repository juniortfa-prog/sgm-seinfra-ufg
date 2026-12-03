import re,sys
src,dst=sys.argv[1],sys.argv[2]
s=open(src,encoding='utf-8').read()
m=re.search(r'<script id="data"[^>]*>',s); e=s.find('</script>',m.end())
head,data,tail=s[:m.end()],s[m.end():e],s[e:]
def rep(txt,old,new,where):
    pat=re.compile(r'\s+'.join(re.escape(w) for w in old.split()))
    ms=list(pat.finditer(txt))
    assert len(ms)==1,(where,old[:60],len(ms))
    a,b=ms[0].span()
    return txt[:a]+new+txt[b:]
# 1) Refrigeração passa a ser oficina da divisão Predial (preserva divisão de origem)
tail=rep(tail,"const D=JSON.parse(document.getElementById('data').textContent);",
 "const D=JSON.parse(document.getElementById('data').textContent);/* V55.8 — Refrigeração é oficina comum da manutenção: mesma programação, GUT original e filtros. A divisão de origem fica em sourceDiv. */for(const r of D.rows){if(r.office==='Refrigeração'&&r.div==='Equipamentos'){r.sourceDiv=r.div;r.div='Predial';}}",'parse')
# 2) Preventivas de refrigeração continuam adiadas
tail=rep(tail,"function v543DeferredRefrig(r){  if(!isRefrigOperational(r))return false;",
 "function v543DeferredRefrig(r){  if(!(r.office==='Refrigeração'&&isOperational(r)))return false;",'deferred')
# 3) Menu: remove a página própria de Refrigeração
tail=rep(tail,",[13,'Refrigeração'],[14,'Viagens']",",[14,'Viagens']",'nav')
# 4) Cartão total e rótulos de escopo
tail=rep(tail,"['Total pendente',active.length,`Predial ${fmt(op.length)} + Refrigeração ${fmt(refActive.length)}`,'info','stack']",
 "['Total pendente',active.length,'Todas as oficinas, inclusive refrigeração','info','stack']",'kpi')
tail=rep(tail,"${F.div==='Predial'&&filtered.some(r=>r.office==='Refrigeração')?'Predial + Refrigeração':(F.div||'Todas as divisões')}",
 "${F.div==='Predial'?'Oficinas da manutenção':(F.div||'Todas as divisões')}",'escopo')
# 5) PDF executivo: sem os cartões separados
tail=rep(tail,"· Predial + Refrigeração</div></div></header><div class=\"grid\">${m.map(",
 "· Todas as oficinas</div></div></header><div class=\"grid\">${m.filter((x,i)=>i>1).map(",'pdf')
# 6) Resultados (conciliação): sem separar predial x refrigeração
tail=rep(tail,"[['all','Predial + Refrigeração'],['predial','Somente predial'],['refrig','Somente refrigeração']]",
 "[['all','Todas as oficinas']]",'v546sel')
tail=rep(tail,"${summary(part.predial.length,'OS prediais pendentes')}<b class=\"v546-sign\">+</b>${summary(part.refrig.length,'OS de refrigeração pendentes')}<b class=\"v546-sign\">=</b>",
 "",'v546eq')
# 6b) Resultados: avanço por oficina (refrigeração como uma oficina entre as demais)
tail=rep(tail,"<h3>Avanço por especialidade — referência fixa versus saldo</h3>",
 "<h3>Avanço por oficina — referência fixa versus saldo</h3>",'v549h3')
tail=rep(tail,"${line('Manutenção predial',x.pAll.length,x.pDone.length)}${line('Refrigeração',x.rAll.length,x.rDone.length)}${line('TOTAL',x.all.length,x.done.length)}",
 "${[...group(x.all,r=>r.office||'Sem oficina')].sort((a,b)=>b[1].length-a[1].length||a[0].localeCompare(b[0],'pt-BR')).map(([o,rs])=>line(o,rs.length,rs.filter(isClosed).length)).join('')}${line('TOTAL',x.all.length,x.done.length)}",'v549lines')
# 7) Título
head=rep(head,"Sistema de Gestão da Manutenção · V55.7.1</title>","Sistema de Gestão da Manutenção · V55.8</title>",'title')
# 8) Estilo + bloqueio da aba 13 (links antigos ou estado salvo)
patch='''<style id="sgm-v558-refrigeracao-oficina">
/* V55.8 — sem cartões separados de predial e refrigeração (o Total pendente já soma todas as oficinas). */
#headerMetrics .headerMetric[data-v39-kpi="0"],#headerMetrics .headerMetric[data-v39-kpi="1"]{display:none!important}
@media (min-width:731px){#headerMetrics{grid-template-columns:repeat(5,minmax(0,1fr))!important}}
#v546-div{display:none}#v546-div+*{display:none}
</style>
<script id="sgm-v558-refrigeracao-oficina-js">
/* V55.8 — a antiga página "Refrigeração" (aba 13) deixa de existir; o filtro Oficina = Refrigeração a substitui. */
(function(){const antigo=v42CanTab;v42CanTab=function(t){return t!==13&&antigo(t)};if(tab===13){tab=0;render();}})();
</script>
'''
i=tail.rfind('</body>'); assert i>0
tail=tail[:i]+patch+tail[i:]
assert data==s[m.end():e]
open(dst,'w',encoding='utf-8').write(head+data+tail)
print('ok')
