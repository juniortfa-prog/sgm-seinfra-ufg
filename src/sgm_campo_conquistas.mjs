// SGM V55.91 — Cartão "OS concluídas pela manutenção" na tela de campo.
// Os números vêm prontos do banco (sgm_campo_conquistas): só contagens, nada de descrição ou nomes.
import { CAMPAIGN_CODE } from './sgm_data_adapter.mjs';

const n = v => Number(v || 0).toLocaleString('pt-BR');

// Monta os textos do cartão a partir da resposta do banco (função pura, testada).
export function textosConquistas(d) {
  const total = Number(d?.concluidas || 0), base = Number(d?.total || 0);
  const atual = Number(d?.semana_atual || 0), passada = Number(d?.semana_passada || 0);
  const escopos = Array.isArray(d?.escopos) ? d.escopos : [];
  const equipes = [...new Set(escopos.map(e => e.equipe))];
  let segundo;
  if (equipes.length === 1) {
    const oficinas = escopos.map(e => `${e.oficina}: ${n(e.concluidas)}`).join(' · ');
    segundo = { numero: n(escopos[0].equipe_concluidas), rotulo: `${equipes[0]} · ${oficinas}` };
  } else if (equipes.length > 1) {
    segundo = { numero: n(escopos.reduce((s, e) => s + Number(e.concluidas || 0), 0)), rotulo: 'suas equipes e oficinas' };
  } else {
    const pct = base ? Math.round((total / base) * 1000) / 10 : 0;
    segundo = { numero: pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%', rotulo: 'do passivo resolvido' };
  }
  let meta;
  if (!passada) meta = atual ? `Semana passada: 0 · esta semana já tem ${n(atual)}` : 'Primeira OS da semana ainda por vir';
  else if (atual >= passada) meta = `Semana passada: ${n(passada)} · já superamos!`;
  else meta = `Semana passada: ${n(passada)} · faltam ${n(passada - atual)} para igualar`;
  const barra = passada ? Math.min(100, Math.round((atual / passada) * 100)) : (atual ? 100 : 0);
  return { total: n(total), semana: n(atual), segundo, meta, barra };
}

function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') e.textContent = v; else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v);
  }
  e.append(...filhos.filter(Boolean));
  return e;
}

// Busca e desenha. Se der erro, o cartão some (não atrapalha a lista de OS).
export async function mostrarConquistas(caixa, client) {
  try {
    const r = await client.rpc('sgm_campo_conquistas', { p_campaign_code: CAMPAIGN_CODE });
    if (r.error || !r.data) { caixa.hidden = true; return; }
    const t = textosConquistas(r.data);
    caixa.replaceChildren(
      el('div', { class: 'cq-rotulo', text: 'OS concluídas pela manutenção' }),
      el('div', { class: 'cq-total' }, el('b', { text: t.total }), el('span', { text: 'desde o início' })),
      el('div', { class: 'cq-dois' },
        el('div', {}, el('b', { text: t.semana }), el('span', { text: 'nesta semana' })),
        el('div', {}, el('b', { text: t.segundo.numero }), el('span', { text: t.segundo.rotulo }))),
      el('div', { class: 'cq-barra', 'aria-hidden': 'true' }, el('i', { style: `width:${t.barra}%` })),
      el('div', { class: 'cq-meta', text: t.meta }));
    caixa.hidden = false;
  } catch { caixa.hidden = true; }
}
