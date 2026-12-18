// SGM V55.22 — Tela de campo (/campo/) do Colaborador. Só mostra as OS dos roteiros
// aprovados da equipe/oficina liberada e registra "Executei"/"Não consegui", que vão
// direto como baixa (V55.50: sem conferência). Quem e quando: gravados pelo banco.
import { createClient } from '@supabase/supabase-js';
import { configurarSupabase } from './sgm_auth.mjs';
import { CAMPAIGN_CODE } from './sgm_data_adapter.mjs';
import { semanaDe, periodoCampo, hojeLocal, montarVisao, listarCampo, relatarCampo, textoPrioridade, nomeDia } from './sgm_campo_dados.mjs';
import { instalarOlhoSenha } from './sgm_olho_senha.mjs';
import { pedirNovaSenha } from './sgm_trocar_senha_ui.mjs';
import { montarRondaCampo } from './sgm_ronda_campo.mjs';
import { clienteVerComo, clienteSoLeitura, uuidValido, rotuloPerfil } from './sgm_ver_como.mjs';
import { mostrarConquistas } from './sgm_campo_conquistas.mjs';

instalarOlhoSenha();

const $ = id => document.getElementById(id);
function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  e.append(...filhos.filter(f => f != null && f !== false));
  return e;
}
const marcar = (alvo, t, erro = false) => { alvo.textContent = t; alvo.dataset.erro = String(erro); };
const hora = ts => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dm = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

// V55.48 — /campo/?ver=<pessoa>: o gestor vê a tela de campo dessa pessoa, só leitura.
const verAlvo = (() => { const v = new URLSearchParams(location.search).get('ver'); return uuidValido(v) ? v : null; })();
const verPerfil = new URLSearchParams(location.search).get('perfil') === 'colaborador';   // V55.95
let clienteReal = null;
let client = null, dados = null, modo = 'hoje', diaSel = null, ocupado = false, timer = null;

function preencherFiltros() {
  const sc = dados.scopes;
  const equipes = [...new Set(sc.map(s => s.team))].sort(), oficinas = [...new Set(sc.map(s => s.office))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  for (const [id, lista] of [['fEquipe', equipes], ['fOficina', oficinas]]) {
    const sel = $(id), atual = sel.value || localStorage.getItem('sgm-campo-' + id) || '';
    sel.replaceChildren(...(lista.length > 1 ? [el('option', { value: '', text: 'Todas' })] : []), ...lista.map(v => el('option', { value: v, text: v })));
    if (lista.includes(atual)) sel.value = atual;
  }
}

function botoes(i) {
  if (!i.can_report) return el('span', { class: 'selo lib', text: 'Ainda não liberada para execução' });
  const caixa = el('div', { class: 'acoes' });
  const exec = el('button', { type: 'button', text: 'Executei' });
  const nao = el('button', { type: 'button', class: 'nao', text: 'Não consegui' });
  let armado = null;
  exec.addEventListener('click', () => {
    if (!armado) {   // 1º toque arma; 2º toque confirma (evita toque sem querer).
      exec.textContent = `Confirmar: executei a OS ${i.req ?? ''}`; exec.classList.add('confirma');
      armado = setTimeout(() => { armado = null; exec.textContent = 'Executei'; exec.classList.remove('confirma'); }, 5000);
      return;
    }
    clearTimeout(armado); armado = null;
    void enviar(i, 'executada', '');
  });
  nao.addEventListener('click', () => {
    if (caixa.querySelector('.motivo')) return;
    const campo = el('input', { type: 'text', maxlength: '500', placeholder: 'Motivo: sem acesso, falta de material…', 'aria-label': 'Motivo' });
    caixa.append(el('div', { class: 'motivo' }, campo,
      el('button', { type: 'button', class: 'nao', text: 'Enviar motivo', onclick: () => void enviar(i, 'nao_executada', campo.value) })));
    campo.focus();
  });
  caixa.append(exec, nao);
  return caixa;
}

const classePrioridade = i => {
  const p = String(i.priority ?? '').toLowerCase();
  if (i.gut == null || /sem nota|triagem/.test(p) || !p) return '';
  return /alta|urgente|cr[ií]tica/.test(p) ? 'p-alta' : /m[eé]dia/.test(p) ? 'p-media' : /baixa/.test(p) ? 'p-baixa' : '';
};

function cartao(i) {
  return el('div', { class: `os ${classePrioridade(i)}` },
    el('div', { class: 'topo' }, el('span', { class: 'req', text: `OS ${i.req ?? i.os_id}` }), el('span', { class: 'pri', text: textoPrioridade(i) })),
    el('div', { class: 'serv' }, ...[i.service, i.local].filter(Boolean).map(t => el('span', { text: t }))),
    i.os_state === 'nao_executada' && el('span', { class: 'selo imp', text: `Impedida antes${i.last_note ? `: ${i.last_note}` : ''}` }),
    i.returned && el('span', { class: 'selo dev', text: `Devolvida pelo encarregado: ${i.returned}` }),
    el('div', { class: 'desc', text: i.desc ?? '' }),
    botoes(i));
}

function predio(l) {
  return el('div', { class: 'predio' },
    el('div', { class: 'local' }, el('span', { class: 'pin', 'aria-hidden': 'true', text: '📍' }),
      el('span', { class: 'nome' }, el('b', { text: l.local }), l.ots.length ? el('small', { text: l.ots.join(' · ') }) : null),
      el('span', { class: 'qtd', text: `${l.os.length} OS` })),
    l.mesmoLocalHoje ? el('span', { class: 'perto', text: '★ No mesmo prédio de uma OS de hoje: dá para adiantar' }) : null,
    ...l.os.map(cartao));
}

function vazio(v) {
  const outroDia = v.resumo.find(d => d.n && d.dia !== v.alvo);
  return el('div', { class: 'vazio-ilu' }, el('div', { class: 'ico', 'aria-hidden': 'true', text: '✓' }),
    el('b', { text: modo === 'hoje' ? (v.alvo === dados.today ? 'Nenhuma OS aberta para hoje' : `Nenhuma OS aberta em ${nomeDia(v.alvo)}`) : modo === 'todas' ? 'Nenhuma OS programada nas próximas semanas' : 'Nenhuma OS aberta nesta semana' }),
    el('p', { text: modo === 'todas' ? 'Para esta equipe e oficina, nas próximas 8 semanas.' : 'Para esta equipe e oficina, na programação da semana.' }),
    modo === 'hoje' && outroDia ? el('button', { type: 'button', text: 'Ver a semana', onclick: () => trocarModo('semana') }) : null);
}

function desenhar() {
  const v = montarVisao(dados.items, { modo, hoje: dados.today, dia: diaSel, equipe: $('fEquipe').value, oficina: $('fOficina').value, semana: dados.semana });
  $('resumo').replaceChildren(...v.resumo.map(d => el('button', {
    type: 'button', class: [d.hoje && 'hoje', d.sel && 'sel', !d.n && 'zero'].filter(Boolean).join(' '),
    'aria-pressed': String(!!d.sel), 'aria-label': `${nomeDia(d.dia)}: ${d.n} OS`, onclick: () => { diaSel = d.dia; trocarModo('hoje'); } },
    el('small', { text: d.sigla }), el('b', { text: d.num }), el('i', { text: String(d.n) }))));
  $('numeros').replaceChildren(
    el('div', {}, el('b', { text: String(v.total) }), el('span', { text: modo === 'hoje' ? 'abertas no dia' : modo === 'todas' ? 'programadas (8 semanas)' : 'abertas na semana' })),
    el('div', { class: 'n-ag' }, el('b', { text: String(v.aguardando.length) }), el('span', { text: 'em conferência' })),
    el('div', { class: 'n-imp' }, el('b', { text: String(v.impedidas) }), el('span', { text: 'impedidas' })));
  const lista = $('lista');
  if (!v.dias.length) lista.replaceChildren(vazio(v));
  else lista.replaceChildren(...v.dias.flatMap(d => [
    el('div', { class: 'dia' }, `${d.nome} · ${d.locais.reduce((n, l) => n + l.os.length, 0)} OS`,
      d.hoje ? el('small', { class: 'hoje', text: 'hoje' }) : d.atrasado ? el('small', { text: 'dia já passou' }) : null),
    ...d.locais.map(predio)]));
  $('caixaAguardando').hidden = !v.aguardando.length;
  $('tituloAguardando').textContent = `Aguardando conferência (${v.aguardando.length})`;
  $('listaAguardando').replaceChildren(...v.aguardando.map(i => el('div', { class: 'aguarda' },
    el('b', { text: `OS ${i.req ?? i.os_id}` }),
    el('span', { text: `${i.pending.kind === 'executada' ? 'executada' : 'não executada'} por ${i.pending.mine ? 'você' : i.pending.by} às ${hora(i.pending.at)}${i.day !== dados.today ? ` · roteiro de ${dm(i.day)}` : ''}` }))));
  marcar($('msg'), `Atualizado às ${hora(Date.now())} · a lista se atualiza sozinha a cada minuto`);
}

function trocarModo(m) {
  modo = m;
  if (m !== 'hoje') diaSel = null;
  $('abaHoje').setAttribute('aria-pressed', String(m === 'hoje')); $('abaSemana').setAttribute('aria-pressed', String(m === 'semana'));
  $('abaTodas').setAttribute('aria-pressed', String(m === 'todas'));
  if (dados) desenhar();
}

function saudar() {
  const h = new Date().getHours();
  const nome = String(dados?.name ?? '').trim().split(/\s+/)[0] || '';
  $('ola').textContent = `${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}${nome ? `, ${nome}` : ''}!`;
  const d = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
  $('dataHoje').textContent = d.charAt(0).toUpperCase() + d.slice(1);
  const ini = String(dados?.name ?? '').trim().split(/\s+/).filter(Boolean);
  $('avatar').textContent = ini.length ? (ini[0][0] + (ini.length > 1 ? ini.at(-1)[0] : '')).toUpperCase() : '';
}

async function carregar() {
  if (ocupado) return;
  try {
    const semana = semanaDe(hojeLocal());
    dados = { ...(await listarCampo(client, CAMPAIGN_CODE, periodoCampo(hojeLocal()))), semana };
    // A semana mostra também o dia de hoje quando for fim de semana com roteiro.
    $('quem').textContent = dados.name ?? '';
    preencherFiltros(); saudar(); desenhar();
  } catch (e) { marcar($('msg'), e.message, true); }
  // V55.91: só contagens; no Ver como usa o acesso do gestor (os totais são os mesmos).
  void mostrarConquistas($('conquistas'), client === clienteReal ? client : clienteReal);
}

async function enviar(i, tipo, motivo) {
  if (ocupado) return;
  ocupado = true;
  marcar($('msg'), 'Registrando…');
  try {
    const r = await relatarCampo(client, CAMPAIGN_CODE, { workOrderId: i.work_order_id, osId: i.os_id, tipo, motivo });
    ocupado = false; await carregar();
    // V55.50: o que o colaborador marca já vale (sem conferência).
    marcar($('msg'), tipo === 'executada' ? `OS ${i.req ?? i.os_id} concluída às ${hora(Date.now())}.`
      : `OS ${i.req ?? i.os_id}: não executada às ${hora(Date.now())}. Ela voltou para o Banco de OS com o motivo, para ser reprogramada${r?.ot_cancelada ? ' (a OT ficou vazia e foi cancelada)' : ''}.`);
  } catch (e) { ocupado = false; marcar($('msg'), e.message, true); }
}

// V55.46 — Técnico de manutenção: a /campo/ mostra "Minhas rondas" no lugar da lista de OS.
let rondaCampo = null;
function abrirRonda() {
  document.body.classList.remove('na-entrada');
  $('entrada').hidden = true; $('painel').hidden = true; $('ronda').hidden = false; $('sair').hidden = false;
  clearInterval(timer);
  rondaCampo ??= montarRondaCampo({ client, raiz: $('ronda') });
  rondaCampo.abrir();
}

function abrir() {
  document.body.classList.remove('na-entrada');
  $('ronda').hidden = true;
  $('entrada').hidden = true; $('painel').hidden = false; $('sair').hidden = false;
  void carregar();
  clearInterval(timer);
  timer = setInterval(() => { if (!document.hidden) void carregar(); }, 60000);
}

function fechar(texto = '') {
  document.body.classList.add('na-entrada');
  if (clienteReal) client = clienteReal;
  $('faixaVerComo').hidden = true;
  clearInterval(timer); dados = null;
  $('entrada').hidden = false; $('painel').hidden = true; $('ronda').hidden = true; $('ronda').replaceChildren(); $('sair').hidden = true; $('quem').textContent = ''; $('avatar').textContent = '';
  $('trocaSenha').hidden = true; $('trocaSenha').replaceChildren(); $('entrar').hidden = false;
  marcar($('msgLogin'), texto, !!texto);
}

for (const id of ['fEquipe', 'fOficina']) $(id).addEventListener('change', () => { localStorage.setItem('sgm-campo-' + id, $(id).value); if (dados) desenhar(); });
$('abaHoje').addEventListener('click', () => { diaSel = null; trocarModo('hoje'); });
$('abaSemana').addEventListener('click', () => trocarModo('semana'));
$('abaTodas').addEventListener('click', () => trocarModo('todas'));
$('atualizar').addEventListener('click', () => void carregar());
document.addEventListener('visibilitychange', () => { if (!document.hidden && dados) void carregar(); });

$('entrar').addEventListener('submit', async ev => {
  ev.preventDefault();
  const senha = $('senha').value; $('senha').value = '';
  marcar($('msgLogin'), 'Entrando…');
  const { data, error } = await client.auth.signInWithPassword({ email: $('email').value.trim(), password: senha });
  if (error || !data?.session) { marcar($('msgLogin'), 'Não foi possível entrar. Confira o e-mail e a senha.', true); return; }
  await entrarComSessao();
});

// Confere o acesso; com senha redefinida pela gestão, pede a nova antes de abrir a lista.
async function entrarComSessao() {
  const r = await client.rpc('sgm_meu_acesso');
  const s = r.data ?? {};
  if (!s.profile_active || !['colaborador', 'encarregado', 'supervisor', 'gestor', 'tecnico'].includes(s.role)) {
    await client.auth.signOut({ scope: 'local' });
    fechar(s.request_status === 'pendente' ? 'Seu acesso ainda aguarda a aprovação da gestão.'
      : s.request_status === 'recusado' ? `Seu pedido foi recusado${s.decision_note ? `: ${s.decision_note}` : ''}.`
        : 'Sua conta não tem acesso à tela de campo.');
    return;
  }
  if (s.must_change_password) {
    $('entrar').hidden = true; marcar($('msgLogin'), '');
    const caixa = $('trocaSenha'); caixa.hidden = false;
    $('sair').hidden = false;
    await pedirNovaSenha(caixa, client);
    caixa.hidden = true; $('entrar').hidden = false;
  }
  if (verAlvo && s.role === 'gestor') { await entrarVerComo(); return; }
  if (verPerfil && s.role === 'gestor') {
    client = clienteSoLeitura(clienteReal);
    $('textoVerComo').textContent = 'Vendo como o perfil Colaborador · todas as equipes e oficinas — só leitura, nada é gravado';
    $('faixaVerComo').hidden = false;
    abrir(); return;
  }
  if (s.role === 'tecnico') abrirRonda(); else abrir();
}

// V55.48 — troca o cliente por um que só faz as consultas da pessoa (o banco confere e registra).
async function entrarVerComo() {
  const proxy = clienteVerComo(clienteReal, verAlvo);
  const r = await proxy.rpc('sgm_meu_acesso');
  if (r.error || !r.data?.role) { marcar($('msgLogin'), String(r.error?.message ?? 'Não foi possível abrir a tela desta pessoa.').replace(/^SGM: /, ''), true); return; }
  client = proxy;
  const faixa = $('faixaVerComo');
  $('textoVerComo').textContent = `Vendo como ${r.data.nome ?? r.data.email} · ${rotuloPerfil(r.data.role)} — só leitura, nada é gravado`;
  faixa.hidden = false;
  if (r.data.role === 'tecnico') abrirRonda(); else abrir();
}
$('sair').addEventListener('click', async () => { try { await client.auth.signOut({ scope: 'local' }); } finally { fechar(); } });

try {
  client = clienteReal = configurarSupabase(createClient, import.meta.env.VITE_SGM_SUPABASE_URL, import.meta.env.VITE_SGM_SUPABASE_PUBLISHABLE_KEY, true);
  const { data } = await client.auth.getSession();
  if (data?.session) await entrarComSessao(); else fechar();
} catch (e) { marcar($('msgLogin'), e.message, true); }
