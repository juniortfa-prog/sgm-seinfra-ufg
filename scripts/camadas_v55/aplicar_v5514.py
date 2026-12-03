# V55.14 — data de início do serviço como parâmetro do banco (versão com banco)
# e textos da versão com banco (rodapé). Mantém o comportamento local intacto.
import re,sys
src,dst=sys.argv[1],sys.argv[2]
s=open(src,encoding='utf-8').read()
m=re.search(r'<script id="data"[^>]*>',s); e=s.find('</script>',m.end())
head,data,tail=s[:m.end()],s[m.end():e],s[e:]
def rep(txt,old,new,where):
    c=txt.count(old); assert c==1,(where,c); return txt.replace(old,new)

# 1) Confirmação: no modo banco vem do parâmetro gravado (não do navegador).
tail=rep(tail," const confirmado=()=>!!settings.start&&LS.get(KEY)===settings.start;",
""" // V55.14 — no modo banco, a data de início é um parâmetro único gravado no PostgreSQL.
 const inicioBanco=()=>{const I=typeof D!=='undefined'&&D.integration;return I&&/^\\d{4}-\\d{2}-\\d{2}$/.test(I.serviceStart||'')?I:null};
 const confirmado=()=>{const I=inicioBanco();if(I)return !!I.startConfirmed&&settings.start===I.serviceStart;return !!settings.start&&LS.get(KEY)===settings.start};""",'confirmado')

# 2) Quem altera: local = gestor; banco = somente quando o servidor informar (gestor).
tail=rep(tail," const podeAlterar=()=>!modoBanco()&&(typeof v42Role!=='function'||v42Role()==='Gestor');",
 " const podeAlterar=()=>modoBanco()?!!(inicioBanco()&&D.integration.startEditable===true):(typeof v42Role!=='function'||v42Role()==='Gestor');",'podeAlterar')

# 3) Texto para quem só consulta.
tail=rep(tail,"${modoBanco()?'Na versão com banco, a data segue a programação gravada. A alteração será liberada como parâmetro compartilhado, somente para o gestor.':'Somente o gestor pode alterar esta data.'}",
 "${modoBanco()?(inicioBanco()?'A data é gravada no banco e vale para todos. Somente o gestor pode alterá-la.':'A data de início ainda não foi definida no banco.'):'Somente o gestor pode alterar esta data.'}",'texto-consulta')

# 4) Aplicar: no modo banco, pede a gravação à página principal (RPC com login).
tail=rep(tail,"""  if(!iso||!/^\\d{4}-\\d{2}-\\d{2}$/.test(iso)){erro.textContent='Informe uma data válida.';erro.hidden=false;return}
  if(iso!==settings.start){""",
"""  if(!iso||!/^\\d{4}-\\d{2}-\\d{2}$/.test(iso)){erro.textContent='Informe uma data válida.';erro.hidden=false;return}
  if(modoBanco()){
   if(!podeAlterar()){erro.textContent='Somente o gestor pode alterar esta data.';erro.hidden=false;return}
   const dow=new Date(iso+'T12:00:00').getDay();
   if(dow===0||dow===6){erro.textContent='Escolha um dia útil (segunda a sexta).';erro.hidden=false;return}
   const antes=aprovadosAntes(iso);
   if(iso!==settings.start&&antes.length){const msg=`${antes.length} roteiro(s) já aprovado(s) ficarão com data anterior ao novo início (${br(iso)}). Eles mantêm a data e a aprovação. Confirmar a nova data?`;
    let sim=true;try{sim=typeof uiConfirm==='function'?await uiConfirm(msg):confirm(msg)}catch(e){sim=false}if(!sim)return}
   const bt=document.querySelector('[data-sgm-inicio-aplicar]');if(bt)bt.disabled=true;
   erro.textContent='Gravando no banco…';erro.hidden=false;
   parent.postMessage({type:'SGM_INICIO_SOLICITAR_V5514',data:iso,confirmado:!!(ok&&ok.checked),revisao:Number(D.integration.startRevision)||0},'*');
   return;
  }
  if(iso!==settings.start){""",'aplicar')

# 5) Resposta da página principal + carga inicial da data gravada.
tail=rep(tail,""" let q=0;new MutationObserver(()=>{cancelAnimationFrame(q);q=requestAnimationFrame(()=>{selo();faixa()})}).observe(document.body,{childList:true,subtree:true});
 selo();faixa();""",
""" function aplicarBanco(I){
  if(!I||!/^\\d{4}-\\d{2}-\\d{2}$/.test(I.serviceStart||''))return;
  D.integration.serviceStart=I.serviceStart;D.integration.startConfirmed=!!I.startConfirmed;
  D.integration.startRevision=Number(I.revision)||0;
  if(settings.start!==I.serviceStart){try{applyStart(br(I.serviceStart))}catch(e){}}
  const fx=document.getElementById('sgmInicioFaixa');if(fx)fx.remove();try{render()}catch(e){}selo();faixa();
 }
 window.addEventListener('message',ev=>{
  if(ev.source!==parent||!modoBanco()||!ev.data)return;
  if(ev.data.type==='SGM_INICIO_ATUALIZADO_V5514'){fechar();aplicarBanco(ev.data.inicio)}
  else if(ev.data.type==='SGM_INICIO_ERRO_V5514'){
   const er=document.getElementById('sgmInicioErro'),bt=document.querySelector('[data-sgm-inicio-aplicar]');
   const msg=String(ev.data.mensagem||'Não foi possível gravar a data.');
   if(ev.data.inicio)aplicarBanco(ev.data.inicio);
   if(er){er.textContent=msg;er.hidden=false;if(bt)bt.disabled=false}else{try{alert(msg)}catch(e){}}
  }
 });
 {const I=inicioBanco();if(I&&settings.start!==I.serviceStart){try{applyStart(br(I.serviceStart))}catch(e){}}}
 /* Rodapé da versão com banco: os registros não ficam no navegador. */
 if(modoBanco()){for(const sp of document.querySelectorAll('footer span')){if(/salvos neste navegador/.test(sp.textContent))sp.textContent='Versão 55.14 · versão com banco: dados do PostgreSQL, com acesso por perfil'}}
 let q=0;new MutationObserver(()=>{cancelAnimationFrame(q);q=requestAnimationFrame(()=>{selo();faixa()})}).observe(document.body,{childList:true,subtree:true});
 selo();faixa();""",'boot')

# 6) Versão no rodapé (modo local continua dizendo que salva no navegador).
tail=rep(tail,"<span>Versão 55.13 · registros de execução salvos neste navegador — exporte o backup periodicamente</span>",
 "<span>Versão 55.14 · registros de execução salvos neste navegador — exporte o backup periodicamente</span>",'rodape')
head=rep(head,"Sistema de Gestão da Manutenção · V55.13</title>","Sistema de Gestão da Manutenção · V55.14</title>",'titulo')
open(dst,'w',encoding='utf-8').write(head+data+tail);print('ok')
