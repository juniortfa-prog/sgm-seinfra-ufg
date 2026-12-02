// Lote 3D.14D+3D.15+3D.16 — HOMOLOGACAO LOCAL / sem escrita.
// Usa OS individuais de uma RPC autenticada já validada, sem acesso direto a tabelas.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO=/^\d{4}-\d{2}-\d{2}$/;
export function prepararEstadosOperacionaisV557(alvos, modelo){
  if (!Array.isArray(alvos) || alvos.length>500 || !Array.isArray(modelo?.kanban))
    throw Error('Estados operacionais invalidos.');
  const vinculos=new Map(),contagem=new Map(),vistos=new Set();
  for(const rota of modelo.kanban){
    if(rota.revisao!=='aprovado')continue;
    if(!UUID.test(rota.id) || !Array.isArray(rota.ot))throw Error('Roteiro aprovado invalido.');
    for(const ot of rota.ot){
      if(!UUID.test(ot.work_order_id) || vinculos.has(ot.work_order_id) ||
         !Number.isSafeInteger(ot.os_count) || ot.os_count<1)throw Error('OT aprovada inconsistente.');
      vinculos.set(ot.work_order_id,rota.id);contagem.set(ot.work_order_id,{esperado:ot.os_count,atual:0});
    }
  }
  const estados=[];
  for(const al of alvos){
    if(!al || typeof al.os_id!=='string'||!al.os_id.trim()||al.os_id.length>120 ||
       !UUID.test(al.work_order_id) || !UUID.test(al.route_id) ||
       vinculos.get(al.work_order_id)!==al.route_id ||
       !['pendente','concluida','em_execucao','nao_executada'].includes(al.os_state) ||
       !ISO.test(al.day||'') || vistos.has(al.os_id))throw Error('OS fora do escopo ou duplicada.');
    vistos.add(al.os_id);
    contagem.get(al.work_order_id).atual++;
    estados.push({os_id:al.os_id,work_order_id:al.work_order_id,route_id:al.route_id,
      day:al.day,os_state:al.os_state,
      last_outcome:typeof al.last_outcome==='string'?al.last_outcome:null});
  }
  for(const x of contagem.values())if(x.atual!==x.esperado)throw Error('Vinculo OS/OT incompleto.');
  return estados;
}

// Executado somente dentro do iframe opaco (sandbox allow-scripts, sem allow-same-origin).
function dentroDoIframe(origem,canalEsperado){
  'use strict';
  let estados=null,totais=null,periodo=null,observador=null,agendado=false;
  let aprovacoes=null;
  const cssStatus='sgm-etapa-3d14d';
  const H=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const porOT=()=>{
    const result=new Map();
    for(const os of estados||[]){
      const list=result.get(os.work_order_id)||[];list.push(os);result.set(os.work_order_id,list);
    }
    return result;
  };
  function checarItens(lista){
    if(!Array.isArray(lista)||lista.length>500)return false;
    const vistos=new Set();
    for(const x of lista){
      if(!x || typeof x.os_id!=='string'||!x.os_id||x.os_id.length>120||
         !/^[0-9a-f-]{36}$/i.test(x.work_order_id||'') ||
         !['pendente','concluida','em_execucao','nao_executada'].includes(x.os_state) ||
         vistos.has(x.os_id))return false;
      vistos.add(x.os_id);
    }
    return true;
  }
  function aplicarEmMemoria(){
    if(!estados || typeof execution!=='object' || !Array.isArray(D?.rows))return;
    const ids=new Set(D.rows.map(x=>x.id));
    for(const os of estados){
      if(!ids.has(os.os_id))continue; // nunca cria OS que nao pertence a base ficticia.
      const state=os.os_state==='concluida'?'Concluída':
        (os.last_outcome?'Em execução':'Programada');
      if(execution[os.os_id]?.status!==state){
        execution[os.os_id]={...execution[os.os_id],status:state};
      }
    }
    // Re-renderiza os componentes nativos para recontar v53OTActiveCount.
    if(typeof render==='function')render();
  }
  function aprimorarCartoes(){
    const content=document.getElementById('content');if(!content||!estados)return;
    const ots=porOT();
    for(const card of content.querySelectorAll('.v545-card[data-v545-card]')){
      const itens=ots.get(card.dataset.v545Card);if(!itens?.length)continue;
      const fechadas=itens.filter(x=>x.os_state==='concluida').length;
      const abertas=itens.length-fechadas;
      const label=`${abertas} ${abertas===1?'OS aberta':'OS abertas'} · ${fechadas} ${fechadas===1?'OS concluída':'OS concluídas'}`;
      let p=card.querySelector('.sgm-estado-ot');
      if(!p){p=document.createElement('small');p.className='sgm-estado-ot';
        (card.querySelector('.v545-card-sub')||card).insertAdjacentElement('afterend',p);}
      const descricao=fechadas===itens.length?'✓ OT concluída · histórico preservado':label;
      if(p.textContent!==descricao)p.textContent=descricao;
    }
    for(const cell of content.querySelectorAll('.monthCell[data-month-day]')){
      const dia=cell.dataset.monthDay;
      const concluidas=(estados||[]).filter(x=>x.day===dia&&x.os_state==='concluida').length;
      let indicador=cell.querySelector('.sgm-concluidas-mes');
      if(!concluidas){indicador?.remove();continue;}
      if(!indicador){indicador=document.createElement('span');indicador.className='sgm-concluidas-mes';
        (cell.querySelector('.monthHint')||cell).append(indicador);}
      const txt=`${concluidas} OS concluída${concluidas===1?'':'s'} · histórico`;
      if(indicador.textContent!==txt)indicador.textContent=txt;
    }
  }
  function painelHistorico(){
    const raiz=document.getElementById('content');if(!raiz||!estados||!totais)return;
    // 0-2: Visao Geral; 17: Agenda; 22: Kanban. Preserva o restante do layout.
    if(typeof tab!=='number'||![0,1,2,17,22].includes(tab)){
      raiz.querySelector('#sgmPainelHistorico')?.remove();return;
    }
    const status=estados.filter(x=>x.os_state==='concluida');
    let wrapper=raiz.querySelector('#sgmPainelHistorico');
    if(!wrapper){wrapper=document.createElement('aside');wrapper.id='sgmPainelHistorico';
      raiz.insertBefore(wrapper,raiz.firstChild);}
    const dia=tab===17&&typeof v42Day==='string'?v42Day:'';
    const exibidas=dia?status.filter(x=>x.day===dia):status;
    const titulo=tab===17?'Histórico de OS concluídas do dia':tab===22?
      'Concluídas preservadas no histórico do Kanban':'Balanço operacional da programação aprovada';
    const html=`<strong>${H(titulo)}</strong><span> · PostgreSQL LOCAL · ${H(periodo||'período consultado')}</span><p>`+
      `<b>${totais.os_pendentes}</b> OS abertas · <b>${totais.os_concluidas}</b> OS concluída${totais.os_concluidas===1?'':'s'} · `+
      `<b>${totais.ots_concluidas}</b> OT concluída${totais.ots_concluidas===1?'':'s'} (total autorizado do período)</p>`+
      (exibidas.length?`<small>Conclusões preservadas: ${exibidas.map(x=>H(x.os_id)).join(' · ')}</small>`:
        '<small>Nenhuma OS concluída nesta data ou no escopo exibido.</small>');
    if(wrapper.innerHTML!==html)wrapper.innerHTML=html;
  }
  function aplicarAprovacoes(){
    if(!Array.isArray(aprovacoes)||typeof v42State!=='object'||!Array.isArray(v42State.routes))return;
    const map=new Map(aprovacoes.map(x=>[x.route_id,x]));
    let atualizado=false;
    for(const rota of v42State.routes){
      if(rota.review!=='Aprovado')continue;
      const dados=map.get(rota.id);
      if(!dados)continue;
      if(rota.reviewedBy!==dados.approved_by || rota.reviewedAt!==dados.approved_at){
        rota.reviewedBy=dados.approved_by;
        rota.reviewedAt=dados.approved_at;
        atualizado=true;
      }
    }
    if(atualizado&&typeof render==='function')render();
  }
  function aplicarVisual(){agendado=false;aprimorarCartoes();painelHistorico();aplicarAprovacoes();}
  function agendarVisual(){if(agendado)return;agendado=true;queueMicrotask(aplicarVisual);}
  window.addEventListener('message',event=>{
    if(event.source!==window.parent||event.origin!==origem||event.data?.canal!==canalEsperado)return;
    if(event.data.type==='SGM_PILOTO_APROVACOES_V557'){
      const recebidas=event.data.aprovacoes;
      if(!Array.isArray(recebidas)||recebidas.length>500)return;
      const vistos=new Set();
      for(const r of recebidas){
        if(!r || !/^[0-9a-f-]{36}$/i.test(r.route_id||'') || vistos.has(r.route_id) ||
           !/^sgm-(piloto|supervisor|encarregado)@example\.test$/.test(r.approved_by||'') ||
           !Number.isFinite(Date.parse(r.approved_at||'')))return;
        vistos.add(r.route_id);
      }
      aprovacoes=recebidas;aplicarAprovacoes();agendarVisual();
      return;
    }
    if(event.data.type==='SGM_PILOTO_ESTADOS_OPERACIONAIS_V557'){
      if(!checarItens(event.data.estados)||!event.data.indicadores ||
         !Number.isSafeInteger(event.data.indicadores.os_concluidas) ||
         !Number.isSafeInteger(event.data.indicadores.os_pendentes) ||
         !Number.isSafeInteger(event.data.indicadores.ots_concluidas))return;
      estados=event.data.estados;totais=event.data.indicadores;
      const dates=event.data.periodo||[];
      periodo=dates.length===2 ? dates.join(' a '):null;
      aplicarEmMemoria();agendarVisual();
      if(!observador){const raiz=document.getElementById('content');
        if(raiz){observador=new MutationObserver(agendarVisual);observador.observe(raiz,{childList:true,subtree:true});}}
    }
  });
}
export function injetarEstadoNativoV557(documento,origem,canal){
  if(typeof documento!=='string'||!documento.includes('id="sgm-metricas-nativas-v557"')||
     !/<\/body>\s*<\/html>\s*$/i.test(documento)) throw Error('HTML original V55.7 não compatível com o lote de estados.');
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origem)||!/^[0-9a-f-]{36}$/i.test(canal))
    throw Error('Origem ou canal inválidos.');
  if(documento.includes('id="sgm-operacao-local-v557"'))throw Error('Lote de estado já injetado.');
  const css=`<style id="sgm-operacao-local-v557-css">
  #content .sgm-estado-ot{display:block;margin:4px 0 5px;color:#176541;font-weight:700;font-size:11px}
  #content .sgm-concluidas-mes{display:block;margin-top:4px;padding:3px 5px;border-radius:4px;
     background:#e9f5ec;color:#166c3c;font-size:10px}
  #sgmPainelHistorico{margin:10px 0 14px;padding:12px 15px;border:1px solid #b8d5e4;
     border-left:4px solid #246d93;border-radius:8px;background:#f5fbff;color:#17394c;font-size:12px}
  #sgmPainelHistorico p{margin:7px 0;font-size:12px}
  </style>`;
  const js=`<script id="sgm-operacao-local-v557">(${dentroDoIframe.toString()})(${JSON.stringify(origem)},${JSON.stringify(canal)});<\/script>`;
  return documento.replace(/(<\/body>)(\s*<\/html>\s*)$/i,(_m,a,b)=>css+js+a+b);
}
