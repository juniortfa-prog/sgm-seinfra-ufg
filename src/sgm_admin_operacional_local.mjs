// SGM V55.7 3D.19 - administracao LOCAL de contas ficticias existentes.
// A autorizacao efetiva ocorre dentro das RPCs no PostgreSQL; sem service_role.
const EMAILS = new Set(['sgm-piloto@example.test','sgm-supervisor@example.test','sgm-encarregado@example.test']);
function validadeResposta(data) {
  if (!data || data.mode!=='homologacao_local' || !Array.isArray(data.users) ||
      data.users.length!==3 || !Array.isArray(data.events) || data.events.length>30) {
    throw Error('Resposta administrativa inesperada. Nenhuma alteração foi realizada.');
  }
  const vistos=new Set();
  for(const u of data.users) {
    if(!EMAILS.has(u.email) || vistos.has(u.email) || typeof u.active!=='boolean' ||
       !['gestor','supervisor','encarregado'].includes(u.role) ||
       !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/.test(u.user_id||'') || !Array.isArray(u.scopes)) {
      throw Error('Conta administrativa desconhecida ou inconsistente.');
    }
    vistos.add(u.email);
    for(const s of u.scopes) {
      if(!s.team || !s.office || typeof s.active!=='boolean') throw Error('Escopo administrativo inconsistente.');
    }
  }
  return data;
}
export async function consultarAdminLocal(client,campaignId) {
  if(!client || !campaignId) throw Error('Sessão administrativa indisponível.');
  const {data,error}=await client.rpc('sgm_admin_listar_contas',{p_campaign_id:campaignId});
  if(error) throw Error(`Não foi possível consultar contas: ${error.message}`);
  return validadeResposta(data);
}
export async function alterarPerfilLocal(client,campaignId,u,active) {
  if(!u || u.role==='gestor' || typeof active!=='boolean' || active===u.active)
    throw Error('Mudança de perfil não autorizada.');
  const {data,error}=await client.rpc('sgm_admin_alterar_perfil_ativo',{
    p_campaign_id:campaignId,p_target_user_id:u.user_id,
    p_expected_active:u.active,p_new_active:active
  });
  if(error)throw Error(`Alteração não concluída: ${error.message}`);
  if(!data?.updated || data.user_id!==u.user_id || data.active!==active)
    throw Error('O PostgreSQL não confirmou a alteração. Atualize a consulta.');
  return data;
}
export async function alterarEscopoLocal(client,campaignId,u,s,active) {
  if(!u || u.role==='gestor' || !s || typeof active!=='boolean' || active===s.active)
    throw Error('Mudança de escopo não autorizada.');
  const {data,error}=await client.rpc('sgm_admin_alterar_escopo_ativo',{
    p_campaign_id:campaignId,p_target_user_id:u.user_id,p_team:s.team,p_office:s.office,
    p_expected_active:s.active,p_new_active:active
  });
  if(error)throw Error(`Escopo não modificado: ${error.message}`);
  if(!data?.updated || data.user_id!==u.user_id || data.team!==s.team ||
     data.office!==s.office || data.active!==active)
    throw Error('O PostgreSQL não confirmou o escopo. Atualize a consulta.');
  return data;
}
function elemento(tag,cls,text) {
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(text!==undefined)n.textContent=String(text);
  return n;
}
function botao(text,fn) {
  const b=elemento('button','sgm-admin-btn',text);b.type='button';
  b.addEventListener('click',fn);return b;
}
export function prepararPainelAdminLocal(obterContexto,avisar) {
  const painel=elemento('div','sgm-admin-fundo');painel.hidden=true;
  painel.setAttribute('role','dialog');painel.setAttribute('aria-modal','true');
  painel.setAttribute('aria-label','Administração operacional do SGM local');
  const caixa=elemento('section','sgm-admin-caixa');
  const topo=elemento('div','sgm-admin-topo');
  const titulo=elemento('h2','','Administração operacional · PostgreSQL LOCAL');
  const fechar=botao('Fechar',()=>{painel.hidden=true;});
  topo.append(titulo,fechar);
  const avisoLocal=elemento('p','sgm-admin-aviso',
    'Homologação fictícia. Esta tela consulta contas efetivas do Supabase local. Não cria usuários nem define senhas.');
  const status=elemento('p','sgm-admin-status','');
  const confirmacao=elemento('div','sgm-admin-confirmacao');confirmacao.hidden=true;
  confirmacao.setAttribute('role','group');
  confirmacao.setAttribute('aria-label','Confirmar alteração administrativa');
  const corpo=elemento('div','sgm-admin-corpo');
  caixa.append(topo,avisoLocal,status,confirmacao,corpo);painel.append(caixa);document.body.append(painel);
  const css=elemento('style');css.textContent=`
  .sgm-admin-fundo:not([hidden]){position:fixed;inset:0;background:#061629c9;z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px}
  .sgm-admin-caixa{width:min(1080px,95vw);max-height:93vh;overflow:auto;background:#f6f9fd;border-radius:12px;padding:22px;font:14px Arial,sans-serif;color:#142c46;box-shadow:0 18px 50px #06162955}
  .sgm-admin-topo{display:flex;justify-content:space-between;align-items:center;gap:12px}.sgm-admin-topo h2{font-size:20px;margin:0}
  .sgm-admin-btn{border:1px solid #9db4cd;background:white;color:#154e85;border-radius:7px;padding:8px 12px;cursor:pointer;font:inherit}
  .sgm-admin-btn:disabled{opacity:.5;cursor:not-allowed}.sgm-admin-btn:hover:not(:disabled){background:#e5f1ff}
  .sgm-admin-aviso{border-left:4px solid #d69a13;background:#fff9e8;padding:10px 14px}.sgm-admin-status{min-height:20px}
  .sgm-admin-confirmacao:not([hidden]){display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px 14px;margin:8px 0 14px;background:#fff4d9;border:1px solid #d3a34a;border-radius:7px}
  .sgm-admin-confirmacao p{flex-basis:100%;margin:0;font-weight:600;color:#513809}
  .sgm-admin-confirmacao .sgm-admin-btn:first-of-type{background:#1261a5;color:#fff;border-color:#1261a5}
  .sgm-admin-table{border-collapse:collapse;width:100%;background:white;margin:12px 0 20px}.sgm-admin-table th,.sgm-admin-table td{padding:10px;text-align:left;border:1px solid #e2eaf2;vertical-align:top}
  .sgm-admin-table th{background:#e9f1f9}.sgm-admin-chip{display:inline-block;padding:3px 7px;background:#e5f4e9;border-radius:12px}
  .sgm-admin-micro{font-size:12px;color:#53697f}.sgm-admin-audit{padding:6px 0;border-bottom:1px solid #dce5ee}
  `;document.head.append(css);
  let dados=null,ocupado=false;
  const mostrarErro=e=>{status.textContent=e?.message||String(e);status.style.color='#b1321a';avisar?.(status.textContent,true);};
  const render=()=>{
    corpo.replaceChildren();
    const h=elemento('h3','','Contas efetivamente autenticadas no Supabase local');corpo.append(h);
    const t=elemento('table','sgm-admin-table');
    const cab=elemento('tr');for(const v of ['Conta','Perfil','Situação','Escopos autorizados','Controle efetivo'])cab.append(elemento('th','',v));
    const head=elemento('thead');head.append(cab);t.append(head);
    const body=elemento('tbody');
    for(const u of dados.users){
      const tr=elemento('tr');
      const email=elemento('td','',u.email);const perfil=elemento('td','',u.role);
      const situacao=elemento('td','',u.active?'Ativo':'Inativo');
      const escopos=elemento('td');
      if(u.role==='gestor')escopos.append(elemento('span','sgm-admin-chip','Todas as equipes'));
      else if(u.scopes.length===0)escopos.append(elemento('span','','Nenhum escopo cadastrado'));
      for(const s of u.scopes){
        const linha=elemento('div','sgm-admin-audit');
        linha.append(elemento('span','',`${s.team} · ${s.office} · ${s.valid_from} a ${s.valid_to||'sem término'} · ${s.active?'ativo':'inativo'} `));
        const b=botao(s.active?'Suspender escopo':'Reativar escopo',async()=>{
          const texto=`${s.active?'Suspender':'Reativar'} escopo ${s.team}/${s.office} de ${u.email}?`;
          solicitarConfirmacao(texto,()=>alterarEscopoLocal(obterContexto().client,obterContexto().campaignId,u,s,!s.active));
        });linha.append(b);escopos.append(linha);
      }
      const controle=elemento('td');
      if(u.role==='gestor')controle.append(elemento('span','sgm-admin-micro','Gestor protegido: sem desativação pela interface'));
      else controle.append(botao(u.active?'Desativar conta':'Ativar conta',async()=>{
        solicitarConfirmacao(`${u.active?'Desativar':'Ativar'} o acesso operacional de ${u.email}?`,
          ()=>alterarPerfilLocal(obterContexto().client,obterContexto().campaignId,u,!u.active));
      }));
      tr.append(email,perfil,situacao,escopos,controle);body.append(tr);
    }
    t.append(body);corpo.append(t);
    corpo.append(elemento('p','sgm-admin-micro',
      'Cadastro inicial de contas, redefinição de senha e novos escopos: Supabase Studio LOCAL. Somente ativação e suspensão de contas e escopos EXISTENTES estão habilitadas aqui.'));
    corpo.append(elemento('h3','','Auditoria das alterações administrativas'));
    if(dados.events.length===0)corpo.append(elemento('p','','Ainda não existem alterações administrativas registradas.'));
    for(const evt of dados.events){
      const linha=elemento('div','sgm-admin-audit',
        `${evt.created_at} · ${evt.actor_email} · ${evt.action} · ${evt.target_email}`);
      corpo.append(linha);
    }
  };
  function limparConfirmacao(){
    confirmacao.hidden=true;
    confirmacao.replaceChildren();
  }
  function solicitarConfirmacao(texto,acao){
    if(ocupado)return;
    limparConfirmacao();
    const mensagem=elemento('p','',texto);
    const confirmar=botao('Confirmar alteração',async()=>{
      if(ocupado)return;
      limparConfirmacao();
      await executar(acao);
    });
    const cancelar=botao('Cancelar',()=>{
      limparConfirmacao();
      status.textContent='Alteração cancelada. Nenhum dado foi modificado.';
      status.style.color='#17476a';
    });
    confirmacao.append(mensagem,confirmar,cancelar);
    confirmacao.hidden=false;
    status.textContent='Confirme a operação abaixo antes de alterar o PostgreSQL LOCAL.';
    status.style.color='#17476a';
    confirmar.focus();
  }
  async function atualizar(){
    if(ocupado)return;limparConfirmacao();ocupado=true;status.style.color='#17476a';status.textContent='Consultando contas autorizadas…';
    try {
      const {client,campaignId,role}=obterContexto();
      if(role!=='gestor')throw Error('Somente o Gestor pode acessar a Administração operacional.');
      dados=await consultarAdminLocal(client,campaignId);
      status.textContent='Consulta autenticada no PostgreSQL LOCAL. Nenhum cadastro demonstrativo foi utilizado.';render();
    }catch(e){corpo.replaceChildren();mostrarErro(e);}finally{ocupado=false;}
  }
  async function executar(acao){
    if(ocupado)return;ocupado=true;status.textContent='Enviando alteração autorizada ao PostgreSQL LOCAL…';
    for(const b of painel.querySelectorAll('button'))b.disabled=true;
    try{
      await acao();
      dados=await consultarAdminLocal(obterContexto().client,obterContexto().campaignId);
      status.textContent='Alteração confirmada e reconsultada no PostgreSQL LOCAL.';status.style.color='#166b37';render();
    }catch(e){mostrarErro(e);}finally{
      ocupado=false;for(const b of painel.querySelectorAll('button'))b.disabled=false;
    }
  }
  return {
    abrir:async()=>{painel.hidden=false;await atualizar();},
    fechar:()=>{painel.hidden=true;limparConfirmacao();corpo.replaceChildren();dados=null;},
    atualizar
  };
}
export function injetarAdministracaoProtegidaV557(html,origin,canal,perfil) {
  if(typeof html!=='string' || !html.includes('</body>') ||
     html.includes('sgm-admin-operacional-protegido'))throw Error('HTML administrativo inesperado.');
  const params=JSON.stringify({origin,canal,gestor:perfil==='gestor'}).replace(/</g,'\\u003c');
  const script=`<script id="sgm-admin-operacional-protegido">(function(){
    const cfg=${params}; const alvo=()=>document.getElementById('content');
    function proteger(){
      const el=alvo();if(!el||el.querySelector('.sgm-admin-operacional-protegido'))return;
      if(!el.textContent.includes('Administração do sistema'))return;
      const div=document.createElement('section');div.className='sgm-admin-operacional-protegido';
      div.style.cssText='background:#fff;border:1px solid #cbddeb;padding:24px;border-radius:9px;margin:20px 0;color:#163651';
      const h=document.createElement('h2');h.textContent='Administração operacional do SGM';div.append(h);
      const p=document.createElement('p');p.textContent='Os cadastros demonstrativos do navegador foram substituídos pela administração autenticada no PostgreSQL LOCAL.';div.append(p);
      if(cfg.gestor){
        const b=document.createElement('button');b.type='button';b.textContent='Abrir Administração operacional';
        b.style.cssText='background:#1762a4;color:white;border:0;border-radius:6px;padding:12px 16px;cursor:pointer';
        b.onclick=()=>parent.postMessage({type:'SGM_PILOTO_ABRIR_ADMIN_V557',canal:cfg.canal},cfg.origin);
        div.append(b);
      }else{const p2=document.createElement('p');p2.textContent='Acesso reservado ao Gestor autenticado.';div.append(p2);}
      el.replaceChildren(div);
    }
    let pendente=false;
    const o=new MutationObserver(()=>{if(pendente)return;pendente=true;queueMicrotask(()=>{pendente=false;proteger()})});
    const conectar=()=>{const el=alvo();if(!el){setTimeout(conectar,100);return;}o.observe(el,{childList:true});proteger();};
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',conectar,{once:true});else conectar();
  })();</script>`;
  // O HTML V55.7 inclui varios '</body>' dentro de scripts de impressao.
  // Inserir no primeiro destrói a sintaxe do documento e exibe JS como texto.
  // Aceitar somente o fechamento FINAL do documento HTML.
  const encerramento=html.match(/<\/body>\s*<\/html>\s*$/i);
  if(!encerramento)throw Error('Fechamento HTML original nao encontrado; injecao bloqueada.');
  const posicao=html.length-encerramento[0].length;
  return html.slice(0,posicao)+script+'\n'+html.slice(posicao);
}
