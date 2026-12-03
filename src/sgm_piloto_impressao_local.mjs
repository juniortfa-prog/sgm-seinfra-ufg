// SGM V55.7 / Etapa 3D.11A - distribuicao IMPRESSA de roteiros APROVADOS, locais e ficticios.
// A entrada 'model' ja deve provir de sgm_consultar_programacao autorizada no PostgreSQL local.
// Nao concede privilegios, nao altera dados, nao imprime roteiros pendentes.
const escapar = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
})[c]);
const formatoData = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso)
  ? `${iso.slice(8,10)}/${iso.slice(5,7)}/${iso.slice(0,4)}` : '—';
const temTexto = x => typeof x === 'string' && x.trim().length > 0;

// Nao usa status inventado ou calculado no navegador: somente review='aprovado' da RPC.
export function selecionarRoteirosAprovados(model, dia) {
  if (!model || !Array.isArray(model.kanban) || !/^\d{4}-\d{2}-\d{2}$/.test(dia || '')) {
    throw Error('Data ou programação inválida para distribuição.');
  }
  const vistos = new Set();
  const selecionados = [];
  for (const rota of model.kanban) {
    if (rota?.dia !== dia || rota.revisao !== 'aprovado') continue;
    if (!temTexto(rota.id) || vistos.has(rota.id) || !temTexto(rota.equipe) ||
        !temTexto(rota.oficina) || !Array.isArray(rota.ot) || !rota.ot.length) {
      throw Error('Roteiro aprovado inconsistente. Atualize a consulta.');
    }
    vistos.add(rota.id);
    const ots = new Set();
    for (const item of rota.ot) {
      if (!temTexto(item.work_order_id) || ots.has(item.work_order_id) ||
          !temTexto(item.title) || !temTexto(item.location_label) ||
          !Number.isSafeInteger(item.os_count) || item.os_count < 1) {
        throw Error('OT de roteiro aprovado inconsistente. Atualize a consulta.');
      }
      ots.add(item.work_order_id);
    }
    selecionados.push(rota);
  }
  return selecionados;
}

export function htmlRoteirosDia(model, dia, perfil, alvos = null, aprovacoes = null) {
  if (aprovacoes !== null && !Array.isArray(aprovacoes)) throw Error('Metadados de aprovacao invalidos.');
  if (alvos !== null && !Array.isArray(alvos)) throw Error('OS autorizadas indisponíveis para impressão.');
  const vinculadas = new Map();
  if (alvos !== null) for (const os of alvos) {
    if (typeof os?.work_order_id !== 'string' || typeof os?.os_id !== 'string' ||
        !os.os_id || !['pendente','concluida','em_execucao','nao_executada'].includes(os.os_state))
      throw Error('Identificação individual de OS inconsistente.');
    const lista = vinculadas.get(os.work_order_id) || [];
    if (lista.some(x => x.os_id === os.os_id)) throw Error('OS duplicada na impressão.');
    lista.push(os); vinculadas.set(os.work_order_id, lista);
  }
  if (!temTexto(perfil)) throw Error('Perfil não identificado para impressão.');
  const mapaAprovacoes=new Map();
  for(const aprovacao of aprovacoes||[]){
    if(!aprovacao || !temTexto(aprovacao.route_id) || mapaAprovacoes.has(aprovacao.route_id) ||
       !temTexto(aprovacao.approved_by) || !Number.isFinite(Date.parse(aprovacao.approved_at||'')))
      throw Error('Metadados de aprovacao inconsistentes.');
    mapaAprovacoes.set(aprovacao.route_id,aprovacao);
  }
  const rotas = selecionarRoteirosAprovados(model, dia);
  if (!rotas.length) throw Error('Não há roteiros aprovados com OT nesta data, dentro do seu escopo. Nada foi liberado para impressão.');
  const totalOT = rotas.reduce((n, r) => n + r.ot.length, 0);
  const totalOS = rotas.reduce((n, r) => n + r.ot.reduce((s, ot) => s + ot.os_count, 0), 0);
  const partes = rotas.map((rota, i) => {
    const itens = rota.ot.map((ot, j) => {
      const osIndividuais = vinculadas.get(ot.work_order_id) || [];
      if (alvos !== null && osIndividuais.length !== ot.os_count)
        throw Error('Vínculos OS/OT divergentes na impressão. Atualize o balanço.');
      const detalhamento = alvos === null ? '' : `<br><small>OS originais: ${osIndividuais.map(os =>
        `${escapar(os.os_id)} (${os.os_state==='concluida'?'concluída':'aberta'})`).join(' · ')}</small>`;
      const encerradas=osIndividuais.filter(x=>x.os_state==='concluida').length;
      const concluida=alvos!==null && encerradas===ot.os_count;
      const conferencia=concluida?'<strong class="historico">✓ CONCLUÍDA — HISTÓRICO<br>NÃO REDISTRIBUIR</strong>':
        `<span class="caixa">□ Executado<br>□ Parcial<br>□ Pendente${encerradas?`<br><small>${encerradas} OS já concluída(s)</small>`:''}</span>`;
      return `<tr>
      <td class="centro">${j+1}</td>
      <td><b>${escapar(ot.title)}</b><br><small>OT de homologação: ${escapar(ot.work_order_id)}</small>${detalhamento}</td>
      <td>${escapar(ot.location_label)}</td>
      <td class="centro">${ot.os_count}</td>
      <td>${conferencia}</td>
    </tr>`; }).join('');
    const ap=mapaAprovacoes.get(rota.id);
    if(aprovacoes!==null && !ap)throw Error('Roteiro sem metadados de aprovacao. Atualize o balanco.');
    const quem=ap?escapar(ap.approved_by):'Não informado nesta consulta';
    const quando=ap?escapar(new Date(ap.approved_at).toLocaleString('pt-BR',
      {timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'})):'—';
    return `<section class="roteiro"><h2>Roteiro ${i+1} — ${escapar(rota.equipe)} · ${escapar(rota.oficina)}</h2>
      <p class="resumo"><b>Data:</b> ${formatoData(dia)} &nbsp; <b>Situação:</b> APROVADO
      &nbsp; <b>OT:</b> ${rota.ot.length} &nbsp; <b>OS vinculadas:</b> ${rota.ot.reduce((n,o)=>n+o.os_count,0)}</p>
      <p class="aprovacao"><b>Aprovado por:</b> ${quem} &nbsp; <b>Em:</b> ${quando}</p>
      <table><thead><tr><th style="width:6%">#</th><th style="width:38%">Ordem de Trabalho</th><th style="width:29%">Local</th><th style="width:9%">OS</th><th style="width:18%">Conferência</th></tr></thead>
      <tbody>${itens}</tbody></table>
      <div class="linhas"><b>Encarregado responsável:</b> _________________________________________</div>
      <div class="linhas"><b>Colaborador(es) designado(s):</b> _______________________________________</div>
      <div class="linhas"><b>Pendências, materiais e observações:</b> __________________________________</div>
      <div class="linhas">_________________________________________________________________________</div>
      <div class="linhas"><b>Conferido por:</b> __________________________ &nbsp; <b>Horário:</b> ___________</div>
      <p class="nota">As marcações acima servem apenas para conferência em papel. Não registram execução ou conclusão no SGM.</p>
    </section>`;
  }).join('\n');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>SGM — distribuição fictícia ${formatoData(dia)}</title>
    <style>@page{size:A4;margin:13mm}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#18364c;font-size:10px;line-height:1.4;margin:0}
    header{border-bottom:3px solid #25648a;padding-bottom:10px;margin-bottom:12px}h1{font-size:17px;margin:0 0 6px}h2{font-size:12px;margin:0 0 6px}
    .alerta{padding:8px 10px;background:#fff2da;border:2px solid #cc8a12;color:#593d08;font-weight:700;margin-bottom:12px}
    .stats{display:flex;gap:16px;flex-wrap:wrap;margin:4px 0}.roteiro{border:1px solid #bccfdc;border-radius:6px;padding:10px;margin:0 0 12px;break-inside:avoid-page;page-break-inside:avoid}
    .resumo{padding:4px 0;border-bottom:1px solid #d3e0e9;margin:0 0 6px}table{width:100%;border-collapse:collapse;table-layout:fixed}
    th,td{border:1px solid #c4d4df;padding:6px;text-align:left;vertical-align:top;word-wrap:break-word}
    th{background:#eaf2f7}.centro{text-align:center}.caixa{line-height:1.6;white-space:nowrap}.linhas{padding-top:10px}
    .nota{font-size:9px;color:#4a5d69}.rodape{border-top:1px solid #cbdbe5;font-size:9px;color:#456070;padding-top:9px}
    .historico{color:#176545}.aprovacao{color:#405970;font-size:10px;margin:0 0 7px}
    button{background:#245e81;color:white;border:0;padding:9px 14px;border-radius:4px;cursor:pointer}
    @media print{button{display:none}} </style></head><body>
    <header><h1>SEINFRA/UFG — SGM V55.7 | Distribuição diária de roteiros</h1>
    <div class="stats"><span><b>Dia:</b> ${formatoData(dia)}</span><span><b>Consulta:</b> ${escapar(perfil)}</span>
    <span><b>Roteiros aprovados:</b> ${rotas.length}</span><span><b>OT:</b> ${totalOT}</span><span><b>OS vinculadas:</b> ${totalOS}</span></div></header>
    <div class="alerta">HOMOLOGAÇÃO LOCAL — DADOS FICTÍCIOS. NÃO EXECUTAR SERVIÇOS REAIS COM ESTE DOCUMENTO.</div>
    ${partes}
    <p class="rodape">Somente roteiros aprovados e autorizados para o usuário são exibidos nesta impressão. Não constam horários nem profissionais nomeados nesta consulta. A identificação individual das OS, quando presente, reflete a última consulta autorizada. Aprovação não equivale à execução ou baixa da OS.</p>
    <button type="button" onclick="window.print()">Imprimir / salvar em PDF</button></body></html>`;
}
