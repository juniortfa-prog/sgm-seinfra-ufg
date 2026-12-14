// SGM V55.20 — Botão "Relatório da semana" da faixa da página de operação.
import { montarRelatorio, semanasComOT, segundaDaSemana, diasDaSemana } from './sgm_relatorio_semana.mjs';

const $ = id => document.getElementById(id);
const br = s => s.split('-').reverse().join('/');
const siteDaOT = (ot, rows) => {
  const obter = id => rows instanceof Map ? rows.get(id) : rows?.[id];
  return [...new Set((ot?.os_ids ?? []).map(id => obter(id)?.site).filter(Boolean))];
};
const matchLocal = (ot, rows, site) => !site || siteDaOT(ot,rows).includes(site);
// A mesma OT não pode aparecer duas vezes nas contagens da semana.
// A função é pura para permitir teste sem navegador ou acesso ao banco.
export function contarOtSemanais(kanban) {
  const porSemana = new Map();
  for (const rota of Array.isArray(kanban) ? kanban : []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rota?.dia ?? '')) continue;
    const semana = segundaDaSemana(rota.dia);
    if (!porSemana.has(semana)) porSemana.set(semana, new Set());
    const ids = porSemana.get(semana);
    for (const ot of rota.ot ?? []) {
      if (ot?.state === 'cancelada') continue;
      const id = ot?.work_order_id ?? ot?.id ?? ot?.ot_id;
      if (id) ids.add(String(id));
    }
  }
  return new Map([...porSemana].map(([semana, ids]) => [semana, ids.size]));
}
const opcao = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; return o; };

export function montarRelatorioSemana({ getSessao, hoje }) {
  const dlg = $('painelRelatorio'), msg = $('msgRelatorio');
  const marcar = (t, erro = false) => { msg.textContent = t; msg.dataset.erro = String(erro); };
  // A lista operacional apresenta só o saldo pendente por padrão.
  // O usuário pode desmarcar a opção para consultar o histórico concluído.
  let filtroInicializado = false;
  function preencher() {
    if (!filtroInicializado) {
      const controle = $('rOcultar');
      if (controle) controle.checked = true;
      filtroInicializado = true;
    }
    const s = getSessao();
    const kanban = s?.pacote?.programacao?.kanban ?? [];
    // Filtro independente da equipe: utiliza o campo de localidade de cada OS.
    let seletorLocal = $('rLocalidade');
    if (!seletorLocal) {
      const oficina = $('rOficina');
      const campo = document.createElement('label');
      campo.textContent = 'Localidade / campus ';
      seletorLocal = document.createElement('select');
      seletorLocal.id = 'rLocalidade';
      seletorLocal.name = 'localidade';
      campo.append(seletorLocal);
      oficina?.closest('label')?.after(campo);
      if (!seletorLocal.isConnected) $('formRelatorio')?.prepend(campo);
    }
    const sites = [...new Set(kanban.flatMap(r => (r.ot ?? []).flatMap(o => siteDaOT(o, s?.rows))))]
      .sort((a,b)=>a.localeCompare(b,'pt-BR'));
    const selecaoAnterior = seletorLocal.value;
    seletorLocal.replaceChildren(opcao('', 'Todos os campi / localidades'), ...sites.map(x => opcao(x,x)));
    seletorLocal.value = sites.includes(selecaoAnterior) ? selecaoAnterior : '';
    // Aos sábados e domingos, abrir por padrão a próxima semana operacional.
    const hojeLocal=hoje();
    const atualSemana=segundaDaSemana(hojeLocal);
    const diaSemana=new Date(hojeLocal+'T12:00:00Z').getUTCDay();
    const atual=diaSemana===0||diaSemana===6
      ? new Date(Date.parse(atualSemana+'T12:00:00Z')+7*86400000).toISOString().slice(0,10)
      : atualSemana;
    // Exibir também as quatro semanas do horizonte móvel, mesmo sem OT gerada.
    // O relatório usa apenas OT efetivamente gravadas no PostgreSQL.
    const futuro = Array.from({ length: 4 }, (_, i) => {
      const d = new Date(atual + 'T12:00:00Z');
      d.setUTCDate(d.getUTCDate() + i * 7);
      return d.toISOString().slice(0, 10);
    });
    const semanas = [...new Set([...semanasComOT(kanban), ...futuro])].sort();
    const contagem = contarOtSemanais(kanban);
    const sel = $('rSemana'), anterior = sel.value;
    sel.replaceChildren(...semanas.map(seg => opcao(seg, `${br(seg).slice(0, 5)} a ${br(diasDaSemana(seg)[4])}${seg === atual ? ' (esta semana)' : ''}${!contagem.get(seg) ? ' · sem OT em roteiro' : ' · ' + contagem.get(seg) + ' OT'}`)));
    if (!semanas.length) sel.append(opcao('', 'Nenhuma semana com OT programada'));
    sel.value = semanas.includes(anterior) ? anterior : (semanas.find(x => x >= atual) ?? semanas.at(-1) ?? '');
    const ofs = [...new Set(kanban.filter(r => r.ot?.length).map(r => r.oficina))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const so = $('rOficina'), antOf = so.value;
    so.replaceChildren(opcao('', 'Todas'), ...ofs.map(o => opcao(o, o)));
    if (ofs.includes(antOf)) so.value = antOf;
    $('rGerar').disabled = !semanas.length;
  }

  $('relatorio').addEventListener('click', () => { marcar(''); preencher(); dlg.showModal(); });
  $('fecharRelatorio').addEventListener('click', () => dlg.close());
  $('formRelatorio').addEventListener('submit', ev => {
    ev.preventDefault();
    const s = getSessao();
    if (!s || !$('rSemana').value) return;
    const primeira = $('rSemana').value;
    const sexta = diasDaSemana(primeira)[4];
    const rotas = s.pacote.programacao.kanban.filter(r => r.dia >= primeira && r.dia <= sexta &&
      (!$('rEquipe').value || r.equipe === $('rEquipe').value) &&
      (!$('rOficina').value || r.oficina === $('rOficina').value) &&
      r.ot.some(o => o.state !== 'cancelada' && matchLocal(o, s.rows, $('rLocalidade')?.value || '')));
    if (!rotas.length || (s.inicio?.aprovacaoObrigatoria !== false && rotas.some(r => r.revisao !== 'aprovado'))) {
      marcar(!rotas.length ? 'Não há OT oficialmente programada para esta semana. Programe pelo Kanban antes de emitir.' : 'PDF não liberado: os roteiros da semana ainda exigem aprovação.', true);
      return;
    }
    const { html, grupos } = montarRelatorio({
      kanban: s.pacote.programacao.kanban, rows: s.rows, execucao: s.pacote.execucao,
      segunda: $('rSemana').value, equipe: $('rEquipe').value || null, oficina: $('rOficina').value || null,
      localidade: $('rLocalidade')?.value || null,
      ocultarConcluidas: $('rOcultar').checked, geradoEm: new Date().toLocaleString('pt-BR', { dateStyle:'short', timeStyle:'short' }), liberadoEm: s.inicio?.serviceStart, semAprovacao: s.inicio?.aprovacaoObrigatoria === false,
    });
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const janela = window.open(url, '_blank');
    if (!janela) {
      // Alternativa que não depende de uma janela emergente para obter o arquivo.
      const link = document.createElement('a');
      link.href = url;
      link.download = 'SGM-relatorio-' + $('rSemana').value + '.html';
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      marcar('Nova aba bloqueada. O relatório foi disponibilizado em HTML: abra o arquivo no navegador e imprima/salve em PDF.', true);
      return;
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    marcar(grupos ? `Relatório aberto em nova aba (${grupos} lista${grupos > 1 ? 's' : ''}). Lá, clique em "Imprimir / Salvar em PDF".` : 'Relatório aberto: não há OT para essa escolha.');
  });
  function abrirSelecionado({ segunda, equipe = '', oficina = '', localidade = '' } = {}) {
    marcar('');
    preencher();
    const semana = $('rSemana');
    if (/^\d{4}-\d{2}-\d{2}$/.test(segunda)) {
      if (![...semana.options].some(o => o.value === segunda)) {
        const ultima = diasDaSemana(segunda)[4];
        semana.append(opcao(segunda, br(segunda).slice(0, 5) + ' a ' + br(ultima) + ' · semana selecionada'));
      }
      semana.value = segunda;
    }
    $('rEquipe').value = ['Equipe 1','Equipe 2'].includes(equipe) ? equipe : '';
    const oficinas = $('rOficina');
    oficinas.value = [...oficinas.options].some(o => o.value === oficina) ? oficina : '';
    const sites = $('rLocalidade');
    if (sites) sites.value = [...sites.options].some(o => o.value === localidade) ? localidade : '';
    if (!dlg.open) dlg.showModal();
  }
  return { abrirSelecionado, fechar: () => { if (dlg.open) dlg.close(); } };
}
