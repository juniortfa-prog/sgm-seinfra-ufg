// SGM V55.20 — Relatório semanal por equipe e oficina (mesmo formato das listas em PDF
// usadas no início do serviço). Gerado no navegador a partir do que o banco devolveu
// para o usuário (respeita o escopo do perfil). Impressão / "Salvar como PDF" pelo navegador.

const NOMES_DIA = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const ESTADO_ROTEIRO = { aprovado: 'roteiro aprovado', rascunho: 'roteiro aguardando aprovação', revisar: 'roteiro em ajuste' };
const ESTADO_OT = { concluida: 'OT concluída', em_execucao: 'em execução' };

const esc = s => String(s ?? '').trim().replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const utc = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const iso = d => d.toISOString().slice(0, 10);
const br = (s, ano = true) => { const [y, m, d] = s.split('-'); return ano ? `${d}/${m}/${y}` : `${d}/${m}`; };

export function segundaDaSemana(dia) {
  const d = utc(dia); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return iso(d);
}
export function diasDaSemana(segunda) {
  return Array.from({ length: 5 }, (_, i) => { const d = utc(segunda); d.setUTCDate(d.getUTCDate() + i); return iso(d); });
}
export const nomeDia = dia => `${NOMES_DIA[utc(dia).getUTCDay()]}, ${br(dia, false)}`;

// Semanas que têm OT nos roteiros (para o seletor), em ordem.
export function semanasComOT(kanban) {
  return [...new Set((kanban ?? []).filter(r => r.ot?.some(o => o.state !== 'cancelada'))
    .map(r => segundaDaSemana(r.dia)))].sort();
}

// Separa por equipe → oficina → dia → OT. "Todas" = null.
// Localidade é identificada pelas OS vinculadas à OT, jamais pela equipe,
// pois uma mesma equipe pode atender outros campi e localidades.
export function selecionar(kanban, { segunda, equipe = null, oficina = null, localidade = null, rows = null }) {
  const buscarOS = id => rows instanceof Map ? rows.get(id) : rows?.[id];
  const daLocalidade = ot => !localidade || (ot.os_ids ?? []).some(id => buscarOS(id)?.site === localidade);
  const dias = new Set(diasDaSemana(segunda));
  const grupos = new Map();
  const vistas = new Set();
  for (const r of kanban ?? []) {
    if (!dias.has(r.dia) || !r.ot?.length) continue;
    if (equipe && r.equipe !== equipe) continue;
    if (oficina && r.oficina !== oficina) continue;
    const ots = [...r.ot].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)).filter(o => {
      if (o.state === 'cancelada' || !o.work_order_id || vistas.has(o.work_order_id) || !daLocalidade(o)) return false;
      vistas.add(o.work_order_id);
      return true;
    });
    if (!ots.length) continue;
    const k = `${r.equipe}|${r.oficina}`;
    if (!grupos.has(k)) grupos.set(k, { equipe: r.equipe, oficina: r.oficina, dias: new Map() });
    const g = grupos.get(k);
    if (!g.dias.has(r.dia)) g.dias.set(r.dia, []);
    g.dias.get(r.dia).push({ roteiro: r, ots });
  }
  return [...grupos.values()].sort((a, b) => a.equipe.localeCompare(b.equipe) || a.oficina.localeCompare(b.oficina, 'pt-BR'));
}

const RESULTADO = { concluida: 'Concluída', nao_executada: 'Impedida', nao_localizada: 'Não localizada', cancelamento_solicitado: 'Cancelamento solicitado', parcial: 'Atendida parcialmente' };

function linhaOS(id, row, ex) {
  const marca = ex?.os_state === 'concluida' ? '✔' : '☐';
  const res = ex?.last_outcome ? `${esc(RESULTADO[ex.last_outcome] ?? ex.last_outcome)}${ex.last_work_day ? ` em ${br(ex.last_work_day, false)}` : ''}${ex.last_responsible ? `<br><span class="dica">${esc(ex.last_responsible)}</span>` : ''}` : '';
  if (!row) return `<tr><td class="ck">${marca}</td><td><b>${esc(id)}</b></td><td colspan="4" class="dica">OS não encontrada na base carregada.</td><td>${res}</td></tr>`;
  let desc = String(row.desc ?? '').trim();
  if (desc.length > 420) desc = desc.slice(0, 417) + '…';
  return `<tr${marca === '✔' ? ' class="feita"' : ''}><td class="ck">${marca}</td><td><b>${esc(row.req || id)}</b></td><td>${esc(row.priority)}<br><span class="dica">GUT ${esc(row.gut ?? '—')}</span></td>`
    + `<td>${esc(row.local || row.unit)}</td><td>${esc(row.service)}</td><td>${esc(desc)}</td><td>${res}</td></tr>`;
}

export function montarRelatorio({ kanban, rows, execucao = [], segunda, equipe = null, oficina = null, localidade = null, ocultarConcluidas = false, geradoEm, liberadoEm, semAprovacao = false }) {
  const exec = new Map((execucao ?? []).map(e => [`${e.work_order_id}|${e.os_id}`, e]));
  const feita = (o, id) => exec.get(`${o.work_order_id}|${id}`)?.os_state === 'concluida';
  const osDe = o => (o.os_ids ?? []).filter(id => !(ocultarConcluidas && feita(o, id)));
  const grupos = selecionar(kanban, { segunda, equipe, oficina, localidade, rows });
  const sexta = diasDaSemana(segunda)[4];
  const periodo = `${br(segunda, false)} a ${br(sexta)}`;
  const busca = id => rows instanceof Map ? rows.get(id) : rows?.[id];
  const secoes = grupos.map(g => {
    const diasOrd = [...g.dias.keys()].sort();
    const totOT = diasOrd.reduce((n, d) => n + g.dias.get(d).reduce((m, x) => m + x.ots.length, 0), 0);
    const totOS = diasOrd.reduce((n, d) => n + g.dias.get(d).reduce((m, x) => m + x.ots.reduce((k, o) => k + osDe(o).length, 0), 0), 0);
    const revisoes = [...new Map(diasOrd.flatMap(dia=>g.dias.get(dia).map(x=>[x.roteiro.id, x.roteiro]))).values()]
      .map(r => String(r.id || '').slice(0,8).toUpperCase() + ' · rev. ' +
        (Number.isInteger(r.revisaoRoteiro) ? r.revisaoRoteiro : 'a conferir'))
      .join(' | ');
    const corpo = diasOrd.map(dia => {
      const itens = g.dias.get(dia);
      const nOS = itens.reduce((m, x) => m + x.ots.reduce((k, o) => k + osDe(o).length, 0), 0);
      if (!nOS) return '';
      const est = semAprovacao ? '' : [...new Set(itens.map(x => ESTADO_ROTEIRO[x.roteiro.revisao] ?? x.roteiro.revisao))].join(' · ');
      const ots = itens.flatMap(x => x.ots).filter(o => osDe(o).length).map(o => `
        <h4>${esc(o.location_label || o.title)} · ${osDe(o).length} OS${ESTADO_OT[o.state] ? ` <span class="selo">${ESTADO_OT[o.state]}</span>` : ''}</h4>
        <table><thead><tr><th class="ck">✔</th><th>Nº OS</th><th>Prioridade</th><th>Local / unidade</th><th>Serviço</th><th>Descrição da solicitação</th><th>Resultado / responsável</th></tr></thead>
        <tbody>${osDe(o).map(id => linhaOS(id, busca(id), exec.get(`${o.work_order_id}|${id}`))).join('')}</tbody></table>`).join('');
      return `<div class="dia"><div class="faixa">${esc(nomeDia(dia))} · ${nOS} OS <span class="est">${esc(est)}</span></div>${ots}</div>`;
    }).join('');
    return `<section><h1>SEINFRA/UFG · SGM — ${esc(g.equipe)} · ${esc(g.oficina)}</h1>
      <p class="sub">Programação da semana de ${periodo} · ${totOT} OT · ${totOS} OS${liberadoEm ? ` · execução liberada a partir de ${br(liberadoEm)}` : ''} · emitido em ${esc(geradoEm)}.</p>
      <p class="sub"><b>Rastreabilidade dos roteiros:</b> ${esc(revisoes)}. ${semAprovacao ? 'Programação registrada no PostgreSQL; aprovação dos roteiros dispensada nesta campanha.' : 'O documento corresponde às revisões aprovadas no momento da emissão.'} Em caso de reprogramação, emita uma nova via.</p>
      <p class="sub">Siga a ordem dos dias. Ao executar, anote o resultado e o responsável — a baixa no sistema será feita depois.</p>
      ${corpo}</section>`;
  }).filter((_, i) => grupos[i] && [...grupos[i].dias.values()].some(l => l.some(x => x.ots.some(o => osDe(o).length))));
  const rotulo = `${equipe ?? 'Todas as equipes'} · ${oficina ?? 'todas as oficinas'}${localidade ? ' · ' + localidade : ''}`;
  const vazio = `<section><h1>SEINFRA/UFG · SGM</h1><p class="sub">Nenhuma OT programada para ${esc(rotulo)} na semana de ${periodo}.</p></section>`;
  return {
    grupos: secoes.length,
    html: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:">
<title>SGM · ${esc(rotulo)} · semana ${periodo}</title>
<style>
@page{size:A4 landscape;margin:11mm 12mm 13mm;@bottom-left{content:"SGM SEINFRA/UFG · ${esc(rotulo)} · semana ${periodo} · gerado em ${esc(geradoEm)}";font:7.5pt system-ui,sans-serif;color:#5a7184}@bottom-right{content:"página " counter(page);font:7.5pt system-ui,sans-serif;color:#5a7184}}
*{box-sizing:border-box}body{margin:0;font:8.5pt/1.3 system-ui,"DejaVu Sans",sans-serif;color:#142d46;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.barra{position:sticky;top:0;background:#17354f;color:#fff;padding:8px 14px;display:flex;gap:12px;align-items:center;font-size:13px}
.barra button{font:inherit;padding:6px 12px;border:0;border-radius:5px;background:#e0f6ed;color:#114f45;cursor:pointer;font-weight:600}
main{padding:10px 14px}section+section{break-before:page;margin-top:24px}
h1{font-size:15pt;color:#0b2f4f;margin:0 0 3px}.sub{color:#33506a;margin:0 0 8px;font-size:9pt}
.faixa{background:#17354f;color:#fff;font-weight:700;font-size:11pt;padding:3px 6px;margin-top:8px;break-after:avoid}
.faixa .est{font-weight:400;font-size:8.5pt;opacity:.85;margin-left:8px}
h4{color:#0b4f7a;font-size:10pt;margin:7px 0 3px;break-after:avoid}.selo{font-size:7.5pt;background:#d9f2e6;color:#11503f;border-radius:3px;padding:1px 5px;font-weight:600}
table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}tr{break-inside:avoid}
th,td{border:.4pt solid #b9c9d6;padding:2px 3px;vertical-align:top;text-align:left;overflow-wrap:anywhere}th{background:#e8f0f6;font-weight:700}
th:nth-child(1){width:3%}th:nth-child(2){width:9%}th:nth-child(3){width:8%}th:nth-child(4){width:17%}th:nth-child(5){width:11%}th:nth-child(6){width:37%}th:nth-child(7){width:15%}
.ck{text-align:center}tr.feita td{background:#eef8f2}.dica{color:#5a7184}
@media print{.barra{display:none}main{padding:0}}
</style></head><body>
<div class="barra"><strong>Relatório da semana · ${esc(rotulo)}</strong><button type="button" onclick="print()">Imprimir / Salvar em PDF</button><span>No destino da impressão, escolha “Salvar como PDF”.</span></div>
<main>${secoes.length ? secoes.join('') : vazio}</main></body></html>`,
  };
}
