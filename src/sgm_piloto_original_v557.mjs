// Etapa 3D.5: interface ORIGINAL V55.7 com dados FICTÍCIOS do Supabase local.
// Sem chamadas ao projeto remoto. Escrita permitida apenas via RPC no projeto LOCAL.
import { createClient } from '@supabase/supabase-js';
import { documentoV55 } from './sgm_v55_boot.mjs';
import { consultarProgramacao } from './sgm_programacao_adapter.mjs';
import { montarVisoesProgramacao } from './sgm_visoes_programacao.mjs';
import { CODIGO_CAMPANHA_DEMO, baseFicticiaV557 } from './sgm_piloto_base_v557.mjs';
import { injetarPonteV557 } from './sgm_piloto_ponte_v557.mjs';
import { gravarMovimentoLocal } from './sgm_movimentacao_local.mjs';
import { gravarMovimentoDia, gravarReabertura } from './sgm_kanban_dia_local.mjs';
import { validarContaPiloto, restringirBaseFicticia, CONTAS_TESTE, ETIQUETAS_PERFIS } from './sgm_piloto_escopo_local.mjs';
import { htmlRoteirosDia } from './sgm_piloto_impressao_local.mjs';
import { aprovarRoteiroLocal } from './sgm_aprovacao_roteiro_local.mjs';
import { prepararFormularioExecucao } from './sgm_formulario_execucao_local.mjs';
import { prepararFormularioBaixa } from './sgm_formulario_baixa_local.mjs';
import { calcularBalancoAutorizado, preencherBalancoLocal } from './sgm_balanco_operacional_local.mjs';
import { consultarAlvosExecucaoLocal } from './sgm_consulta_alvos_execucao_local.mjs';
import { consultarAprovacoesLocais } from './sgm_consulta_aprovacoes_local.mjs';
import { prepararPainelAdminLocal, injetarAdministracaoProtegidaV557 } from './sgm_admin_operacional_local.mjs';
import { criarAtalhoAdminLocal } from './sgm_admin_atalho_local.mjs';
import { prepararEstadosOperacionaisV557, injetarEstadoNativoV557, conectarBotaoLoteOriginalV557 } from './sgm_estados_operacionais_v557.mjs';
import { registrarLoteOSLocal } from './sgm_baixa_os_local.mjs';
import { transicionarOTLocal } from './sgm_fluxo_institucional_local.mjs';
import { injetarMetricasNativasV557, validarIndicadoresNativos } from './sgm_metricas_nativas_v557.mjs';

const ENDPOINT = 'http://127.0.0.1:54321';
const KEY = import.meta.env.VITE_SGM_HOMOLOGACAO_LOCAL_KEY;
const $ = id => document.getElementById(id);
const estado = $('estado');
let client, frame, model, canal, campanhaId, perfilAtivo, loading=false, movendo=false, aprovando=false, sessao=0;
let formularioExecucao,formularioBaixa,painelAdmin,atalhoAdmin;
let loteEmAndamento=null;
let transicaoEmAndamento=null,observandoProgramacao=false,temporizadorProgramacao=null;
let temporizadorBalanco=null,numeroConsultaBalanco=0,ultimoBalancoNativo=null,ultimoAlvosOperacionais=null,ultimasAprovacoes=null;
const aviso = (texto, erro=false) => { estado.textContent=texto;estado.dataset.error=String(erro); };

function isoDaData(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function confirmarSomenteLocal() {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(location.origin) ||
      location.hostname!=='127.0.0.1') throw Error('Abra a homologação em http://127.0.0.1.');
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(KEY ?? '')) {
    throw Error('Configure a chave Publishable LOCAL em .env.homologacao.local.');
  }
}

// Só envia agregados validados para o iframe opaco. Jamais envia JWT ou chave.
function enviarBalancoNativo() {
  if(!frame?.contentWindow || !canal || !ultimoBalancoNativo) return;
  frame.contentWindow.postMessage({type:'SGM_PILOTO_BALANCO_AUTORIZADO_V557',
    canal,indicadores:ultimoBalancoNativo.dados,periodo:ultimoBalancoNativo.periodo},'*');
  frame.contentWindow.postMessage({type:'SGM_PILOTO_ESTADOS_OPERACIONAIS_V557',
    canal,estados:ultimoBalancoNativo.estados,indicadores:ultimoBalancoNativo.dados,
    periodo:ultimoBalancoNativo.periodo},'*');
  if(ultimasAprovacoes)frame.contentWindow.postMessage({type:'SGM_PILOTO_APROVACOES_V557',canal,aprovacoes:ultimasAprovacoes},'*');
}
function avisarBalancoNativoIndisponivel() {
  frame?.contentWindow?.postMessage({type:'SGM_PILOTO_BALANCO_INDISPONIVEL_V557',canal},'*');
}
// O indicador é sempre CONSULTADO do PostgreSQL LOCAL por RPC autenticada.
// Atualizacoes concorrem por sessao: resposta antiga nunca substitui a atual.
function agendarBalanco() {
  clearTimeout(temporizadorBalanco);
  const painel=$('balancoLocal'), conteudo=$('balancoConteudo'), estadoBalanco=$('balancoEstado');
  const ordem=++numeroConsultaBalanco;
  ultimoBalancoNativo=null;
  ultimoAlvosOperacionais=null;
  ultimasAprovacoes=null;
  if(!model || !client || !campanhaId || !perfilAtivo){
    painel.hidden=true;
    document.body.classList.remove('sgm-balanco-ativo');
    conteudo.replaceChildren();
    estadoBalanco.textContent='';
    avisarBalancoNativoIndisponivel();
    return;
  }
  painel.hidden=false;
  document.body.classList.add('sgm-balanco-ativo');
  conteudo.replaceChildren();
  estadoBalanco.textContent='Consultando indicadores autorizados no PostgreSQL LOCAL…';
  const versaoSessao=sessao, modelo=model, campanha=campanhaId;
  const inicio=$('inicio').value, fim=$('fim').value;
  temporizadorBalanco=setTimeout(async()=>{
    try {
      // Uma unica consulta autenticada alimenta KPIs, estado de OS/OT e impressao.
      const alvos=await consultarAlvosExecucaoLocal(client,campanha,inicio,fim);
      const aprovacoes=await consultarAprovacoesLocais(client,campanha,inicio,fim,modelo);
      const indicadores=calcularBalancoAutorizado(alvos,modelo);
      const estados=prepararEstadosOperacionaisV557(alvos,modelo);
      if(ordem!==numeroConsultaBalanco || versaoSessao!==sessao ||
         modelo!==model || campanha!==campanhaId || !perfilAtivo)return;
      validarIndicadoresNativos(indicadores);
      preencherBalancoLocal(conteudo,indicadores,[inicio,fim]);
      ultimoBalancoNativo={dados:indicadores,estados,periodo:[inicio,fim]};
      ultimoAlvosOperacionais=alvos;
      ultimasAprovacoes=aprovacoes;
      enviarBalancoNativo();
      estadoBalanco.textContent=`Conferido às ${new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}`;
    }catch(erro){
      if(ordem!==numeroConsultaBalanco || versaoSessao!==sessao ||
         modelo!==model || campanha!==campanhaId)return;
      conteudo.replaceChildren();
      estadoBalanco.textContent=`Indicadores indisponíveis: ${erro.message}`;
      ultimoBalancoNativo=null;
      ultimoAlvosOperacionais=null;
  ultimasAprovacoes=null;
      avisarBalancoNativoIndisponivel();
      // Uma falha de leitura não desfaz gravações já confirmadas.
    }
  },160);
}

function atualizarAprovacao() {
  const seletor=$('roteiroAprovar'),botao=$('aprovar');
  if(!seletor||!botao)return;
  const permitido=Boolean(model&&['gestor','supervisor'].includes(perfilAtivo));
  const disponiveis=permitido ? model.kanban.filter(r=>r.ot.length>0 &&
    ['rascunho','revisar'].includes(r.revisao)) : [];
  const anterior=seletor.value;
  seletor.replaceChildren();
  for(const r of disponiveis){
    const o=document.createElement('option');o.value=r.id;
    o.textContent=`${r.dia.slice(8,10)}/${r.dia.slice(5,7)} · ${r.equipe} · ${r.oficina} · ${r.ot.length} OT`;
    seletor.append(o);
  }
  if(disponiveis.some(r=>r.id===anterior))seletor.value=anterior;
  seletor.hidden=botao.hidden=!permitido;
  seletor.disabled=botao.disabled=aprovando||movendo||!disponiveis.length;
  if(!disponiveis.length&&permitido){
    const o=document.createElement('option');o.value='';o.textContent='Nenhum roteiro pendente com OT';
    seletor.append(o);
  }
  agendarBalanco();
}
async function aprovarRoteiro() {
  if(aprovando||movendo||!model||!campanhaId||
      !['gestor','supervisor'].includes(perfilAtivo))return;
  const id=$('roteiroAprovar').value;
  if(!id){aviso('Selecione um roteiro com OT pendente.',true);return;}
  const versaoSessao=sessao;
  aprovando=true;atualizarAprovacao();
  aviso('Conferindo e aprovando roteiro fictício no PostgreSQL LOCAL…');
  try {
    const {modelo,resultado}=await aprovarRoteiroLocal(client,campanhaId,model,id,
      {from:$('inicio').value,to:$('fim').value});
    if(versaoSessao!==sessao)return;
    model=modelo;
    frame?.contentWindow?.postMessage({type:'SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557',
      canal,programacao:model},'*');
    aviso(`Roteiro fictício aprovado no PostgreSQL LOCAL · revisão ${resultado.revision} · auditoria registrada.`);
  } catch(error) {
    if(versaoSessao!==sessao)return;
    aviso(error.message,true);
    try{
      const dados=await consultarProgramacao(client,campanhaId,$('inicio').value,$('fim').value);
      if(versaoSessao===sessao){
        model=montarVisoesProgramacao(dados);
        frame?.contentWindow?.postMessage({type:'SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557',
          canal,programacao:model},'*');
      }
    }catch{ /* Nao faz segunda escrita nem inventa sucesso. */ }
  } finally {
    aprovando=false;
    if(versaoSessao===sessao) atualizarAprovacao();
  }
}
function enviar() {
  if (!frame?.contentWindow || !model || !canal) return;
  // frame.srcdoc + sandbox sem allow-same-origin => origem opaca. Dados só fictícios;
  // a ponte aceita apenas mensagens do pai, com origem e canal verificados.
  frame.contentWindow.postMessage({type:'SGM_PILOTO_PROGRAMACAO_V557',canal,programacao:model},'*');
  enviarBalancoNativo();
}
async function autenticar() {
  if (!client || loading) return;
  const senha=$('senha').value;
  const email=String($('email').value||'').trim().toLowerCase();
  $('senha').value='';
  if (!senha) {aviso('Informe a senha da conta fictícia local.',true);return;}
  loading=true;$('entrar').disabled=true;
  aviso('Autenticando somente no Supabase local…');
  try {
    if (!Object.hasOwn(CONTAS_TESTE,email))
      throw Error('Somente contas fictícias homologadas são aceitas.');
    const result=await client.auth.signInWithPassword({email,password:senha});
    if (result.error || !result.data?.user || !result.data?.session || result.data.user.is_anonymous) {
      throw Error('A autenticação local falhou. Confira a senha fictícia.');
    }
    const perfil=await client.from('sgm_profiles').select('role,active')
      .eq('user_id',result.data.user.id).maybeSingle();
    if (perfil.error || !perfil.data?.active) {
      throw Error('Perfil ativo não encontrado no PostgreSQL local.');
    }
    validarContaPiloto(email,perfil.data.role);
    if (result.data.user.email?.toLowerCase()!==email) throw Error('Identidade autenticada divergente.');
    perfilAtivo=perfil.data.role;
    sessao++;
    aviso('Consultando a programação fictícia no PostgreSQL local…');
    const campanha=await client.from('sgm_campaigns').select('id')
      .eq('code',CODIGO_CAMPANHA_DEMO).maybeSingle();
    if (campanha.error || !campanha.data?.id) throw Error('Campanha fictícia não encontrada. Use a carga local da Etapa 3D.4.');
    campanhaId=campanha.data.id;
    const inicio=$('inicio').value, fim=$('fim').value;
    const data=await consultarProgramacao(client,campanha.data.id,inicio,fim);
    model=montarVisoesProgramacao(data);
    const { default: referencia }=await import('../referencia/SGM_V55_14_interface_sem_dados.html?raw');
    const base=restringirBaseFicticia(baseFicticiaV557(),model,perfilAtivo);
    const html=conectarBotaoLoteOriginalV557(documentoV55(referencia,base,perfilAtivo));
    canal=crypto.randomUUID();
    const documento=injetarAdministracaoProtegidaV557(
      injetarEstadoNativoV557(
        injetarMetricasNativasV557(injetarPonteV557(html,location.origin,canal),location.origin,canal),
        location.origin,canal,perfilAtivo),
      location.origin,canal,perfilAtivo);
    const iframe=document.createElement('iframe');
    iframe.title='Interface original SGM V55.7 — homologação fictícia';
    iframe.setAttribute('sandbox','allow-scripts');
    iframe.referrerPolicy='no-referrer';
    iframe.srcdoc=documento;
    iframe.addEventListener('load',enviar);
    frame=iframe;
    $('area').replaceChildren(iframe);
    $('area').hidden=false;
    $('login').hidden=true;
    $('sair').hidden=false;
    atalhoAdmin.mostrar(perfilAtivo);
    $('perfilAtivo').textContent=`Perfil: ${ETIQUETAS_PERFIS[perfilAtivo]}`;
    $('perfilAtivo').hidden=false;
    $('imprimir').hidden=false;
    $('abrirExecucao').hidden=perfilAtivo==='secretaria_os';
    $('abrirBaixa').hidden=perfilAtivo==='secretaria_os';
    atualizarAprovacao();
    temporizadorProgramacao=setInterval(()=>void observarProgramacao(),10000);
    aviso(`${ETIQUETAS_PERFIS[perfilAtivo]} · ${model.rotaTotal} roteiros autorizados · ${model.otTotal} OT · somente dados fictícios locais.`);
  } catch(e) {
    model=null;frame=null;canal=null;campanhaId=null;perfilAtivo=null;
    $('perfilAtivo').hidden=true; $('imprimir').hidden=true; $('abrirExecucao').hidden=true;
    $('abrirBaixa').hidden=true;
    atalhoAdmin?.ocultar();
    atualizarAprovacao();
    await client.auth.signOut({scope:'local'}).catch(()=>{});
    aviso(e.message,true);
  } finally {loading=false;$('entrar').disabled=false;}
}
async function sair() {
  sessao++;
  loteEmAndamento=null;
  transicaoEmAndamento=null;
  clearInterval(temporizadorProgramacao);
  $('area').hidden=true;
  $('area').replaceChildren();
  $('login').hidden=false;
  $('sair').hidden=true;
  atalhoAdmin?.ocultar();
  model=null;frame=null;canal=null;campanhaId=null;perfilAtivo=null;
  $('perfilAtivo').hidden=true; $('imprimir').hidden=true; $('abrirExecucao').hidden=true;
  $('abrirBaixa').hidden=true;
  formularioExecucao?.fechar();
  formularioBaixa?.fechar();
  painelAdmin?.fechar();
  atualizarAprovacao();
  await client?.auth.signOut({scope:'local'});
  aviso('Sessão local encerrada.');
}

function publicarProgramacao(dados) {
  model=montarVisoesProgramacao(dados);
  frame.contentWindow.postMessage({type:'SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557',canal,programacao:model},'*');
  atualizarAprovacao();
}

async function observarProgramacao(){
  if(observandoProgramacao||document.hidden||!frame||!model||
     transicaoEmAndamento||loteEmAndamento||movendo||aprovando)return;
  observandoProgramacao=true;
  const anterior=model,versao=sessao;
  try{
    const dados=await consultarProgramacao(client,campanhaId,model.periodo[0],model.periodo[1]);
    if(versao===sessao&&anterior===model&&!transicaoEmAndamento&&!loteEmAndamento&&!movendo&&!aprovando&&
       JSON.stringify(dados.routes.map(r=>r.items))!==JSON.stringify(anterior.kanban.map(r=>r.ot)))
      publicarProgramacao(dados);
  }catch{/* Mantém o último estado confirmado até a próxima leitura. */}
  finally{observandoProgramacao=false;}
}

async function receberTransicaoOT(transicao){
  if(!frame||!model||!client||!campanhaId||!transicao?.requestId)return;
  const versao=sessao,alvo=frame,campanha=campanhaId;
  const vigente=()=>sessao===versao&&frame===alvo&&campanhaId===campanha;
  const responder=(ok,mensagem,conflito=false)=>{
    if(!vigente())return;
    aviso(mensagem,!ok);
    alvo.contentWindow.postMessage({type:'SGM_PILOTO_TRANSICAO_OT_RESULTADO_V557',
      canal,requestId:transicao.requestId,ok,mensagem,conflito},'*');
  };
  if(transicaoEmAndamento){responder(false,'Aguarde a operação anterior.');return;}
  const token=Symbol();
  transicaoEmAndamento=token;
  const atualizar=async()=>{
    if(!vigente())return;
    const dados=await consultarProgramacao(client,campanha,model.periodo[0],model.periodo[1]);
    if(vigente())publicarProgramacao(dados);
  };
  try{
    const resultado=await transicionarOTLocal(client,campanha,transicao);
    const titulos={conferir_ot:'Conferência registrada.',finalizar_ot:'Finalização administrativa registrada.',
      desfazer_conferencia_ot:'Conferência desfeita.',desfazer_finalizacao_ot:'Finalização desfeita.'};
    const mensagem=resultado.changed?titulos[resultado.action]:'Operação já registrada, sem duplicidade.';
    try{await atualizar();}
    catch{responder(true,`${mensagem} Recarregue para consultar o estado persistido.`);return;}
    responder(true,mensagem);
  }catch(error){
    if(error.code==='40001')try{await atualizar();}catch{/* Mantém o aviso da revisão. */}
    responder(false,error.message,error.code==='40001');
  }finally{
    if(transicaoEmAndamento===token)transicaoEmAndamento=null;
  }
}
async function receberMovimento(event) {
  if (movendo || !model || !campanhaId || !frame || event.source!==frame.contentWindow) return;
  movendo=true;atualizarAprovacao();
  aviso('Movimentação solicitada. Conferindo autorização e gravando no PostgreSQL LOCAL…');
  try {
    // O iframe só pode solicitar o movimento; nao recebe chaves nem tokens.
    const {modelo,resultado}=await gravarMovimentoLocal(
      client,campanhaId,model,event.data.movimento,
      {from:$('inicio').value,to:$('fim').value});
    model=modelo;
    frame.contentWindow.postMessage({type:'SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557',
      canal,programacao:model},'*');
    frame.contentWindow.postMessage({type:'SGM_PILOTO_MOVIMENTO_RESULTADO_V557',
      canal,ok:true,mensagem:`OT movimentada e confirmada no PostgreSQL local (revisão ${resultado.revision}).`},'*');
    aviso(`Movimentação gravada e confirmada · ${model.rotaTotal} roteiros · ${model.otTotal} OT. Somente dados fictícios locais.`);
  } catch(error) {
    let mensagem=error.message;
    if(error.code==='SGM_CONFLITO_REVISAO') {
      try {
        const data=await consultarProgramacao(client,campanhaId,$('inicio').value,$('fim').value);
        model=montarVisoesProgramacao(data);
        frame.contentWindow.postMessage({type:'SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557',
          canal,programacao:model},'*');
      } catch {mensagem+=' A consulta de atualizacao falhou.';}
    }
    frame?.contentWindow?.postMessage({type:'SGM_PILOTO_MOVIMENTO_RESULTADO_V557',
      canal,ok:false,mensagem},'*');
    aviso(mensagem,true);
  } finally {movendo=false;atualizarAprovacao();}
}
// 3D.20 — mover OT para um dia (cria roteiro se preciso) e reabrir roteiro aprovado.
async function receberOperacaoKanban(event, tipo) {
  if (movendo || !model || !campanhaId || !frame || event.source!==frame.contentWindow) return;
  movendo=true;atualizarAprovacao();
  const reabrir=tipo==='reabrir';
  aviso(reabrir?'Reabertura solicitada. Conferindo autorização no PostgreSQL LOCAL…':
    'Movimentação solicitada. Conferindo autorização e gravando no PostgreSQL LOCAL…');
  const periodo={from:$('inicio').value,to:$('fim').value};
  try {
    const {modelo,resultado}=reabrir
      ? await gravarReabertura(client,campanhaId,model,event.data.reabertura,periodo)
      : await gravarMovimentoDia(client,campanhaId,model,event.data.movimento,periodo);
    model=modelo;
    frame.contentWindow.postMessage({type:'SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557',
      canal,programacao:model},'*');
    const mensagem=reabrir
      ? 'Roteiro reaberto para ajuste. Mova as OT necessárias e aprove novamente.'
      : resultado.changed===false ? 'A OT já estava neste dia.'
      : resultado.route_created ? 'OT movida. O roteiro do dia foi criado e aguarda aprovação.'
      : 'OT movida para o roteiro do dia.';
    frame.contentWindow.postMessage({type:'SGM_PILOTO_MOVIMENTO_RESULTADO_V557',
      canal,ok:true,mensagem},'*');
    aviso(`${mensagem} · ${model.rotaTotal} roteiros · ${model.otTotal} OT. Somente dados fictícios locais.`);
  } catch(error) {
    let mensagem=error.message;
    if(error.code==='SGM_CONFLITO_REVISAO') {
      try {
        model=montarVisoesProgramacao(await consultarProgramacao(client,campanhaId,periodo.from,periodo.to));
        frame.contentWindow.postMessage({type:'SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557',
          canal,programacao:model},'*');
      } catch {mensagem+=' A consulta de atualização falhou.';}
    }
    frame?.contentWindow?.postMessage({type:'SGM_PILOTO_MOVIMENTO_RESULTADO_V557',
      canal,ok:false,mensagem},'*');
    aviso(mensagem,true);
  } finally {movendo=false;atualizarAprovacao();}
}
async function receberLoteOS(lote){
  if(loteEmAndamento||!client||!campanhaId||!model||!lote?.requestId)return;
  const versao=sessao, frameAtual=frame, campanha=campanhaId;
  const token=Symbol();
  loteEmAndamento=token;
  const vigente=()=>versao===sessao&&frameAtual===frame&&campanha===campanhaId;
  const responder=(ok,mensagem,conflito=false)=>{
    if(!vigente())return;
    aviso(mensagem,!ok);
    frameAtual.contentWindow.postMessage({type:'SGM_PILOTO_LOTE_OS_RESULTADO_V557',
      canal,requestId:lote.requestId,ok,mensagem,conflito},'*');
  };
  const atualizar=async()=>{
    const dados=await consultarProgramacao(client,campanha,$('inicio').value,$('fim').value);
    if(!vigente())return;
    model=montarVisoesProgramacao(dados);
    frameAtual.contentWindow.postMessage({type:'SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557',
      canal,programacao:model},'*');
    atualizarAprovacao();
  };
  try {
    const result=await registrarLoteOSLocal(client,{...lote,campaignId:campanha});
    if(!vigente())return;
    const mensagem=result.changed?`${result.count} OS atualizadas no PostgreSQL LOCAL.`:
      'Lote já registrado. Nenhuma duplicidade criada.';
    try{await atualizar();}
    catch{responder(true,`${mensagem} Recarregue a página para consultar o estado persistido.`);return;}
    responder(true,mensagem);
  } catch(error){
    if(error.code==='40001'&&vigente())try{await atualizar();}catch{/* Mantém a mensagem de conflito. */}
    responder(false,error.message,error.code==='40001');
  } finally{
    if(loteEmAndamento===token)loteEmAndamento=null;
  }
}

window.addEventListener('message', event => {
  if (event.origin!=='null' || !frame || event.source!==frame.contentWindow ||
      event.data?.canal!==canal) return;
  if(event.data.type==='SGM_PILOTO_FRAME_PRONTO_V557')enviar();
  else if(event.data.type==='SGM_PILOTO_MOVER_OT_V557')void receberMovimento(event);
  else if(event.data.type==='SGM_PILOTO_MOVER_OT_DIA_V557')void receberOperacaoKanban(event,'mover');
  else if(event.data.type==='SGM_PILOTO_REABRIR_ROTEIRO_V557')void receberOperacaoKanban(event,'reabrir');
  else if(event.data.type==='SGM_PILOTO_LOTE_OS_V557')void receberLoteOS(event.data.lote);
  else if(event.data.type==='SGM_PILOTO_TRANSICAO_OT_V557')void receberTransicaoOT(event.data.transicao);
  else if(event.data.type==='SGM_PILOTO_ABRIR_ADMIN_V557' && perfilAtivo==='gestor')
    void painelAdmin?.abrir();
});
try {
  confirmarSomenteLocal();
  client=createClient(ENDPOINT,KEY,{auth:{persistSession:false,detectSessionInUrl:false}});
  const hoje=new Date();
  const depois=new Date(hoje);depois.setDate(depois.getDate()+7);
  $('inicio').value=isoDaData(hoje);$('fim').value=isoDaData(depois);$('diaImpressao').value='2026-12-01';
  painelAdmin=prepararPainelAdminLocal(
    ()=>({client,campaignId:campanhaId,role:perfilAtivo}),aviso);
  // Atalho no documento PAI: independente do postMessage do iframe opaco.
  // Mantem a autorizacao efetiva nas RPCs com sessao autenticada.
  atalhoAdmin=criarAtalhoAdminLocal({
    botaoSair:$('sair'),
    obterContexto:()=>({role:perfilAtivo,client,campaignId:campanhaId,model}),
    abrir:()=>painelAdmin.abrir(),
    avisar:aviso,
  });
  formularioExecucao=prepararFormularioExecucao({
    obterContexto:()=>({client,campaignId:campanhaId,from:$('inicio').value,to:$('fim').value}),
    avisar:aviso,
    atualizarAposSalvar:async()=>{
      const versao=sessao;
      const dados=await consultarProgramacao(client,campanhaId,$('inicio').value,$('fim').value);
      if(versao!==sessao)throw Error('Sessão alterada durante a consulta.');
      model=montarVisoesProgramacao(dados);
      frame?.contentWindow?.postMessage({type:'SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557',
        canal,programacao:model},'*');
      atualizarAprovacao();
    },
  });
  formularioBaixa=prepararFormularioBaixa({
    obterContexto:()=>({client,campaignId:campanhaId,from:$('inicio').value,
      to:$('fim').value,session:sessao}),
    avisar:aviso,
    atualizarAposSalvar:async()=>{
      const versao=sessao;
      const dados=await consultarProgramacao(client,campanhaId,$('inicio').value,$('fim').value);
      if(versao!==sessao)throw Error('Sessão alterada durante a consulta.');
      model=montarVisoesProgramacao(dados);
      frame?.contentWindow?.postMessage({type:'SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557',
        canal,programacao:model},'*');
      atualizarAprovacao();
    },
  });
  $('entrar').addEventListener('click',autenticar);
  $('sair').addEventListener('click',sair);
  $('recarregarBalanco').addEventListener('click',agendarBalanco);
  $('aprovar').addEventListener('click',()=>void aprovarRoteiro());
  $('imprimir').addEventListener('click',()=>{
    if(!model||!perfilAtivo) return;
    const dia=$('diaImpressao').value;
    try {
      if (!ultimoBalancoNativo || !ultimoAlvosOperacionais)
        throw Error('Aguarde a consulta do balanço autorizado antes da impressão.');
      if(!ultimasAprovacoes)throw Error('Consulta de aprovacoes pendente. Atualize o balanco.');
      const html=htmlRoteirosDia(model,dia,ETIQUETAS_PERFIS[perfilAtivo],ultimoAlvosOperacionais,ultimasAprovacoes);
      const janela=window.open('','_blank');
      if(!janela) throw Error('O navegador bloqueou a janela de impressão. Autorize pop-ups locais.');
      janela.opener=null; janela.document.open(); janela.document.write(html); janela.document.close();
    } catch(error) {aviso(error.message,true);}
  });
  aviso('Ambiente local pronto. Selecione uma das três contas fictícias e informe sua senha exclusiva.');
} catch(e) { aviso(e.message,true);$('entrar').disabled=true; }
