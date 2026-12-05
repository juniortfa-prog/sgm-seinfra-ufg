// SGM V55.22 — Botão "Conferência de campo (N)" na /operacao/ (encarregado, supervisor, gestor).
// Confirmar = baixa no banco com a data e o autor do relato; Devolver = volta para o colaborador.
import { listarConferencia, conferirRelato } from './sgm_campo_dados.mjs';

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
const quando = ts => new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const marcar = (alvo, t, erro = false) => { alvo.textContent = t; alvo.dataset.erro = String(erro); };
const PODE = ['gestor', 'supervisor', 'encarregado'];

export function montarConferenciaCampo({ getClient, getSessao, avisar, aoMudar }) {
  const dlg = $('painelCampo'), bt = $('conferencia'), msg = $('msgCampo');
  let ocupado = false;

  async function contar() {
    const s = getSessao();
    bt.hidden = !s || !PODE.includes(s.role);
    if (bt.hidden) return;
    try {
      const n = (await listarConferencia(getClient(), s.campaignId)).length;
      bt.textContent = n ? `Conferência de campo (${n})` : 'Conferência de campo';
      bt.classList.toggle('alerta', n > 0);
    } catch { bt.textContent = 'Conferência de campo'; }
  }

  function linha(f) {
    const obs = el('input', { type: 'text', maxlength: '500', placeholder: 'Observação (obrigatória para devolver)' });
    const agir = decisao => acao(decisao === 'confirmar' ? 'Gravando a baixa…' : 'Devolvendo…', async () => {
      await conferirRelato(getClient(), getSessao().campaignId, f.report_id, decisao, obs.value);
      return decisao === 'confirmar'
        ? `OS ${f.req ?? f.os_id}: ${f.kind === 'executada' ? 'concluída' : 'registrada como impedida'} com a data de ${quando(f.reported_at).slice(0, 5)} (${f.reported_by}).`
        : `OS ${f.req ?? f.os_id} devolvida para ${f.reported_by}.`;
    });
    return el('div', { class: 'cartao' },
      el('div', { class: 'linha' }, el('strong', { text: `OS ${f.req ?? f.os_id}` }), el('span', { text: `${f.team} · ${f.office} · ${f.location}` })),
      el('p', { class: 'dica', text: `${f.kind === 'executada' ? '✔ Executada' : '✖ Não executada'} — marcado por ${f.reported_by} em ${quando(f.reported_at)}${f.note ? ` · “${f.note}”` : ''}` }),
      el('p', { class: 'dica', text: [f.service, f.local].filter(Boolean).join(' · ') }),
      obs,
      el('div', { class: 'linha', style: 'margin-top:.5rem' },
        el('button', { type: 'button', text: f.kind === 'executada' ? 'Confirmar baixa' : 'Confirmar impedimento', onclick: () => agir('confirmar') }),
        el('button', { type: 'button', class: 'recusar', text: 'Devolver', onclick: () => agir('devolver') })));
  }

  async function carregar() {
    const itens = await listarConferencia(getClient(), getSessao().campaignId);
    $('listaCampo').replaceChildren(...(itens.length ? itens.map(linha) : [el('p', { class: 'dica', text: 'Nada aguardando conferência.' })]));
  }

  async function acao(rotulo, fn) {
    if (ocupado) return;
    ocupado = true;
    dlg.querySelectorAll('button,input').forEach(b => { b.disabled = true; });
    marcar(msg, rotulo);
    try {
      const texto = await fn();
      await carregar(); marcar(msg, texto); avisar(texto);
      try { await aoMudar(); } catch { /* o aviso já foi dado */ }
    } catch (e) {
      marcar(msg, e.message, true);
      dlg.querySelectorAll('button,input').forEach(b => { b.disabled = false; });
    } finally { ocupado = false; void contar(); }
  }

  bt.addEventListener('click', async () => {
    marcar(msg, 'Carregando…'); dlg.showModal();
    try { await carregar(); marcar(msg, ''); } catch (e) { marcar(msg, e.message, true); }
  });
  $('fecharCampo').addEventListener('click', () => dlg.close());
  return { contar, fechar: () => { if (dlg.open) dlg.close(); bt.hidden = true; } };
}
