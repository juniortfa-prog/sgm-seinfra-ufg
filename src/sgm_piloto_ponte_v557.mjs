// SGM V55.7 - Etapa 3D.7 - Kanban COM gravação controlada no banco LOCAL.
// A escrita ocorre somente via RPC autenticada no pai, jamais no iframe.
// Nao gera componentes alternativos: alimenta os modelos usados pelos modulos nativos.
// Nenhum dado real, JWT ou chave Supabase entra no iframe.
export const TABS_PROGRAMACAO = Object.freeze({ kanban: 22, agenda: 17, calendario: 12 });

// Rotulos exclusivos do PILOTO, calculados a partir dos UUID de todo o acervo
// recebido na RPC. A ordem dos roteiros/OT no Kanban nao influencia o rotulo.
// ATENCAO: se o CONJUNTO de OT mudar, os indices podem mudar; numeracao
// institucional permanente exigira coluna/sequencia especifica no PostgreSQL.
export function criarRotulosDeTesteEstaveis(kanban) {
  if (!Array.isArray(kanban) || !kanban.length) throw Error('SGM: rotas do piloto ausentes');
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const normalizar = value => {
    if (typeof value !== 'string' || !uuid.test(value)) throw Error('SGM: UUID ficticio invalido');
    return value.toLowerCase();
  };
  const rotas = [], ots = [];
  for (const route of kanban) {
    rotas.push(normalizar(route?.id));
    if (!Array.isArray(route?.ot)) throw Error('SGM: itens de roteiro invalidos');
    for (const ot of route.ot) ots.push(normalizar(ot?.work_order_id));
  }
  if (new Set(rotas).size!==rotas.length || new Set(ots).size!==ots.length ||
      rotas.some(id=>ots.includes(id))) throw Error('SGM: identificadores de roteiro/OT repetidos');
  const map = new Map();
  const pad = (i) => String(i+1).padStart(2,'0');
  rotas.sort().forEach((id,i)=>map.set(id,`Roteiro teste ${pad(i)}`));
  ots.sort().forEach((id,i)=>map.set(id,`OT teste ${pad(i)}`));
  // Os tres exemplos fixos possuem nomes de teste identicos em TODOS os perfis.
  // Sem essa tabela ficticia, um perfil restrito renumeraria ao ocultar a Equipe 2.
  const porLocal=new Map([
    ['Bloco de Aulas — prédio fictício','OT teste 01'],
    ['Casa de Estudantes — prédio fictício','OT teste 02'],
    ['Centro de Aulas — prédio fictício','OT teste 03'],
  ]);
  const porDiaEquipe=new Map([
    ['2026-12-01|Equipe 1|eletrica','Roteiro teste 01'],
    ['2026-12-02|Equipe 1|eletrica','Roteiro teste 02'],
    ['2026-12-01|Equipe 2|hidraulica','Roteiro teste 03'],
  ]);
  const canon=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  for(const route of kanban){
    const chave=`${route.dia}|${route.equipe}|${canon(route.oficina)}`;
    if(porDiaEquipe.has(chave))map.set(normalizar(route.id),porDiaEquipe.get(chave));
    for(const ot of route.ot){
      const nome=porLocal.get(ot.location_label);
      if(nome)map.set(normalizar(ot.work_order_id),nome);
    }
  }
  return map;
}

export function injetarPonteV557(documento, origin, canal) {
  if (typeof documento !== 'string' || !documento.includes('id="content"') ||
      !documento.includes('id="data"') || !documento.includes('</body>')) {
    throw Error('SGM: referencia original V55.7 nao reconhecida');
  }
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) || !/^[0-9a-f-]{36}$/i.test(canal)) {
    throw Error('SGM: origem ou canal invalido');
  }
  if (documento.includes('id="sgm-piloto-ponte-v557"')) {
    throw Error('SGM: a ponte ja foi instalada no documento');
  }
  const final = /(<\/body>)(\s*<\/html>\s*)$/i;
  if (!final.test(documento)) throw Error('SGM: fechamento final do HTML nao encontrado');
  const style = `<style id="sgm-piloto-visual-v557">
    /* Preserva integralmente os componentes nativos. Apenas sinaliza comandos bloqueados. */
    #content [data-move-date],#content [data-reset-move],#content [data-v42-addot],
    #content [data-v42-delroute],#content [data-v42-newroute],
    #content [data-v42-move],#content [data-v42-delitem],#content [data-v42-time],
    #content [data-v42-share],#content [data-v42-pdf],#content [data-v42-print],
    #content [data-v42-assign],#content [data-v47-sync] {
      opacity: .44; cursor: not-allowed !important;
    }
    #content [data-move-key] {cursor: default !important}
    #content .v545-card[data-sgm-movivel="1"] {cursor:grab !important}
    #content .v545-card[data-sgm-movivel="1"]:active {cursor:grabbing !important}
    #content .v545-column.sgm-destino-ativo {outline:2px dashed #11847f;background:#e4f7f1}
    #content .sgm-movimento-status {margin:8px 0;padding:8px 12px;border-radius:6px;
      border:1px solid #a8d4cf;background:#edf9f7;color:#164c55;font-size:12px}
    #content .sgm-movimento-status[data-erro="true"] {border-color:#e5b4a5;background:#fff2ee;color:#85321e}
    #content .sgm-movimento-status[data-processando="true"] {background:#fff5d9}
    #content .sgm-escolher-roteiro{margin-top:8px;display:flex;gap:5px;flex-wrap:wrap}
    #content .sgm-escolher-roteiro select{min-width:145px;max-width:100%;font-size:11px}
    
    #content .dragHandle {opacity:.3}
    #content .sgm-reabrir-painel{margin-top:8px;display:grid;gap:6px;font-size:12px}
    #content .sgm-reabrir-painel textarea{width:100%;font:inherit;border:1px solid #b4c7d5;border-radius:6px;padding:6px}
    #content .sgm-reabrir-acoes{display:flex;gap:6px;justify-content:flex-end}
    #content .sgm-native-route-badge{display:block;margin-top:5px;padding:3px 5px;
      border:1px solid #bcd9cc;background:#e9f5f0;color:#256052;border-radius:5px;
      font-size:10px;line-height:1.3;font-weight:600;text-align:left}
  </style>`;
  const script = `<script id="sgm-piloto-ponte-v557">const criarRotulosDeTesteEstaveis=(${criarRotulosDeTesteEstaveis.toString()});(${ponteDentroDoIframe.toString()})(${JSON.stringify(origin)},${JSON.stringify(canal)});<\/script>`;
  return documento.replace(final, (_t, body, html) => style + script + body + html);
}

function ponteDentroDoIframe(origemConfiavel, canalEsperado) {
  'use strict';
  let instalado = false;
  let rotasVisiveis = [];
  let calendarObserver;
  const rotulosDeTeste = new Map();
  const itensMoviveis = new Map();
  let arrastando = null;
  let pendente = false;
  let avisoRecente = 'Arraste a OT para qualquer dia útil a partir do início. Sem roteiro no dia, ele é criado (supervisor ou gestor). Roteiro aprovado: use “Reabrir para ajuste”. Gravação exclusiva no PostgreSQL LOCAL.';
  const nota = 'HOMOLOGAÇÃO LOCAL · dados fictícios: arrastar OT entre dias e reabrir roteiro aprovado são gravados no PostgreSQL local. Outros comandos indisponíveis.';
  const canonical = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const officeNative = office => {
    const n = canonical(office);
    const map = {eletrica:'Elétrica',hidraulica:'Hidráulica',refrigeracao:'Refrigeração',serralheria:'Serralheria'};
    return map[n] ?? office;
  };
  const weekday = iso => {const [y,m,d]=iso.split('-').map(Number);return new Date(Date.UTC(y,m-1,d)).getUTCDay()};
  const asDay = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso ?? '');

  function nativeData(modelo) {
    if (!modelo || !Array.isArray(modelo.kanban) || !Array.isArray(modelo.agenda) ||
        !Array.isArray(modelo.calendario) || !Array.isArray(modelo.periodo) ||
        modelo.kanban.length !== modelo.rotaTotal ||
        modelo.kanban.reduce((n,r)=>n+r.ot.length,0) !== modelo.otTotal ||
        !modelo.kanban.length) throw Error('Programacao local invalida');

    // A RPC 3D.3 nao oferece a relacao dos IDs de OS por OT.
    // Somente neste piloto de 4 OS ficticias e permitido reconciliar pelo
    // triplo (equipe, oficina, edificio), com exclusividade e contagem exata.
    // Em producao sera exigido o vinculo oficial (campaign_id, work_order_id, os_id).
    const used = new Set(), ids = new Set(), records = {}, routes = [], plan = [];
    const routePlans = new Map();
    const aliases = criarRotulosDeTesteEstaveis(modelo.kanban);
    rotulosDeTeste.clear();
    for (const [id, rotulo] of aliases) rotulosDeTeste.set(id, rotulo);
    itensMoviveis.clear();
    const dates = modelo.kanban.map(x=>x.dia).sort();
    const start = dates[0];
    if (!asDay(start) || modelo.kanban.some(x=>!asDay(x.dia))) throw Error('Data de programacao invalida');
    settings.start = start;
    v42Day = start;
    v42Team = '';
    v42Office = '';
    monthlyView = start.slice(0,7)+'-01';
    monthlySelected = start;
    agendaWeek=0;
    F = {...F,period:'all',div:''};
    makeFilters();
    const first = isoDay(calendarDate(0));
    if (first !== start) throw Error('Inicio do calendario divergente');

    for (const route of modelo.kanban) {
      if (ids.has(route.id)) throw Error('Roteiro duplicado');
      ids.add(route.id);
      // Alias VISUAL DE TESTE: não é número institucional de OT ou roteiro.
      const office = officeNative(route.oficina), items=[], thisRoutePlans=[];
      const team = route.equipe;
      if (!['Equipe 1','Equipe 2'].includes(team) || !office || !route.id ||
          weekday(route.dia)===0 || weekday(route.dia)===6) {
        throw Error('Equipe, oficina ou data de roteiro invalidas');
      }
      for (const ot of route.ot) {
        if (!ot.work_order_id || records[ot.work_order_id]) throw Error('OT repetida');
        itensMoviveis.set(ot.work_order_id,{routeId:route.id,team,office,
          revision:ot.revision,review:route.revisao,routeRevision:route.revisaoRoteiro});
        if (ot.team !== team || canonical(ot.office) !== canonical(office)) {
          throw Error('OT com equipe ou oficina divergente');
        }
        const rows = D.rows.filter(r => r.team===team &&
          canonical(r.office)===canonical(office) &&
          String(r.building)===String(ot.location_label) && !used.has(r.id));
        if (rows.length !== ot.os_count) {
          throw Error('Nao foi possivel reconciliar as OS ficticias desta OT sem ambiguidade');
        }
        for (const row of rows) used.add(row.id);
        const firstRow = rows[0];
        records[ot.work_order_id] = {
          id:ot.work_order_id, key:sdiKey(firstRow),team,site:firstRow.site,
          office,building:ot.location_label, rows:rows.map(r=>r.id),
          title:ot.title, official:'', date:route.dia,foreman:'',
          notes:'Homologacao ficticia. A referencia de horarios nao consta da consulta.',
          created:'', updated:'', validatedAt:ot.checked_at??'', validatedBy:ot.checked_label??'',
          finalizedAt:ot.finalized_at??'', finalizedBy:ot.finalized_label??'',
          finalRef:ot.final_reference??'', revision:ot.revision, autoPlan:false,
        };
        // O contrato de consulta ainda nao contem horarios de inicio/fim.
        // Mantemos campos em branco em vez de inventar horarios de execucao.
        items.push({otId:ot.work_order_id, start:'',end:''});
        const offset=workIndex(route.dia);
        if(offset < 0) throw Error('Dia de roteiro fora do calendario operacional');
        const entry={r:rows,n:rows.length,team,office,site:firstRow.site,
          building:ot.location_label, rank:ot.sequence,lane:1,
          people:0,days:1,start:offset,end:offset,effort:0,h:0};
        plan.push(entry);
        thisRoutePlans.push(entry);
      }
      routePlans.set(route.id,thisRoutePlans);
      routes.push({id:route.id,date:route.dia,team,office,
        frontId:`V45-${team==='Equipe 1'?'1':'2'}-1-${office}`,
        items,revision:route.ot.reduce((n,x)=>Math.max(n,x.revision),1),
        created:'',updated:'',autoPlan:false,
        review:route.revisao==='aprovado'?'Aprovado':'Pendente',manualEdited:false,
        revisaoRoteiro:route.revisaoRoteiro});
    }
    if (used.size!==D.rows.length) throw Error('A consulta nao corresponde a todas as OS ficticias');
    return {records,routes,routePlans,plan,start};
  }

  function atualizarIdentidadeLocal() {
    const subtitle = document.querySelector('.headerSub');
    if (subtitle) subtitle.textContent='Amostra: 30/11/2026 · 4 OS fictícias';
    const chip=document.querySelector('.base-local-chip');
    if (chip) chip.textContent='Fonte: PostgreSQL LOCAL · somente teste';
  }

  function corrigirRotulosDeConsulta() {
    const raiz=document.getElementById('content');
    if (!raiz) return;
    // Modifica SOMENTE nós de texto; IDs e atributos data-* permanecem intactos.
    // Os aliases locais não devem ser confundidos com a numeração oficial.
    const uuid=/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/ig;
    const substituir=s=>String(s).replace(uuid,id=>rotulosDeTeste.get(id.toLowerCase())||id);
    const walker=document.createTreeWalker(raiz,NodeFilter.SHOW_TEXT);
    let textNode;
    while ((textNode=walker.nextNode())) {
      const antigo=textNode.nodeValue;
      let novo=substituir(antigo);
      if(tab===22 && novo.includes('Seu perfil permite apenas consultar a programação no Kanban.')) {
        novo=novo.replace(/Seu perfil permite apenas consultar a programação no Kanban\. Para modificar os cartões, solicite permissão ao gestor\./,
          'Homologação local: edição indisponível para todos os perfis. Nenhuma movimentação será gravada.');
      }
      if(tab===22){
        novo=novo.replace('Homologação local: edição indisponível para todos os perfis. Nenhuma movimentação será gravada.',
          'Homologação local: arraste a OT para qualquer dia útil a partir do início; sem roteiro no dia, ele é criado. Roteiro aprovado: reabra para ajuste. Gravação somente no PostgreSQL LOCAL.');
      }
      // No Calendário legado, cada entrada temporária de OT era chamada
      // de 'frente'. A consulta oficial distingue OT de roteiro.
      if(tab===12) {
        if (textNode.parentElement?.closest('.monthCell .monthHint'))
          novo=novo.replace(/(\d+) frentes?\b/g,'$1 OT');
        // Termos legados não podem dar a entender que temos efetivo ou
        // previsões calculados: estes atributos NÃO constam da RPC local.
        novo=novo.replace(/frentes com OS/g,'OT programadas')
          .replace(/(\d+) frentes? · 0 titular\(es\) em OS/g,'$1 OT · efetivo não informado')
          .replace(/apoios sugeridos para os primeiros 10 dias úteis/g,
            'efetivo nominal não informado nesta consulta')
          .replace(/profissionais em OS/g,'profissionais informados');
      }
      if(novo!==antigo)textNode.nodeValue=novo;
    }
    for (const cell of raiz.querySelectorAll('.monthCell')) {
      for (const field of ['title','aria-label']) {
        const value=cell.getAttribute(field);
        if (value) cell.setAttribute(field,substituir(value)
          .replace(/(\d+) frentes? com OS/g,'$1 OT programadas'));
      }
    }
  }

  function informarNoKanban(mensagem,{erro=false,processando=false}={}) {
    avisoRecente=mensagem;
    const box=document.getElementById('sgm-movimento-status');
    if (box) {
      box.textContent=mensagem;
      box.dataset.erro=String(erro);
      box.dataset.processando=String(processando);
    }
  }

  function habilitarArrastoNativo(){
    if(tab!==22)return;
    const shell=document.querySelector('#content .v545-shell');
    if(!shell)return;
    let box=shell.querySelector('#sgm-movimento-status');
    if(!box){
      box=document.createElement('p');box.id='sgm-movimento-status';
      box.className='sgm-movimento-status';box.setAttribute('role','status');
      shell.insertBefore(box,shell.querySelector('.v545-board')||shell.firstChild);
    }
    box.textContent=avisoRecente;
    box.dataset.processando=String(pendente);
    for(const card of shell.querySelectorAll('.v545-card[data-v545-card]')){
      const item=itensMoviveis.get(card.dataset.v545Card);
      const permitido=Boolean(item && item.review!=='aprovado');
      card.setAttribute('draggable', String(permitido && !pendente));
      card.dataset.sgmMovivel=permitido?'1':'0';
      const destinos=rotasVisiveis.filter(route=>item && route.id!==item.routeId &&
        route.team===item.team && canonical(route.office)===canonical(item.office) &&
        route.review!=='Aprovado');
      const barra=card.querySelector('.v545-card-actions');
      if(permitido && destinos.length && barra && !barra.querySelector('[data-sgm-mover-abrir]')){
        const botao=document.createElement('button');botao.type='button';
        botao.className='secondary';botao.dataset.sgmMoverAbrir=card.dataset.v545Card;
        botao.textContent='↪ Mover (teste)';barra.append(botao);
      }
      if(item && item.review==='aprovado' && podeReabrir() && barra &&
         !barra.querySelector('[data-sgm-reabrir-abrir]')){
        const reabrir=document.createElement('button');reabrir.type='button';
        reabrir.className='secondary';reabrir.dataset.sgmReabrirAbrir=item.routeId;
        reabrir.textContent='↺ Reabrir roteiro para ajuste';barra.append(reabrir);
      }
      // Nao ativa os botoes de edicao legados (sem RPC).
    }
  }

  function podeCriarRoteiro(){
    try{return ['Gestor','Supervisor'].includes(v42Role())}catch{return false}
  }
  function podeReabrir(){return podeCriarRoteiro()}
  function diaUtil(dia){
    if(!asDay(dia)||weekday(dia)===0||weekday(dia)===6)return false;
    try{if(typeof isClosedDay==='function'&&isClosedDay(dia))return false}catch{}
    return true;
  }
  // Retorna {route} (roteiro existente do dia) ou {dia} (o banco cria o roteiro).
  function destinoValido(otId,dia){
    if(pendente||!diaUtil(dia)||(settings.start&&dia<settings.start))return null;
    const item=itensMoviveis.get(otId);
    if(!item||item.review==='aprovado')return null;
    const doDia=rotasVisiveis.find(route=>route.date===dia &&
      route.team===item.team && canonical(route.office)===canonical(item.office));
    if(doDia){
      if(doDia.id===item.routeId||doDia.review==='Aprovado')return null;
      return {route:doDia};
    }
    return podeCriarRoteiro()?{dia}:null;
  }

  function anotarDiasNoCalendario() {
    atualizarIdentidadeLocal();
    habilitarArrastoNativo();
    corrigirRotulosDeConsulta();
    if (tab!==12) return;
    for (const dia of [...new Set(rotasVisiveis.map(x=>x.date))]) {
      const cell=document.querySelector(`[data-month-day="${dia}"]`);
      if (!cell || cell.querySelector('.sgm-native-route-badge')) continue;
      const doDia=rotasVisiveis.filter(x=>x.date===dia);
      const count=doDia.reduce((n,r)=>n+r.items.length,0);
      const hint=cell.querySelector('.monthHint') || cell;
      const badge=document.createElement('span');
      badge.className='sgm-native-route-badge';
      badge.textContent=`${doDia.length} roteiro(s) · ${count} OT${count?'':' · sem OT'}`;
      hint.append(badge);
    }
  }

  function instalar(modelo,atualizacao=false) {
    if (instalado && !atualizacao) return; // mensagem repetida de inicializacao
    const x = nativeData(modelo);
    sdiRecords = x.records;
    rotasVisiveis=x.routes;
    v42State.routes = x.routes;
    v42State.assignments = {};
    // Nao permite que a pre-programacao antiga gere OT ou roteiros paralelos.
    v47EnsureAuto = () => ({ots:[],routes:[]});
    v47Plan = () => ({signature:'sgm-piloto-postgresql', all:x.plan,blocked:[]});
    scopedSchedule = a => {
      const allowed=new Set(a.map(r=>r.id));
      const selected=x.plan.filter(z=>z.r.some(r=>allowed.has(r.id)));
      return {all:selected,ready:selected.flatMap(z=>z.r),blocked:[]};
    };
    // A RPC oferece rotas e OT, nao informa horas de trabalho nem previsao
    // de conclusao. Evita atribuir pessoas e conclusoes ficticias ao calendario.
    supportAllocationForDay = () => [];
    getMonthSchedule = a => {
      // Usa EXCLUSIVAMENTE as rotas recebidas da RPC, inclusive roteiros vazios.
      // Não invoca as estimativas de Mobilização nem cria previsões de conclusão.
      const ids=new Set(a.map(r=>r.id));
      const dias=new Map();
      for (const roteiro of x.routes) {
        if (!dias.has(roteiro.date)) dias.set(roteiro.date,
          {interventions:[],expected:[],completed:[]});
        const atual=dias.get(roteiro.date);
        for (const item of x.routePlans.get(roteiro.id)||[]) {
          if (item.r.some(r=>ids.has(r.id))) atual.interventions.push(item);
        }
      }
      return dias;
    };
    // O banco de teste e a unica fonte de dados. Nenhuma gravacao local persistente.
    persistState = () => {};
    v42Save = () => true;
    v42Mode = () => 'read';
    v42Banner = () => `<div class="v42-notice"><span class="v42-badge">HOMOLOGAÇÃO LOCAL</span><span>${nota}</span></div>`;
    const primeira=!instalado;
    instalado=true;
    if(primeira) tab=22;
    render();
    anotarDiasNoCalendario();
    const content=document.getElementById('content');
    if(content) {
      calendarObserver?.disconnect();
      calendarObserver=new MutationObserver(()=>queueMicrotask(anotarDiasNoCalendario));
      calendarObserver.observe(content,{childList:true});
    }
    window.scrollTo(0,0);
    if(primeira) window.parent.postMessage({type:'SGM_PILOTO_NATIVO_PRONTO_V557',canal:canalEsperado,
      roteiros:x.routes.length,ots:Object.keys(x.records).length},origemConfiavel);
  }
  function solicitarMovimento(ot,route){
    const item=itensMoviveis.get(ot);
    if(pendente||!item||!route||route.id===item.routeId ||
       route.team!==item.team || canonical(route.office)!==canonical(item.office) ||
       route.review==='Aprovado')return;
    pendente=true;
    informarNoKanban('Salvando movimentação no PostgreSQL LOCAL…',{processando:true});
    habilitarArrastoNativo();
    window.parent.postMessage({type:'SGM_PILOTO_MOVER_OT_V557',canal:canalEsperado,
      movimento:{workOrderId:ot,routeId:route.id,expectedRevision:item.revision}},origemConfiavel);
  }
  function solicitarMovimentoDia(ot,dia){
    const item=itensMoviveis.get(ot);
    if(pendente||!item||item.review==='aprovado'||!asDay(dia))return;
    pendente=true;
    informarNoKanban('Salvando movimentação no PostgreSQL LOCAL…',{processando:true});
    habilitarArrastoNativo();
    window.parent.postMessage({type:'SGM_PILOTO_MOVER_OT_DIA_V557',canal:canalEsperado,
      movimento:{workOrderId:ot,date:dia,expectedRevision:item.revision}},origemConfiavel);
  }
  // Reabrir roteiro aprovado: justificativa obrigatoria, gravada na auditoria.
  document.addEventListener('click',event=>{
    const abrir=event.target.closest?.('[data-sgm-reabrir-abrir]');
    const salvar=event.target.closest?.('[data-sgm-reabrir-salvar]');
    const cancelar=event.target.closest?.('[data-sgm-reabrir-cancelar]');
    if(!abrir&&!salvar&&!cancelar)return;
    event.preventDefault();event.stopImmediatePropagation();
    const card=event.target.closest('.v545-card[data-v545-card]');
    if(!card)return;
    if(cancelar){card.querySelector('.sgm-reabrir-painel')?.remove();return;}
    if(pendente||!podeReabrir())return;
    const item=itensMoviveis.get(card.dataset.v545Card);
    if(!item||item.review!=='aprovado')return;
    if(abrir){
      card.querySelector('.sgm-reabrir-painel')?.remove();
      const painel=document.createElement('div');painel.className='sgm-reabrir-painel';
      const rotulo=document.createElement('label');rotulo.textContent='Justificativa da reabertura (obrigatória)';
      const texto=document.createElement('textarea');texto.maxLength=500;texto.rows=3;
      texto.placeholder='Ex.: equipe remanejada para atendimento emergencial.';
      rotulo.append(texto);
      const acoes=document.createElement('div');acoes.className='sgm-reabrir-acoes';
      const cancelarBtn=document.createElement('button');cancelarBtn.type='button';cancelarBtn.className='secondary';
      cancelarBtn.dataset.sgmReabrirCancelar='1';cancelarBtn.textContent='Cancelar';
      const confirmar=document.createElement('button');confirmar.type='button';confirmar.className='action';
      confirmar.dataset.sgmReabrirSalvar='1';confirmar.textContent='Reabrir roteiro';
      acoes.append(cancelarBtn,confirmar);painel.append(rotulo,acoes);card.append(painel);texto.focus();
      return;
    }
    const justificativa=card.querySelector('.sgm-reabrir-painel textarea')?.value.trim()??'';
    if(justificativa.length<10){informarNoKanban('Informe a justificativa da reabertura (mínimo de 10 caracteres).',{erro:true});return;}
    pendente=true;
    informarNoKanban('Reabrindo roteiro no PostgreSQL LOCAL…',{processando:true});
    habilitarArrastoNativo();
    window.parent.postMessage({type:'SGM_PILOTO_REABRIR_ROTEIRO_V557',canal:canalEsperado,
      reabertura:{routeId:item.routeId,expectedRevision:item.routeRevision,reason:justificativa}},origemConfiavel);
  },true);
  document.addEventListener('click',event=>{
    const abrir=event.target.closest?.('[data-sgm-mover-abrir]');
    const salvar=event.target.closest?.('[data-sgm-mover-salvar]');
    if(!abrir&&!salvar)return;
    event.preventDefault();event.stopImmediatePropagation();
    if(pendente)return;
    const card=event.target.closest('.v545-card[data-v545-card]');
    if(!card)return;
    const id=card.dataset.v545Card,item=itensMoviveis.get(id);
    if(!item)return;
    if(abrir){
      card.querySelector('.sgm-escolher-roteiro')?.remove();
      const opcoes=rotasVisiveis.filter(route=>route.id!==item.routeId &&
        route.team===item.team && canonical(route.office)===canonical(item.office) &&
        route.review!=='Aprovado');
      if(!opcoes.length){informarNoKanban('Não existe roteiro compatível para esta OT.');return;}
      const painel=document.createElement('div');painel.className='sgm-escolher-roteiro';
      const sel=document.createElement('select');sel.setAttribute('aria-label','Roteiro de destino');
      for(const route of opcoes){const opt=document.createElement('option');opt.value=route.id;
        opt.textContent=`${route.date.slice(8,10)}/${route.date.slice(5,7)}/${route.date.slice(0,4)} · ${route.team} · ${route.office}`;
        sel.append(opt);
      }
      const confirmar=document.createElement('button');confirmar.type='button';
      confirmar.className='action';confirmar.dataset.sgmMoverSalvar='1';
      confirmar.textContent='Confirmar mudança';
      painel.append(sel,confirmar);card.append(painel);
      return;
    }
    const route=rotasVisiveis.find(r=>r.id===card.querySelector('.sgm-escolher-roteiro select')?.value);
    solicitarMovimento(id,route);
  },true);

  // Apenas o arrastar/soltar de OT entre roteiros EXISTENTES pode emitir RPC.
  // Outros gestos e comandos legados continuam bloqueados.
  document.addEventListener('dragstart',event=>{
    const card=event.target.closest?.('.v545-card[data-v545-card]');
    if(tab!==22||!card||!itensMoviveis.has(card.dataset.v545Card)||pendente){
      event.preventDefault();event.stopImmediatePropagation();return;
    }
    const item=itensMoviveis.get(card.dataset.v545Card);
    if(item.review==='aprovado'){
      event.preventDefault();event.stopImmediatePropagation();return;
    }
    arrastando=card.dataset.v545Card;
    event.dataTransfer?.setData('text/plain','SGM-OT-LOCAL');
    if(event.dataTransfer)event.dataTransfer.effectAllowed='move';
  },true);
  document.addEventListener('dragover',event=>{
    const col=event.target.closest?.('.v545-column[data-v545-drop]');
    const destino=col&&arrastando?destinoValido(arrastando,col.dataset.v545Drop):null;
    if(!destino){event.stopImmediatePropagation();return;}
    event.preventDefault();event.stopImmediatePropagation();
    if(event.dataTransfer)event.dataTransfer.dropEffect='move';
    col.classList.add('sgm-destino-ativo');
  },true);
  document.addEventListener('dragleave',event=>{
    const col=event.target.closest?.('.v545-column[data-v545-drop]');
    if(col&&!col.contains(event.relatedTarget))col.classList.remove('sgm-destino-ativo');
  },true);
  document.addEventListener('dragend',()=>{
    arrastando=null;
    document.querySelectorAll('.sgm-destino-ativo').forEach(el=>el.classList.remove('sgm-destino-ativo'));
  },true);
  document.addEventListener('drop',event=>{
    const col=event.target.closest?.('.v545-column[data-v545-drop]');
    const ot=arrastando;
    const route=col&&ot?destinoValido(ot,col.dataset.v545Drop):null;
    arrastando=null;
    document.querySelectorAll('.sgm-destino-ativo').forEach(el=>el.classList.remove('sgm-destino-ativo'));
    event.preventDefault();event.stopImmediatePropagation();
    if(!route){informarNoKanban(podeCriarRoteiro()
      ? 'Destino indisponível: use um dia útil a partir do início cujo roteiro não esteja aprovado.'
      : 'Destino indisponível: o encarregado move OT apenas para dias que já têm roteiro (não aprovado) da mesma equipe e oficina.');return;}
    if(route.route)solicitarMovimento(ot,route.route);
    else solicitarMovimentoDia(ot,route.dia);
  },true);

  let transicaoPendente=null,ultimaTransicao=null;
  document.addEventListener('click',async event=>{
    const b=event.target.closest?.('[data-ot-validate],[data-ot-remove-validation],[data-v557-final],[data-v557-undo]');
    if(!b)return;
    event.preventDefault();event.stopImmediatePropagation();
    if(transicaoPendente)return;
    const {otValidate,otRemoveValidation,v557Final,v557Undo}=b.dataset;
    const id=otValidate||otRemoveValidation||v557Final||v557Undo;
    const ot=sdiRecords[id];
    if(!ot)return;
    const action=otValidate?'conferir_ot':otRemoveValidation?'desfazer_conferencia_ot':
      v557Final?'finalizar_ot':'desfazer_finalizacao_ot';
    const podeConferir=['Gestor','Supervisor'].includes(v42Role())&&v42Allowed('orders','edit');
    if(!v42InScope(ot.team,ot.office)||
       ((otValidate||otRemoveValidation)?!podeConferir:!v557CanFinalize()))return;
    const campoNome=document.getElementById(otValidate?'otReviewer':'v557By');
    const campoRef=document.getElementById('v557Ref');
    const label=(otValidate||v557Final)?campoNome?.value.trim()??'':'';
    const reference=v557Final?campoRef?.value.trim()??'':'';
    if((otValidate||v557Final)&&!label){uiAlert('Informe o responsável por esta etapa.');campoNome?.focus();return;}
    if(v557Final&&!reference){uiAlert('Informe a referência da baixa no sistema da UFG.');campoRef?.focus();return;}
    if(otRemoveValidation&&ot.finalizedAt){uiAlert('Desfaça a finalização antes de desfazer a conferência.');return;}
    if(otRemoveValidation||v557Undo){
      transicaoPendente='confirmando';
      const ok=await uiConfirm(otRemoveValidation?'Desfazer a conferência desta Ordem de Trabalho?':
        `Desfazer a finalização da ${id}? A OT volta para “Conferida”.`);
      transicaoPendente=null;
      if(!ok)return;
    }
    const assinatura=JSON.stringify([id,action,label,reference,ot.revision]);
    if(ultimaTransicao?.assinatura!==assinatura)
      ultimaTransicao={assinatura,workOrderId:id,action,label,reference,revision:ot.revision,requestId:crypto.randomUUID()};
    transicaoPendente=ultimaTransicao.requestId;
    b.disabled=true;
    window.parent.postMessage({type:'SGM_PILOTO_TRANSICAO_OT_V557',canal:canalEsperado,
      transicao:ultimaTransicao},origemConfiavel);
  },true);

  // Bloqueia demais comandos operacionais, permite apenas navegacao original.
  const allowedClick = el => (
    !!el.closest('#nav') && !!el.closest('[data-tab]') ||
    !!el.closest('[data-month-day],#monthPrev,#monthNext,#monthToday,#monthStart,#agendaPrev,#agendaNext') ||
    !!el.closest('[data-v42-goto]') ||
    !!el.closest('[data-sdi-open],[data-sdi-pick],[data-week-ot],[data-v42-openot],#v35BulkApply,#v35SelPend,.v33-modal [data-v]') ||
    !!el.closest('[data-tab]')
  );
  document.addEventListener('click', event => {
    const c=event.target.closest?.('button,a,input[type="submit"]');
    if (!c || allowedClick(c)) return;
    event.preventDefault();event.stopImmediatePropagation();
  },true);
  // A protecao acima intercepta os gestos e impede que os handlers legados os executem.
  document.addEventListener('change',event=>{
    const c=event.target.closest?.('input,select,textarea');
    if (!c || ['v42Day','v42Team','v42Office','v35BulkAll'].includes(c.id) ||
        c.closest('.v35-bulk-bar') || c.matches('.v35-bulk')) return;
    event.preventDefault();event.stopImmediatePropagation();
  },true);
  window.addEventListener('message', event => {
    if (event.source!==window.parent || event.origin!==origemConfiavel ||
        event.data?.canal!==canalEsperado) return;
    if(event.data.type==='SGM_PILOTO_TRANSICAO_OT_RESULTADO_V557'&&transicaoPendente===event.data.requestId){
      transicaoPendente=null;
      if(event.data.ok||event.data.conflito)ultimaTransicao=null;
      document.querySelectorAll('[data-ot-validate],[data-ot-remove-validation],[data-v557-final],[data-v557-undo]')
        .forEach(button=>{button.disabled=false;});
      if(typeof v53Toast==='function')v53Toast(event.data.mensagem,event.data.ok?{type:'success'}:{});
      else uiAlert(event.data.mensagem);
      return;
    }
    if(event.data.type==='SGM_PILOTO_MOVIMENTO_RESULTADO_V557'){
      pendente=false;
      informarNoKanban(String(event.data.mensagem||'Operação concluída'),
        {erro:!event.data.ok});
      habilitarArrastoNativo();
      return;
    }
    if(event.data.type!=='SGM_PILOTO_PROGRAMACAO_V557' &&
       event.data.type!=='SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557')return;
    try {
      instalar(event.data.programacao,
        event.data.type==='SGM_PILOTO_PROGRAMACAO_ATUALIZADA_V557');
    } catch (e) {
      window.parent.postMessage({type:'SGM_PILOTO_NATIVO_ERRO_V557',canal:canalEsperado,
        mensagem:e.message},origemConfiavel);
    }
  });
  window.parent.postMessage({type:'SGM_PILOTO_FRAME_PRONTO_V557',canal:canalEsperado},origemConfiavel);
}
