import re,sys
src,dst=sys.argv[1],sys.argv[2]
s=open(src,encoding='utf-8').read()
m=re.search(r'<script id="data"[^>]*>',s); e=s.find('</script>',m.end())
head,data,tail=s[:m.end()],s[m.end():e],s[e:]
old="Sistema de Gestão da Manutenção · V55.7</title>"; assert head.count(old)==1
head=head.replace(old,"Sistema de Gestão da Manutenção · V55.7.1</title>")
patch='''<style id="sgm-v5571-kpi-sem-corte">
/* V55.7.1 — indicadores superiores: impede que o número seja cortado quando o rótulo tem palavras longas. */
body[data-v52="compact"] .headerMetric{grid-template-columns:minmax(0,1fr) auto}
body[data-v52="compact"] .headerMetric>strong{white-space:nowrap;justify-self:end}
@media (min-width:731px) and (max-width:920px),(min-width:1321px) and (max-width:1680px){
 body[data-v52="compact"] .headerMetric{grid-template-columns:minmax(0,1fr);grid-template-rows:1fr auto;row-gap:6px;align-items:start}
 body[data-v52="compact"] .headerMetric>strong{justify-self:start;align-self:end;grid-row:2}
}
</style>
'''
i=tail.rfind('</body>');tail=tail[:i]+patch+tail[i:]
open(dst,'w',encoding='utf-8').write(head+data+tail);print('ok')
