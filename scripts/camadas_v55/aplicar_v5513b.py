import re,sys
src,dst=sys.argv[1],sys.argv[2]
s=open(src,encoding='utf-8').read()
m=re.search(r'<script id="data"[^>]*>',s); e=s.find('</script>',m.end())
head,data,tail=s[:m.end()],s[m.end():e],s[e:]
def rep(txt,old,new,where):
    c=txt.count(old); assert c==1,(where,c); return txt.replace(old,new)
# 1) Sem eval: acesso explícito às variáveis de aviso (compatível com CSP sem 'unsafe-eval').
tail=rep(tail,"""const read=n=>{try{return eval(n)}catch(e){return undefined}};
const clear=n=>{try{eval(n+"=''")}catch(e){}};""",
"""// V55.13 — sem eval(): a política de segurança da versão com banco bloqueia eval.
const ACESSO_AVISOS={
  sdiNotice:[()=>sdiNotice,v=>{sdiNotice=v}],
  kanbanMessage:[()=>kanbanMessage,v=>{kanbanMessage=v}],
  tripNotice:[()=>tripNotice,v=>{tripNotice=v}],
  perfMsg:[()=>perfMsg,v=>{perfMsg=v}],
  backupMessage:[()=>backupMessage,v=>{backupMessage=v}]
};
const read=n=>{try{return ACESSO_AVISOS[n]?.[0]()}catch(e){return undefined}};
const clear=n=>{try{ACESSO_AVISOS[n]?.[1]('')}catch(e){}};""",'eval')
# 2) Versão com banco: sem lembrete de backup (os dados ficam no PostgreSQL).
tail=rep(tail,"function temRegistros(){try{","function temRegistros(){if(typeof D!=='undefined'&&D.integration)return false;try{",'backup')
# 3) Versão com banco: data de início só para consulta até virar parâmetro compartilhado.
tail=rep(tail,"const podeAlterar=()=>typeof v42Role!=='function'||v42Role()==='Gestor';",
 "const modoBanco=()=>typeof D!=='undefined'&&!!D.integration;\n const podeAlterar=()=>!modoBanco()&&(typeof v42Role!=='function'||v42Role()==='Gestor');",'inicio')
tail=rep(tail,"<p>Somente o gestor pode alterar esta data.</p>",
 "<p>${modoBanco()?'Na versão com banco, a data segue a programação gravada. A alteração será liberada como parâmetro compartilhado, somente para o gestor.':'Somente o gestor pode alterar esta data.'}</p>",'inicio-texto')
assert 'return eval(' not in tail and 'eval(n' not in tail
open(dst,'w',encoding='utf-8').write(head+data+tail);print('ok')
