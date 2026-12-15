// SGM V55.89 — Painel de Resultados (/painel/): números das OS no celular, só consulta.
// Os números vêm prontos do banco (sgm_painel_resultados): só totais e agrupamentos, sem
// descrição das OS nem dados pessoais. O banco confere o perfil (Acompanhamento, Gestor, Supervisor).
import { createClient } from '@supabase/supabase-js';
import { configurarSupabase } from './sgm_auth.mjs';
import { CAMPAIGN_CODE } from './sgm_data_adapter.mjs';
import { instalarOlhoSenha } from './sgm_olho_senha.mjs';
import { pedirNovaSenha } from './sgm_trocar_senha_ui.mjs';

instalarOlhoSenha();

const $ = id => document.getElementById(id);
const PERFIS_PAINEL = ['acompanhamento', 'gestor', 'supervisor'];
const n = v => Number(v || 0).toLocaleString('pt-BR');
const pct = (a, b) => b ? Math.round((a / b) * 1000) / 10 : 0;
const pctTxt = (a, b) => pct(a, b).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const marcar = (alvo, t, erro = false) => { alvo.textContent = t; alvo.dataset.erro = String(erro); };

let client = null, dados = null, aba = 'pend';

export function barrasHtml(lista, { limite = 12 } = {}) {
  const itens = (lista || []).slice(0, limite);
  if (!itens.length) return '<p class="sub">Sem dados.</p>';
  return itens.map(x => {
    const total = Number(x.total || 0), feitas = Number(x.concluidas || 0);
    return `<div class="barra"><div class="rot"><b>${esc(x.nome)}</b><span>${n(feitas)} de ${n(total)} · ${pctTxt(feitas, total)}</span></div>` +
      `<div class="progresso"><i style="width:${pct(feitas, total)}%;background:#0e8a7a"></i></div></div>`;
  }).join('');
}

export function semanasHtml(semanas) {
  const lista = semanas || [];
  const max = Math.max(1, ...lista.map(s => Number(s.concluidas || 0)));
  return lista.map(s => {
    const v = Number(s.concluidas || 0), d = String(s.inicio || '');
    return `<div title="Semana de ${esc(d.split('-').reverse().join('/'))}: ${n(v)} OS"><b>${v ? n(v) : ''}</b><i style="height:${Math.round((v / max) * 100)}%"></i><small>${esc(d.slice(8, 10))}/${esc(d.slice(5, 7))}</small></div>`;
  }).join('');
}

function desenhar() {
  const d = dados; if (!d) return;
  const total = Number(d.total || 0), conc = Number(d.concluidas || 0), canc = Number(d.canceladas || 0), pend = Number(d.pendentes || 0);
  $('kTotal').textContent = n(total);
  $('kConc').textContent = n(conc + canc);
  $('kConcSub').textContent = canc ? `${n(conc)} executadas + ${n(canc)} sem execução` : 'Executadas';
  $('kPend').textContent = n(pend);
  $('kPct').textContent = pctTxt(conc + canc, total);
  $('andamentoSub').textContent = `${n(conc + canc)} de ${n(total)} OS já finalizadas · ${n(pend)} pendentes`;
  $('barraGeral').innerHTML = `<i style="width:${pct(conc, total)}%;background:#0e8a7a"></i><i style="width:${pct(canc, total)}%;background:#9aa9b6"></i>`;
  $('semanas').innerHTML = semanasHtml(d.semanas);
  $('porEquipe').innerHTML = barrasHtml(d.por_equipe);
  $('porCampus').innerHTML = barrasHtml(d.por_campus, { limite: 8 });
  $('porOficina').innerHTML = barrasHtml(d.por_oficina);
  const ed = aba === 'pend' ? d.edificios_pendentes : d.edificios_concluidas;
  $('edificios').innerHTML = (ed || []).map(x => `<li><span><b>${esc(x.nome)}</b><small>${esc(x.campus || '')}</small></span>` +
    `<span class="n">${aba === 'pend' ? n(x.pendentes) + ' pendentes' : n(x.concluidas) + ' concluídas'}</span></li>`).join('') || '<li>Sem dados.</li>';
  const quando = d.gerado_em ? new Date(d.gerado_em) : new Date();
  $('atualizado').textContent = 'Atualizado às ' + quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' de ' + quando.toLocaleDateString('pt-BR');
}

async function carregar() {
  marcar($('msg'), 'Carregando…');
  const { data, error } = await client.rpc('sgm_painel_resultados', { p_campaign_code: CAMPAIGN_CODE });
  if (error || !data) { marcar($('msg'), String(error?.message || 'Não foi possível carregar os números.').replace(/^SGM: /, ''), true); return; }
  dados = data; marcar($('msg'), ''); desenhar();
}

function abrirPainel(nome) {
  $('entrada').hidden = true; $('painel').hidden = false;
  const h = new Date().getHours();
  $('quemPainel').textContent = `${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}${nome ? ', ' + nome : ''}. Situação das ordens de serviço de manutenção da UFG.`;
  void carregar();
}

function fechar(texto = '') {
  dados = null;
  $('painel').hidden = true; $('entrada').hidden = false;
  $('trocaSenha').hidden = true; $('trocaSenha').replaceChildren(); $('entrar').hidden = false;
  marcar($('msgLogin'), texto, !!texto);
}

async function entrarComSessao() {
  const r = await client.rpc('sgm_meu_acesso');
  const s = r.data ?? {};
  if (!s.profile_active || !PERFIS_PAINEL.includes(s.role)) {
    await client.auth.signOut({ scope: 'local' });
    fechar(s.request_status === 'pendente' ? 'Seu acesso ainda aguarda a aprovação da gestão da SEINFRA.'
      : s.request_status === 'recusado' ? `Seu pedido foi recusado${s.decision_note ? `: ${s.decision_note}` : ''}.`
        : 'Esta conta não tem acesso ao Painel de Resultados.');
    return;
  }
  if (s.must_change_password) {
    $('entrar').hidden = true; marcar($('msgLogin'), '');
    const caixa = $('trocaSenha'); caixa.hidden = false;
    await pedirNovaSenha(caixa, client);
    caixa.hidden = true; $('entrar').hidden = false;
  }
  const { data } = await client.auth.getUser();
  const bruto = String(data?.user?.user_metadata?.full_name || '').trim().split(/\s+/)[0] || '';
  abrirPainel(bruto ? bruto.charAt(0).toLocaleUpperCase('pt-BR') + bruto.slice(1).toLocaleLowerCase('pt-BR') : '');
}

$('entrar').addEventListener('submit', async ev => {
  ev.preventDefault();
  const senha = $('senha').value; $('senha').value = '';
  marcar($('msgLogin'), 'Entrando…');
  const { data, error } = await client.auth.signInWithPassword({ email: $('email').value.trim(), password: senha });
  if (error || !data?.session) { marcar($('msgLogin'), 'Não foi possível entrar. Confira o e-mail e a senha.', true); return; }
  await entrarComSessao();
});
$('sair').addEventListener('click', async () => { try { await client.auth.signOut({ scope: 'local' }); } finally { fechar(); } });
$('atualizar').addEventListener('click', () => void carregar());
for (const [id, v] of [['abaPend', 'pend'], ['abaConc', 'conc']]) {
  $(id).addEventListener('click', () => {
    aba = v; $('abaPend').setAttribute('aria-pressed', String(v === 'pend')); $('abaConc').setAttribute('aria-pressed', String(v === 'conc')); desenhar();
  });
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && dados) void carregar(); });

try {
  client = configurarSupabase(createClient, import.meta.env.VITE_SGM_SUPABASE_URL, import.meta.env.VITE_SGM_SUPABASE_PUBLISHABLE_KEY, true, 'sgm-painel');
  const { data } = await client.auth.getSession();
  if (data?.session) await entrarComSessao(); else fechar();
} catch (e) { marcar($('msgLogin'), e.message, true); }
