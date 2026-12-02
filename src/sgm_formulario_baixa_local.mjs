// Etapa 3D.13B — baixa de OS pelo cabeçalho EXTERNO à interface original V55.7.
// A consulta e a escrita usam exclusivamente RPCs autorizadas no PostgreSQL LOCAL.
// Sem token, credencial ou chave embutidos no iframe legado.
import {consultarAlvosExecucaoLocal} from './sgm_consulta_alvos_execucao_local.mjs';
import {encerrarOSLocal} from './sgm_baixa_os_local.mjs';

const $ = id => document.getElementById(id);
const hojeLocal = () => {
  const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};

export function selecionarElegiveisBaixa(itens,hoje=hojeLocal()) {
  if(!Array.isArray(itens)) throw Error('SGM: resposta de alvos invalida.');
  return itens.filter(i=>i && i.day<=hoje && i.os_state!=='concluida' &&
    i.last_outcome==='concluida' && Number.isSafeInteger(i.revision) && i.revision>0 &&
    Number.isSafeInteger(i.os_revision) && i.os_revision>0);
}
export function descreverAlvoBaixa(item) {
  return `${item.day.split('-').reverse().join('/')} · ${item.team} / ${item.office} · OS ${item.os_id} · ${item.title}`;
}
export function prepararFormularioBaixa({obterContexto,avisar,atualizarAposSalvar}) {
  const b=$('abrirBaixa'),d=$('dialogoBaixa'),f=$('formBaixa'),alvo=$('alvoBaixa');
  const nota=$('notaBaixa'),conf=$('confirmarBaixa'),salvar=$('salvarBaixa');
  const cancelar=$('cancelarBaixa'),status=$('statusBaixa');
  if([b,d,f,alvo,nota,conf,salvar,cancelar,status].some(x=>!x))
    throw Error('SGM: formulario de baixa nao encontrado no piloto local.');
  let lista=[],gravando=false,requisicao=null,consulta=0;
  const informar=(s,erro=false)=>{status.textContent=s;status.dataset.error=String(erro);};
  const obterSelecionado=()=>lista[Number(alvo.value)];
  const invalidar=()=>{requisicao=null;};
  const ocultar=()=>{if(!gravando && d.open)d.close();consulta++;invalidar();};
  b.addEventListener('click',async()=>{
    if(gravando)return;
    const ctx=obterContexto();if(!ctx?.client || !ctx.campaignId)return;
    const consultaAtual=++consulta;
    b.disabled=true;avisar('Consultando OS aptas à baixa no PostgreSQL LOCAL…');
    try{
      const dados=await consultarAlvosExecucaoLocal(ctx.client,ctx.campaignId,ctx.from,ctx.to);
      const vigente=obterContexto();
      if(consultaAtual!==consulta || vigente?.session!==ctx.session ||
        vigente?.campaignId!==ctx.campaignId)return;
      lista=selecionarElegiveisBaixa(dados);
      if(!lista.length){
        avisar('Nenhuma OS apta à baixa. É necessário primeiro registrar “Atendimento realizado” em um roteiro aprovado.',true);
        return;
      }
      alvo.replaceChildren();
      lista.forEach((item,i)=>{
        const o=document.createElement('option');o.value=String(i);o.textContent=descreverAlvoBaixa(item);
        alvo.append(o);
      });
      f.reset();alvo.selectedIndex=0;nota.value='';conf.checked=false;invalidar();
      informar('Baixa definitiva: confirma a conclusão da OS. Não confundir com apontamento de execução.');
      d.showModal();
      avisar(`${lista.length} OS apta(s) à baixa encontradas no PostgreSQL LOCAL. Dados fictícios.`);
    }catch(e){
      if(consultaAtual===consulta)avisar(e.message,true);
    }finally{b.disabled=false;}
  });
  alvo.addEventListener('change',invalidar);
  nota.addEventListener('input',invalidar);
  conf.addEventListener('change',invalidar);
  cancelar.addEventListener('click',ocultar);
  f.addEventListener('submit',async ev=>{
    ev.preventDefault();if(gravando)return;
    const ctx=obterContexto(),item=obterSelecionado();
    if(!ctx?.client || !ctx.campaignId || !item){informar('Sessão ou OS indisponível.',true);return;}
    if(!conf.checked){informar('Confirme expressamente a baixa definitiva da OS.',true);return;}
    if(!nota.value.trim()){informar('Informe justificativa da conclusão.',true);return;}
    const entrada={campaignId:ctx.campaignId,workOrderId:item.work_order_id,
      osId:item.os_id,note:nota.value.trim(),expectedOTRevision:item.revision,
      expectedOSRevision:item.os_revision};
    const assinatura=JSON.stringify(entrada);
    // Se a resposta de rede falhar, reenvio identico conserva a chave idempotente.
    if(!requisicao || requisicao.assinatura!==assinatura)
      requisicao={assinatura,id:crypto.randomUUID()};
    entrada.requestId=requisicao.id;
    gravando=true;salvar.disabled=cancelar.disabled=b.disabled=true;
    informar('Registrando baixa definitiva no PostgreSQL LOCAL…');
    try{
      const res=await encerrarOSLocal(ctx.client,entrada);
      const atual=obterContexto();
      if(atual?.session!==ctx.session || atual?.campaignId!==ctx.campaignId)return;
      const texto=res.changed
        ? `OS ${res.os_id} encerrada no PostgreSQL LOCAL · OT ${res.ot_state==='concluida'?'concluída':'em execução'} · revisão ${res.ot_revision}.`
        : `Baixa da OS ${res.os_id} já confirmada anteriormente; nenhuma duplicidade criada.`;
      informar(texto);avisar(texto);
      // Nunca transformar falha de refresh em mensagem de falha da baixa já gravada.
      try {await atualizarAposSalvar();}
      catch {avisar(`${texto} A atualização visual falhou: recarregue a página para consultar o estado persistido.`,true);}
      invalidar();d.close();
    }catch(e){
      informar(`${e.message} Em caso de incerteza, confira a auditoria antes de tentar novamente.`,true);
      avisar(e.message,true);
    }finally{gravando=false;salvar.disabled=cancelar.disabled=b.disabled=false;}
  });
  return {fechar:ocultar};
}
