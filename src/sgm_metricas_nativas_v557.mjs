// SGM V55.7 - Etapa 3D.14C
// Injeta apenas a visualizacao dos indicadores autorizados no HTML ORIGINAL.
// A leitura ocorre exclusivamente no processo pai, via RPC autenticada LOCAL.
// O iframe nao recebe credenciais, chaves, JWT nem acesso ao banco.

export const INDICADORES_NATIVOS_V557 = Object.freeze([
  ['os_total', 'OS nos roteiros aprovados', 'Programação aprovada no período'],
  ['os_pendentes', 'OS ainda abertas', 'Aguardando baixa autorizada'],
  ['os_concluidas', 'OS concluídas', 'Baixas registradas no PostgreSQL LOCAL'],
  ['os_abertas_com_apontamento', 'OS abertas com atendimento', 'Atendimentos que ainda não encerraram OS'],
  ['ots_concluidas', 'OT concluídas', 'Todas as OS vinculadas encerradas'],
  ['roteiros_aprovados', 'Roteiros aprovados', 'Somente roteiros autorizados'],
]);

export function validarIndicadoresNativos(dados) {
  if (!dados || typeof dados !== 'object') throw Error('SGM: indicadores autorizados ausentes');
  for (const [id] of INDICADORES_NATIVOS_V557) {
    if (!Number.isSafeInteger(dados[id]) || dados[id]<0 || dados[id]>1000000)
      throw Error(`SGM: indicador inválido (${id}).`);
  }
  if (dados.os_pendentes+dados.os_concluidas!==dados.os_total)
    throw Error('SGM: balanço OS inconsistente.');
  if (!Number.isSafeInteger(dados.ots_aprovadas) || dados.ots_concluidas>dados.ots_aprovadas)
    throw Error('SGM: balanço OT inconsistente.');
  return true;
}

// Esta rotina é serializada para dentro do iframe isolado. Não faz chamadas de rede.
function montarNoDocumento(originalOrigin, canalEsperado) {
  'use strict';
  const chaves=['os_total','os_pendentes','os_concluidas','os_abertas_com_apontamento','ots_concluidas','roteiros_aprovados'];
  const itens=[
    'OS nos roteiros aprovados', 'OS ainda abertas', 'OS concluídas',
    'OS abertas com atendimento', 'OT concluídas', 'Roteiros aprovados',
  ];
  const descricoes=[
    'Programação aprovada no período', 'Aguardando baixa autorizada',
    'Baixas registradas no PostgreSQL LOCAL', 'Atendimentos sem baixa da OS',
    'Todas as OS vinculadas encerradas', 'Somente roteiros autorizados',
  ];
  let resumo=null, periodo=null, armado=false, observador=null;
  const alvo=()=>document.getElementById('headerMetrics');
  function legitimo(d) {
    if(!d || typeof d!=='object') return false;
    for(const chave of chaves) if(!Number.isSafeInteger(d[chave]) || d[chave]<0 || d[chave]>1000000)return false;
    return d.os_pendentes+d.os_concluidas===d.os_total;
  }
  function renderizar() {
    const header=alvo();if(!header || !resumo) return;
    const assinatura=chaves.map(k=>resumo[k]).join(':')+'|'+(periodo||'');
    if(header.dataset.sgmIndicadores===assinatura && header.querySelectorAll('.sgm-kpi-autorizado').length===6) return;
    const fragmento=document.createDocumentFragment();
    for(let i=0;i<chaves.length;i++){
      const box=document.createElement('div');box.className='headerMetric sgm-kpi-autorizado';
      const titulo=document.createElement('span');titulo.textContent=itens[i];
      const numero=document.createElement('strong');numero.textContent=String(resumo[chaves[i]]);
      const descricao=document.createElement('small');descricao.textContent=descricoes[i];
      box.append(titulo,numero,descricao);fragmento.append(box);
    }
    header.replaceChildren(fragmento);
    header.dataset.sgmIndicadores=assinatura;
    header.classList.add('sgm-indicadores-autorizados');
    // Aviso separado dos cartões: escopo restrito e consulta PostgreSQL local.
    let aviso=document.getElementById('sgmFonteNativa');
    if(!aviso){
      aviso=document.createElement('p');aviso.id='sgmFonteNativa';
      header.insertAdjacentElement('afterend',aviso);
    }
    aviso.textContent='Indicadores operacionais da programação APROVADA e autorizada · '+(periodo||'período selecionado')+' · PostgreSQL LOCAL (homologação fictícia). Demais quadros do HTML legado ainda podem ser ilustrativos.';
  }
  function prepararObservador() {
    if (armado)return;
    const header=alvo();if(!header)return;
    armado=true;
    observador=new MutationObserver(()=>renderizar());
    observador.observe(header,{childList:true});
  }
  window.addEventListener('message',ev=>{
    if(ev.source!==window.parent || ev.origin!==originalOrigin ||
       ev.data?.canal!==canalEsperado) return;
    if(ev.data.type==='SGM_PILOTO_BALANCO_AUTORIZADO_V557'){
      if(!legitimo(ev.data.indicadores))return;
      resumo=Object.fromEntries(chaves.map(k=>[k,ev.data.indicadores[k]]));
      const [a,b]=ev.data.periodo||[];
      periodo=/^\d{4}-\d{2}-\d{2}$/.test(a||'') && /^\d{4}-\d{2}-\d{2}$/.test(b||'')?`${a} a ${b}`:null;
      prepararObservador();renderizar();
    } else if(ev.data.type==='SGM_PILOTO_BALANCO_INDISPONIVEL_V557'){
      resumo=null;
      const header=alvo();if(header){
        header.classList.remove('sgm-indicadores-autorizados');
        delete header.dataset.sgmIndicadores;
        const avisoCaixa=document.createElement('div');avisoCaixa.className='headerMetric sgm-kpi-indisponivel';
        const titulo=document.createElement('span');titulo.textContent='Indicadores indisponíveis';
        const numero=document.createElement('strong');numero.textContent='—';
        const detalhe=document.createElement('small');detalhe.textContent='Consulta autorizada falhou. Nenhum saldo operacional será exibido.';
        avisoCaixa.append(titulo,numero,detalhe);header.replaceChildren(avisoCaixa);
      }
      const aviso=document.getElementById('sgmFonteNativa');
      if(aviso)aviso.textContent='Indicadores operacionais indisponíveis. Consulte o balanço autenticado na faixa superior; os números ilustrativos do HTML legado não devem ser considerados saldo operacional.';
    }
  });
  // O script é inserido após o conteúdo do documento original.
  prepararObservador();
}

export function injetarMetricasNativasV557(documento, origem, canal) {
  if(typeof documento!=='string' || !documento.includes('id="sgm-piloto-ponte-v557"') ||
     !documento.includes('id="headerMetrics"') ||
     !/(<\/body>)(\s*<\/html>\s*)$/i.test(documento))
    throw Error('SGM: documento original V55.7 incompatível com o balanço nativo.');
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origem) || !/^[0-9a-f-]{36}$/i.test(canal))
    throw Error('SGM: origem ou canal da homologação inválidos.');
  if(documento.includes('sgm-metricas-nativas-v557'))throw Error('SGM: balanço nativo já injetado.');
  const css=`<style id="sgm-metricas-nativas-v557-estilo">
  #headerMetrics.sgm-indicadores-autorizados{grid-template-columns:repeat(6,minmax(0,1fr))!important}
  #headerMetrics .sgm-kpi-autorizado{cursor:default!important;text-align:left;}
  #headerMetrics .sgm-kpi-autorizado strong{font-variant-numeric:tabular-nums}
  #sgmFonteNativa{margin:6px 0 8px;font-size:10px;line-height:1.5;color:#426982}
  @media(max-width:1100px){#headerMetrics.sgm-indicadores-autorizados{grid-template-columns:repeat(3,minmax(0,1fr))!important}}
  @media(max-width:650px){#headerMetrics.sgm-indicadores-autorizados{grid-template-columns:repeat(2,minmax(0,1fr))!important}}
  </style>`;
  const js=`<script id="sgm-metricas-nativas-v557">(${montarNoDocumento.toString()})(${JSON.stringify(origem)},${JSON.stringify(canal)});<\/script>`;
  return documento.replace(/(<\/body>)(\s*<\/html>\s*)$/i,(_m,a,b)=>css+js+a+b);
}
