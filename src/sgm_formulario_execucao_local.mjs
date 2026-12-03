// Etapa 3D.12B. Controle visual externo ao iframe original V55.7.
// Nenhum JWT, chave ou credencial entra no HTML legado.
import {consultarAlvosExecucaoLocal} from './sgm_consulta_alvos_execucao_local.mjs';
import {registrarAtendimentoLocal} from './sgm_apontamento_execucao_local.mjs';

const $=id=>document.getElementById(id);
const dataHoje=()=>{
  const d=new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};
const addDays=(dia,n)=>{
  const [y,m,d]=dia.split('-').map(Number);
  return new Date(Date.UTC(y,m-1,d+n)).toISOString().slice(0,10);
};
const rotuloResultado=Object.freeze({
  visita:'Visita técnica (sem baixa de OS)',
  parcial:'Execução parcial (exige justificativa)',
  concluida:'Atendimento realizado (NÃO baixa OS)',
  nao_executada:'Não executado (exige justificativa)',
});
const podeApontar=(item,hoje)=> item.day<=hoje && hoje<=addDays(item.day,30) &&
  item.os_state!=='concluida';
export function selecionarApontaveis(alvos,hoje=dataHoje()){
  return alvos.filter(item=>podeApontar(item,hoje));
}
export function textoAlvo(item){
  return `${item.day.split('-').reverse().join('/')} · ${item.team} / ${item.office} · ${item.location} · ${item.os_id}`;
}
export function prepararFormularioExecucao({obterContexto,avisar,atualizarAposSalvar}){
  const botao=$('abrirExecucao'),dialogo=$('dialogoExecucao'),form=$('formExecucao');
  const alvo=$('alvoExecucao'),dia=$('dataExecucao'),resultado=$('resultadoExecucao');
  const nota=$('notaExecucao'),inicio=$('inicioExecucao'),fim=$('fimExecucao');
  const enviar=$('salvarExecucao'),cancelar=$('cancelarExecucao'),status=$('statusExecucao');
  if([botao,dialogo,form,alvo,dia,resultado,nota,inicio,fim,enviar,cancelar,status].some(x=>!x))
    throw Error('SGM: formulario de execucao nao encontrado na pagina de homologacao.');
  let itens=[],emEnvio=false,requisicao=null;
  const informar=(mensagem,erro=false)=>{status.textContent=mensagem;status.dataset.error=String(erro);};
  const selecionado=()=>itens[Number(alvo.value)];
  const ajustarDia=()=>{
    const item=selecionado();if(!item)return;
    const hoje=dataHoje();
    dia.min=item.day;dia.max=addDays(item.day,30)<hoje?addDays(item.day,30):hoje;
    dia.value=dia.max;
    requisicao=null;
  };
  botao.addEventListener('click',async()=>{
    if(emEnvio)return;
    const contexto=obterContexto();
    if(!contexto?.client || !contexto.campaignId)return;
    botao.disabled=true;avisar('Consultando vínculos OT/OS autorizados no PostgreSQL LOCAL…');
    try{
      const dados=await consultarAlvosExecucaoLocal(contexto.client,contexto.campaignId,
        contexto.from,contexto.to);
      const hoje=dataHoje();itens=selecionarApontaveis(dados,hoje);
      if(!itens.length){avisar('Não existem OS de roteiros aprovados disponíveis para apontamento na data atual.',true);return;}
      alvo.replaceChildren();
      itens.forEach((item,i)=>{
        const opcao=document.createElement('option');opcao.value=String(i);
        opcao.textContent=textoAlvo(item);alvo.append(opcao);
      });
      resultado.replaceChildren();
      for(const [chave,label] of Object.entries(rotuloResultado)){
        const opcao=document.createElement('option');opcao.value=chave;opcao.textContent=label;resultado.append(opcao);
      }
      form.reset();
      alvo.selectedIndex=0;resultado.value='visita';nota.value='';inicio.value='';fim.value='';
      ajustarDia();requisicao=null;
      informar('Selecione o atendimento e confirme. A OS não será encerrada automaticamente.');
      dialogo.showModal();
      avisar(`${dados.length} vínculo(s) de OS em roteiros aprovados consultados. Somente dados fictícios.`);
    }catch(e){avisar(e.message,true);}finally{botao.disabled=false;}
  });
  alvo.addEventListener('change',ajustarDia);
  for(const el of [dia,resultado,nota,inicio,fim])el.addEventListener('change',()=>{requisicao=null;});
  cancelar.addEventListener('click',()=>{if(!emEnvio)dialogo.close();});
  form.addEventListener('submit',async ev=>{
    ev.preventDefault();
    if(emEnvio)return;
    const ctx=obterContexto(),item=selecionado();
    if(!ctx?.client || !ctx.campaignId || !item){informar('Sessão ou OT indisponível.',true);return;}
    if(dia.value<dataHoje() && dia.value<item.day){informar('Dia anterior à programação não é permitido.',true);return;}
    if(dia.value>dataHoje() || dia.value>addDays(item.day,30) || dia.value<item.day){
      informar('Data fora da janela autorizada.',true);return;
    }
    const payload={campaignId:ctx.campaignId,workOrderId:item.work_order_id,
      osId:item.os_id,workDay:dia.value,outcome:resultado.value,
      note:nota.value,startedAt:inicio.value||null,endedAt:fim.value||null,
      expectedRevision:item.revision};
    const assinatura=JSON.stringify(payload);
    // Repetir apos falha de rede usa o mesmo request_id, evitando dupla gravacao.
    if(!requisicao || requisicao.assinatura!==assinatura)
      requisicao={assinatura,id:crypto.randomUUID()};
    payload.requestId=requisicao.id;
    emEnvio=true;enviar.disabled=cancelar.disabled=botao.disabled=true;
    informar('Registrando atendimento no PostgreSQL LOCAL…');
    try{
      const retorno=await registrarAtendimentoLocal(ctx.client,payload);
      if(!retorno.changed) informar('Requisição já registrada anteriormente: nenhuma duplicidade criada.');
      else informar(`Apontamento ${retorno.entry_id} confirmado. OS ${item.os_id} permanece aberta.`);
      await atualizarAposSalvar();
      avisar(`Atendimento ${retorno.entry_id} registrado · OT revisão ${retorno.work_order_revision} · OS não encerrada.`);
      requisicao=null;
      dialogo.close();
    }catch(e){
      informar(e.message+' Em caso de dúvida, não gere outra requisição antes de conferir a auditoria.',true);
      avisar(e.message,true);
    }finally{
      emEnvio=false;enviar.disabled=cancelar.disabled=botao.disabled=false;
    }
  });
  return {fechar:()=>{if(!emEnvio&&dialogo.open)dialogo.close();requisicao=null;}};
}
