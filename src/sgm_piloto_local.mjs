// Piloto V55.7: client estritamente local, isolado da integração institucional.
// Não há RPC de escrita, e nenhuma credencial do projeto remoto é consumida.
import { createClient } from '@supabase/supabase-js';
import { consultarProgramacao } from './sgm_programacao_adapter.mjs';
import { montarVisoesProgramacao } from './sgm_visoes_programacao.mjs';

const URL_LOCAL = 'http://127.0.0.1:54321';
const KEY = import.meta.env.VITE_SGM_HOMOLOGACAO_LOCAL_KEY;
const $ = id => document.getElementById(id);
const status = $('estado');
let client;
let modelo;
let modo = 'kanban';
let conectado = false;
let processo = 0;

function aviso(message, tipo='') {
  status.textContent = message;
  status.className = tipo;
}
function dataLocal(date) {
  const ano = date.getFullYear();
  const mes = String(date.getMonth()+1).padStart(2,'0');
  const dia = String(date.getDate()).padStart(2,'0');
  return `${ano}-${mes}-${dia}`;
}
function dataExibida(iso) {
  const [y,m,d] = iso.split('-');
  return `${d}/${m}/${y}`;
}
const el = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined && text !== null) element.textContent = String(text);
  if (className) element.className = className;
  return element;
};
function cartao(item) {
  const box=el('div',null,'cartao');
  box.append(el('strong',item.title),el('small',`${item.location_label} · ${item.os_count} OS`),
    el('small',`Situação: ${item.state} · Revisão: ${item.revision}`));
  return box;
}
function render() {
  const container = $('resultado');
  const indicadores = $('indicadores');
  if (!modelo) {
    container.replaceChildren(el('p','Consulte a programação para visualizar os dados.'));
    indicadores.replaceChildren();
    return;
  }
  const stats = [['Roteiros',modelo.rotaTotal],['OT posicionadas',modelo.otTotal],['Dias com roteiro',modelo.calendario.length]];
  indicadores.replaceChildren(...stats.map(([titulo,n]) => {
    const box=el('div',null,'stat');
    box.append(el('strong',n),el('span',titulo));
    return box;
  }));
  if (!modelo.rotaTotal) {
    container.replaceChildren(el('div','Nenhum roteiro encontrado. Verifique o período e a carga fictícia local.','aviso'));
    return;
  }
  if (modo==='kanban') {
    const cols=el('div',null,'grid');
    for (const route of modelo.kanban) {
      const column=el('article',null,'coluna');
      column.append(el('h3',`${dataExibida(route.dia)} · ${route.equipe}`),
        el('p',`${route.oficina} · ${route.ot.length} OT · ${route.revisao}`));
      route.ot.forEach(item => column.append(cartao(item)));
      if (!route.ot.length) column.append(el('p','Roteiro sem OT.'));
      cols.append(column);
    }
    container.replaceChildren(cols);
  } else if (modo==='agenda') {
    const wrap=el('div',null,'rolagem'), table=el('table');
    const head=el('thead'), tr=el('tr');
    for(const s of ['Dia','Equipe','Oficina','OS consolidada/OT','Local','OS originais','Situação']) tr.append(el('th',s));
    head.append(tr); table.append(head);
    const body=el('tbody');
    for(const item of modelo.agenda) {
      const row=el('tr');
      [dataExibida(item.dia),item.equipe,item.oficina,item.title,item.location_label,item.os_count,item.state]
        .forEach(value=>row.append(el('td',value)));
      body.append(row);
    }
    table.append(body); wrap.append(table); container.replaceChildren(wrap);
  } else {
    const days=el('div',null,'dias');
    for (const day of modelo.calendario) {
      const box=el('div',null,'dia');
      box.append(el('h3',dataExibida(day.dia)),el('p',`${day.roteiros.length} roteiro(s), ${day.ots.length} OT`));
      day.roteiros.forEach(route=>box.append(el('p',`${route.equipe} · ${route.oficina}: ${route.ot.length} OT`)));
      days.append(box);
    }
    container.replaceChildren(days);
  }
}
function alternarAutenticacao(autorizado) {
  conectado = autorizado;
  $('sair').disabled = !autorizado;
  $('carregar').disabled = !autorizado;
  $('entrar').disabled = autorizado;
  $('registrar').disabled = autorizado;
}
async function autenticar(modoRegistro) {
  if (!client) return;
  const senha=$('senha').value;
  if (senha.length<8) { aviso('Informe uma senha local de pelo menos 8 caracteres.','erro'); return; }
  aviso(modoRegistro?'Criando conta de teste...':'Autenticando no banco local...');
  const op=++processo;
  try {
    const email=$('email').value;
    const response=modoRegistro
      ? await client.auth.signUp({email,password:senha})
      : await client.auth.signInWithPassword({email,password:senha});
    $('senha').value='';
    if (response.error) throw new Error('O serviço local recusou a solicitação. Confira a senha e as configurações do Auth local.');
    if (op !== processo) return;
    if (modoRegistro) {
      // Cadastro não significa liberação de acesso; o perfil é criado no fixture SQL local.
      await client.auth.signOut({scope:'local'});
      alternarAutenticacao(false);
      aviso('Conta de teste registrada. Agora execute 01_CARGA_FICTICIA_LOCAL.sql no banco local e depois entre com a mesma senha.','sucesso');
    } else {
      if (!response.data?.session) throw new Error('A autenticação não retornou uma sessão local.');
      alternarAutenticacao(true);
      aviso('Conta local autenticada. Clique em Consultar programação.','sucesso');
    }
  } catch(e) { aviso(e.message,'erro'); }
}
async function carregar() {
  if (!client||!conectado) return;
  const start=$('inicio').value, end=$('fim').value;
  const n=Math.round((new Date(`${end}T00:00:00Z`)-new Date(`${start}T00:00:00Z`))/86400000);
  if (!start||!end||!Number.isFinite(n)||n<0||n>90) {
    aviso('Selecione um período de até 91 dias inclusivos.','erro'); return;
  }
  const op=++processo;
  $('carregar').disabled=true;
  aviso('Consultando a programação pela RPC local...');
  try {
    const campanha=await client.from('sgm_campaigns').select('id').eq('code','sgm-homologacao-ficticia-v557').maybeSingle();
    if (campanha.error||!campanha.data) throw new Error('Campanha fictícia indisponível. Execute a carga de teste no banco local.');
    const data=await consultarProgramacao(client,campanha.data.id,start,end);
    if (op!==processo) return;
    modelo=montarVisoesProgramacao(data);
    render();
    aviso(`Programação local verificada: ${modelo.rotaTotal} roteiros, ${modelo.otTotal} OT. Nenhuma gravação realizada.`,'sucesso');
  } catch(e) {
    modelo=undefined; render(); aviso(e.message,'erro');
  } finally {
    $('carregar').disabled=!conectado;
  }
}

const now=new Date();const last=new Date(now);last.setDate(last.getDate()+7);
$('inicio').value=dataLocal(now);$('fim').value=dataLocal(last);
for(const btn of document.querySelectorAll('[data-modo]')) btn.addEventListener('click',()=>{
  modo=btn.dataset.modo;
  document.querySelectorAll('[data-modo]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
  render();
});
if (location.hostname!=='127.0.0.1' || !/^http:\/\/127\.0\.0\.1:\d+$/.test(location.origin)) {
  aviso('A homologação só pode ser aberta em http://127.0.0.1.','erro');
} else if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(KEY??'')) {
  aviso('Configure VITE_SGM_HOMOLOGACAO_LOCAL_KEY em .env.homologacao.local com a chave PUBLICÁVEL do Supabase LOCAL.','erro');
} else {
  client=createClient(URL_LOCAL,KEY,{auth:{persistSession:false,detectSessionInUrl:false}});
  $('registrar').addEventListener('click',()=>autenticar(true));
  $('entrar').addEventListener('click',()=>autenticar(false));
  $('sair').addEventListener('click',async()=>{
    ++processo;
    alternarAutenticacao(false);modelo=undefined;render();
    await client.auth.signOut({scope:'local'});
    aviso('Sessão local encerrada.','sucesso');
  });
  $('carregar').addEventListener('click',carregar);
  aviso('Ambiente exclusivamente local pronto. Crie uma conta fictícia ou entre.');
}
