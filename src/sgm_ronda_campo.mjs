// SGM V55.46 — /campo/ do Técnico de manutenção: "Minhas rondas" por tema.
// Cada marcação é gravada na hora (se o sinal cair, nada se perde). Texto do banco por textContent.
import {
  SITUACOES, OFICINAS_RONDA, ordenarPredios, agruparItens, progresso, validarMarca, dataHoraBr,
  inicioRonda, iniciarRonda, abrirRonda, marcarItem, restantesOk, finalizarRonda, cancelarRonda, minhasSolicitacoes,
} from './sgm_ronda_dados.mjs';

function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...filhos.flat().filter(f => f != null && f !== false && f !== ''));
  return e;
}
const SIT_ROTULO = { nova: 'Aguardando a gestão', os_aberta: 'OS aberta', descartada: 'Descartada' };
const armar = (bt, texto, acao) => {
  if (bt.dataset.armado !== '1') {
    const antes = bt.textContent; bt.dataset.armado = '1'; bt.textContent = texto;
    setTimeout(() => { if (bt.dataset.armado === '1') { bt.dataset.armado = ''; bt.textContent = antes; } }, 5000);
    return;
  }
  bt.dataset.armado = ''; acao();
};

export function montarRondaCampo({ client, raiz, avisar }) {
  let dados = null, ronda = null, tela = 'inicio', ocupado = false;
  let tema = localStorage.getItem('sgm-ronda-tema') || 'hidraulica';
  const msg = el('p', { class: 'r-msg', role: 'status' });
  const marcar = (t, erro = false) => { msg.textContent = t; msg.dataset.erro = String(erro); };

  async function carregarInicio() {
    marcar('Carregando…');
    try {
      dados = await inicioRonda(client);
      if (!dados.temas.some(t => t.id === tema)) tema = dados.temas[0]?.id ?? 'completa';
      tela = 'inicio'; desenhar(); marcar('');
    } catch (e) { marcar(e.message, true); }
  }

  function telaInicio() {
    const ini = String(dados.nome ?? '').trim().split(/\s+/)[0] || '';
    const h = new Date().getHours();
    const topo = el('div', { class: 'r-topo' },
      el('p', { class: 'ola', text: `${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}${ini ? `, ${ini}` : ''}!` }),
      el('p', { class: 'data', text: dados.areas.length ? dados.areas.map(a => `Área ${a.id} · ${String(a.campus).replace(/^Câmpus\s+/, '')} · ${a.quadras}`).join(' | ') : 'Minhas rondas' }));
    if (!dados.areas.length) {
      return [topo, el('div', { class: 'vazio-ilu' }, el('div', { class: 'ico', 'aria-hidden': 'true', text: '⏳' }),
        el('b', { text: 'Aguardando definição de área pelo gestor' }),
        el('p', { text: 'Quando a gestão vincular você a uma área de manutenção, os prédios aparecem aqui.' }))];
    }
    const andamento = dados.andamento && el('div', { class: 'r-andamento' },
      el('b', { text: 'Ronda em andamento' }),
      el('span', { text: `${dados.andamento.edificacao} · ${dados.andamento.pavimento} · ${nomeTema(dados.andamento.tema)} · ${dados.andamento.marcados} de ${dados.andamento.total}` }),
      el('div', { class: 'r-linha' },
        el('button', { type: 'button', class: 'r-principal', text: 'Continuar ronda', onclick: () => void abrir(dados.andamento.id) }),
        el('button', { type: 'button', class: 'r-sec r-perigo', text: 'Cancelar', onclick: ev => armar(ev.currentTarget, 'Confirmar: cancelar a ronda', () => void cancelar(dados.andamento.id)) })));
    const temas = el('div', { class: 'r-temas', role: 'group', 'aria-label': 'Tema da ronda de hoje' },
      ...dados.temas.map(t => el('button', { type: 'button', 'aria-pressed': String(t.id === tema),
        onclick: () => { tema = t.id; localStorage.setItem('sgm-ronda-tema', tema); desenhar(); } },
        el('span', { text: t.nome }), el('small', { text: `${t.itens} itens` }))));
    const predios = ordenarPredios(dados.edificacoes, tema);
    const conta = { nunca: 0, atrasada: 0, em_dia: 0 };
    predios.forEach(p => { conta[p.situacao.tipo]++; });
    const lista = predios.map(p => {
      const caixa = el('div', { class: 'r-iniciar', hidden: true });
      const pav = el('input', { type: 'text', maxlength: '60', placeholder: 'Pavimento (ex.: Térreo, 1º andar)', list: `pav-${p.id}`, 'aria-label': 'Pavimento' });
      caixa.append(pav, el('datalist', { id: `pav-${p.id}` }, ...(p.pavimentos ?? []).map(v => el('option', { value: v }))),
        el('button', { type: 'button', class: 'r-principal', text: `Começar ronda de ${nomeTema(tema)}`, onclick: () => void iniciar(p, pav.value) }));
      return el('div', { class: 'r-predio' },
        el('div', { class: 'r-predio__topo' }, el('b', { text: p.nome }),
          el('span', { class: `r-selo r-${p.situacao.tipo}`, text: p.situacao.texto })),
        el('div', { class: 'r-predio__info' },
          p.solicitacoes_abertas ? el('span', { text: `${p.solicitacoes_abertas} solicitação(ões) aguardando a gestão` }) : null,
          p.a_confirmar ? el('span', { text: 'localização a confirmar' }) : null),
        dados.andamento ? null : el('button', { type: 'button', class: 'r-sec', text: 'Iniciar ronda',
          onclick: ev => { caixa.hidden = !caixa.hidden; ev.currentTarget.hidden = true; if (!caixa.hidden) { pav.value = p.pavimentos?.[0] ?? ''; pav.focus(); } } }),
        caixa);
    });
    return [topo, andamento,
      el('div', { class: 'cartao-topo' }, el('p', { class: 'r-rotulo', text: 'Tema da ronda de hoje' }), temas,
        el('div', { class: 'numeros' },
          el('div', { class: 'n-imp' }, el('b', { text: String(conta.nunca) }), el('span', { text: 'nunca visitados' })),
          el('div', { class: 'n-ag' }, el('b', { text: String(conta.atrasada) }), el('span', { text: 'atrasados' })),
          el('div', {}, el('b', { text: String(conta.em_dia) }), el('span', { text: 'em dia' })))),
      ...lista,
      el('button', { type: 'button', class: 'r-sec r-largo', text: 'Minhas solicitações', onclick: () => void verSolicitacoes() }),
      el('details', { class: 'r-regras' }, el('summary', { text: 'ⓘ Como usar · regras do pequeno reparo' }),
        el('ul', {}, ...['Serviço rápido (até cerca de 30 min), com ferramenta manual e material simples do estoque.',
          'Feito do chão ou com escada de até 2 m. Acima disso é trabalho em altura (NR-35): vai para a oficina.',
          'Sem abrir quadro elétrico e sem mexer em fiação energizada (NR-10). Lâmpada, espelho ou resistência só com o disjuntor desligado.',
          'Sem quebrar parede, piso ou forro.',
          'Abra OS quando passar desses limites, quando o problema voltar depois do reparo ou quando faltar peça.'].map(t => el('li', { text: t }))))];
  }

  const nomeTema = id => (dados?.temas ?? []).find(t => t.id === id)?.nome ?? id;

  function cartaoItem(i) {
    const card = el('div', { class: 'r-item', 'data-situacao': i.marca?.situacao ?? '' });
    const estado = el('small', { class: 'r-estado' });
    const info = el('div', { class: 'r-info', hidden: true },
      el('p', {}, el('b', { text: 'Pequeno reparo: ' }), i.pequeno_reparo),
      el('p', {}, el('b', { text: 'Abrir OS quando: ' }), `${i.abrir_os_quando} → ${i.oficina_indicada}`),
      el('p', {}, el('b', { text: 'Prioridade se falhar: ' }), i.prioridade));
    const extra = el('div', { class: 'r-extra' });
    const botoes = el('div', { class: 'r-sits' }, ...SITUACOES.map(s => el('button', {
      type: 'button', class: `r-sit r-sit--${s.id}`, 'aria-pressed': String(i.marca?.situacao === s.id), text: s.rotulo,
      onclick: () => escolher(s.id) })));
    function formulario(sit) {
      const m = i.marca?.situacao === sit ? i.marca : {};
      if (sit === 'reparado') {
        const feito = el('input', { type: 'text', maxlength: '300', placeholder: 'O que foi feito? (opcional)', value: m.feito ?? '' });
        feito.addEventListener('change', () => void salvar({ situacao: 'reparado', feito: feito.value }));
        return [feito];
      }
      if (sit === 'abrir_os' || sit === 'risco') {
        const ofs = i.oficinas?.length ? i.oficinas : OFICINAS_RONDA;
        const local = el('input', { type: 'text', maxlength: '200', placeholder: 'Local exato (sala, ambiente)', value: m.local ?? '' });
        const desc = el('textarea', { maxlength: '500', rows: '2', placeholder: 'Descreva o problema (mínimo 10 caracteres)' });
        desc.value = m.descricao ?? '';
        const oficina = el('select', { 'aria-label': 'Oficina' }, ...[...new Set([...ofs, ...OFICINAS_RONDA])].map(o => el('option', { value: o, text: o })));
        oficina.value = m.oficina ?? ofs[0];
        return [local, desc, el('label', { class: 'r-of' }, 'Oficina', oficina),
          sit === 'risco' ? el('p', { class: 'r-alerta', text: 'Isole e sinalize a área e avise o encarregado agora.' }) : null,
          el('button', { type: 'button', class: 'r-principal', text: sit === 'risco' ? 'Salvar risco' : 'Salvar solicitação',
            onclick: () => void salvar({ situacao: sit, local: local.value, descricao: desc.value, oficina: oficina.value }) })];
      }
      return [];
    }
    function escolher(sit) {
      botoes.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.classList.contains(`r-sit--${sit}`))));
      extra.replaceChildren(...formulario(sit).filter(Boolean));
      if (sit === 'ok' || sit === 'na' || sit === 'reparado') void salvar({ situacao: sit });
      else { estado.textContent = 'preencha e salve'; estado.dataset.erro = 'false'; extra.querySelector('input')?.focus(); }
    }
    async function salvar(m) {
      const pend = validarMarca(m);
      if (pend) { estado.textContent = pend; estado.dataset.erro = 'true'; return; }
      estado.textContent = 'salvando…'; estado.dataset.erro = 'false';
      try {
        await marcarItem(client, ronda.id, i.id, m);
        i.marca = { ...m };
        card.dataset.situacao = m.situacao;
        estado.textContent = 'salvo'; estado.dataset.erro = 'false';
        if (m.situacao === 'abrir_os' || m.situacao === 'risco') extra.querySelector('.r-principal').textContent = 'Salvo · atualizar';
        atualizarProgresso();
      } catch (e) {
        estado.replaceChildren(`não salvo · ${e.message} `, el('button', { type: 'button', class: 'r-link', text: 'tentar de novo', onclick: () => void salvar(m) }));
        estado.dataset.erro = 'true';
      }
    }
    if (i.marca) { extra.replaceChildren(...formulario(i.marca.situacao).filter(Boolean)); estado.textContent = 'salvo'; }
    card.append(
      el('div', { class: 'r-item__topo' }, el('b', { text: i.item }),
        el('button', { type: 'button', class: 'r-ibt', 'aria-label': 'Como resolver', text: 'ⓘ', onclick: () => { info.hidden = !info.hidden; } })),
      el('p', { class: 'r-verificar', text: i.verificar }), info, botoes, extra, estado);
    return card;
  }

  let barra = null, rodape = null;
  function atualizarProgresso() {
    const p = progresso(ronda.itens);
    if (barra) { barra.querySelector('i').style.width = `${Math.round(100 * p.marcados / Math.max(1, p.total))}%`; barra.querySelector('span').textContent = `${p.marcados} de ${p.total} itens`; }
    if (rodape) { const f = rodape.querySelector('.r-finalizar'); f.disabled = !p.completo; f.textContent = p.completo ? 'Finalizar ronda' : `Finalizar ronda (faltam ${p.faltam})`; }
    document.querySelectorAll('.r-grupo').forEach(g => {
      const lista = ronda.itens.filter(i => i.ambiente === g.dataset.ambiente);
      g.querySelector('summary small').textContent = `${lista.filter(i => i.marca).length}/${lista.length}`;
    });
  }

  function telaChecklist() {
    const p = progresso(ronda.itens);
    barra = el('div', { class: 'r-progresso' }, el('span', { text: `${p.marcados} de ${p.total} itens` }), el('div', {}, el('i', {})));
    const grupos = agruparItens(ronda.itens).map(g => el('details', { class: 'r-grupo', open: g.marcados < g.lista.length, 'data-ambiente': g.ambiente },
      el('summary', {}, g.ambiente, el('small', { text: `${g.marcados}/${g.lista.length}` })), ...g.lista.map(cartaoItem)));
    rodape = el('div', { class: 'r-rodape' },
      el('button', { type: 'button', class: 'r-sec', text: 'Marcar restantes como OK',
        onclick: ev => armar(ev.currentTarget, 'Confirmar: marcar os itens sem marcação como OK', () => void restantes()) }),
      el('button', { type: 'button', class: 'r-principal r-finalizar', onclick: () => { tela = 'finalizar'; desenhar(); } }));
    const r = [el('div', { class: 'r-cabeca' },
      el('button', { type: 'button', class: 'r-voltar', text: '‹ Rondas', onclick: () => void carregarInicio() }),
      el('b', { text: ronda.edificacao }), el('span', { text: `${ronda.pavimento} · ${nomeTema(ronda.tema)}` }), barra),
      ...grupos, rodape];
    setTimeout(atualizarProgresso, 0);
    return r;
  }

  function telaFinalizar() {
    const conta = s => ronda.itens.filter(i => i.marca?.situacao === s).length;
    const obs = el('textarea', { maxlength: '1000', rows: '3', placeholder: 'Observação geral (opcional)' });
    const risco = conta('risco');
    return [el('div', { class: 'r-cabeca' },
      el('button', { type: 'button', class: 'r-voltar', text: '‹ Checklist', onclick: () => { tela = 'checklist'; desenhar(); } }),
      el('b', { text: 'Finalizar ronda' }), el('span', { text: `${ronda.edificacao} · ${ronda.pavimento} · ${nomeTema(ronda.tema)}` })),
    el('div', { class: 'r-resumo' }, ...[['OK', conta('ok')], ['Reparados', conta('reparado')], ['Solicitações', conta('abrir_os')], ['Risco', risco], ['N/A', conta('na')]]
      .map(([t, n]) => el('div', {}, el('b', { text: String(n) }), el('span', { text: t })))),
    risco ? el('p', { class: 'r-alerta', text: 'Isole e sinalize a área e avise o encarregado agora.' }) : null,
    el('p', { class: 'dica', text: 'Cada Abrir OS e cada Risco vira uma solicitação para a gestão. Depois de finalizada, a ronda só pode ser consultada.' }),
    obs,
    el('button', { type: 'button', class: 'r-principal r-largo', text: 'Finalizar ronda', onclick: () => void finalizar(obs.value) })];
  }

  async function verSolicitacoes() {
    marcar('Carregando…');
    try {
      const lista = await minhasSolicitacoes(client);
      tela = 'solicitacoes'; desenhar(lista); marcar('');
    } catch (e) { marcar(e.message, true); }
  }
  function telaSolicitacoes(lista) {
    return [el('div', { class: 'r-cabeca' },
      el('button', { type: 'button', class: 'r-voltar', text: '‹ Rondas', onclick: () => void carregarInicio() }),
      el('b', { text: 'Minhas solicitações' }), el('span', { text: 'O que você apontou nas rondas e a situação na gestão' })),
    ...(lista.length ? lista.map(s => el('div', { class: `r-sol r-sol--${s.situacao}` },
      el('div', { class: 'r-predio__topo' }, el('b', { text: s.edificacao }), el('span', { class: 'r-selo', text: s.situacao === 'os_aberta' ? `OS ${s.os_id}` : SIT_ROTULO[s.situacao] })),
      el('span', { text: `${s.item} · ${s.local} · ${s.oficina}${s.tipo === 'risco' ? ' · RISCO' : ''}` }),
      el('p', { text: s.descricao }),
      s.situacao === 'descartada' && s.motivo ? el('small', { text: `Motivo: ${s.motivo}` }) : null,
      el('small', { text: dataHoraBr(s.criada_em) })))
      : [el('div', { class: 'vazio-ilu' }, el('b', { text: 'Nenhuma solicitação ainda' }), el('p', { text: 'O que você marcar como Abrir OS ou Risco aparece aqui.' }))])];
  }

  function desenhar(extra) {
    const partes = tela === 'inicio' ? telaInicio() : tela === 'checklist' ? telaChecklist() : tela === 'finalizar' ? telaFinalizar()
      : tela === 'solicitacoes' ? telaSolicitacoes(extra ?? []) : extra;
    raiz.replaceChildren(msg, ...[].concat(partes).filter(Boolean));
    window.scrollTo(0, 0);
  }

  async function abrir(id) {
    marcar('Abrindo a ronda…');
    try { ronda = await abrirRonda(client, id); tela = 'checklist'; desenhar(); marcar(''); }
    catch (e) { marcar(e.message, true); }
  }
  async function iniciar(p, pavimento) {
    if (ocupado) return;
    if (!String(pavimento ?? '').trim()) { marcar('Informe o pavimento (ex.: Térreo, 1º andar).', true); return; }
    ocupado = true; marcar('Iniciando…');
    try { const r = await iniciarRonda(client, p.id, tema, pavimento); await abrir(r.id); }
    catch (e) { marcar(e.message, true); } finally { ocupado = false; }
  }
  async function restantes() {
    marcar('Marcando os restantes como OK…');
    try { await restantesOk(client, ronda.id); await abrir(ronda.id); marcar('Itens sem marcação marcados como OK.'); }
    catch (e) { marcar(e.message, true); }
  }
  async function finalizar(obs) {
    if (ocupado) return;
    ocupado = true; marcar('Finalizando…');
    try {
      const r = await finalizarRonda(client, ronda.id, obs);
      const n = (r.abrir_os ?? 0) + (r.risco ?? 0);
      tela = 'feito';
      desenhar([el('div', { class: 'vazio-ilu' }, el('div', { class: 'ico', 'aria-hidden': 'true', text: '✓' }),
        el('b', { text: 'Ronda finalizada' }),
        el('p', { text: `${ronda.edificacao} · ${ronda.pavimento}: ${r.ok} OK, ${r.reparado} reparados, ${n} solicitação(ões) enviada(s) para a gestão.` }),
        r.risco ? el('p', { class: 'r-alerta', text: 'Há item de RISCO: isole e sinalize a área e avise o encarregado agora.' }) : null,
        el('button', { type: 'button', text: 'Voltar às rondas', onclick: () => void carregarInicio() }))]);
      marcar(''); avisar?.('Ronda finalizada.');
    } catch (e) { marcar(e.message, true); } finally { ocupado = false; }
  }
  async function cancelar(id) {
    marcar('Cancelando…');
    try { await cancelarRonda(client, id); await carregarInicio(); marcar('Ronda cancelada.'); }
    catch (e) { marcar(e.message, true); }
  }

  return { abrir: () => void carregarInicio() };
}
