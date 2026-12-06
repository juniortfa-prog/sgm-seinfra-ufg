// SGM V55.20 — Botão "Relatório da semana" da faixa da página de operação.
import { montarRelatorio, semanasComOT, segundaDaSemana, diasDaSemana } from './sgm_relatorio_semana.mjs';

const $ = id => document.getElementById(id);
const br = s => s.split('-').reverse().join('/');
const opcao = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; return o; };

export function montarRelatorioSemana({ getSessao, hoje }) {
  const dlg = $('painelRelatorio'), msg = $('msgRelatorio');
  const marcar = (t, erro = false) => { msg.textContent = t; msg.dataset.erro = String(erro); };

  function preencher() {
    const s = getSessao();
    const kanban = s?.pacote?.programacao?.kanban ?? [];
    const semanas = semanasComOT(kanban);
    const atual = segundaDaSemana(hoje());
    const sel = $('rSemana'), anterior = sel.value;
    sel.replaceChildren(...semanas.map(seg => opcao(seg, `${br(seg).slice(0, 5)} a ${br(diasDaSemana(seg)[4])}${seg === atual ? ' (esta semana)' : ''}`)));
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
    const { html, grupos } = montarRelatorio({
      kanban: s.pacote.programacao.kanban, rows: s.rows, execucao: s.pacote.execucao,
      segunda: $('rSemana').value, equipe: $('rEquipe').value || null, oficina: $('rOficina').value || null,
      ocultarConcluidas: $('rOcultar').checked, geradoEm: br(hoje()), liberadoEm: s.inicio?.serviceStart, semAprovacao: s.inicio?.aprovacaoObrigatoria === false,
    });
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const janela = window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    if (!janela) { marcar('O navegador bloqueou a nova aba. Permita pop-ups para este site e clique de novo.', true); return; }
    marcar(grupos ? `Relatório aberto em nova aba (${grupos} lista${grupos > 1 ? 's' : ''}). Lá, clique em "Imprimir / Salvar em PDF".` : 'Relatório aberto: não há OT para essa escolha.');
  });
  return { fechar: () => { if (dlg.open) dlg.close(); } };
}
