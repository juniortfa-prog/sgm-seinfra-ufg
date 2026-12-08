// SGM V55.40 — Administração → Áreas de manutenção (somente gestor).
// Lista os prédios com a área de cada um; o gestor muda a área, o nome, tira da ronda
// (com motivo) e cadastra prédio novo. Todo texto vindo do banco entra por textContent.
import {
  FILTROS_ESPECIAIS, rotuloArea, contarPorArea, filtrarPredios, validarPredio, montarPredio, mudou,
  listarAreas, salvarPredio,
} from './sgm_areas.mjs';

const $ = id => document.getElementById(id);
function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v;
    else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...filhos.filter(f => f != null && f !== ''));
  return e;
}

export function montarAreasManutencao({ getClient, getSessao, avisar }) {
  const dlg = $('painelAreas'), bt = $('areas'), msg = $('msgAreas');
  const marcar = (t, erro = false) => { msg.textContent = t; msg.dataset.erro = String(erro); };
  let areas = [], predios = [], filtro = '', carregando = false;

  const opcoesArea = (atual, comSemArea, curto = false) => [
    ...(comSemArea ? [el('option', { value: '', text: 'Sem área' })] : [el('option', { value: '', text: 'Escolha a área' })]),
    ...areas.map(a => el('option', { value: a.id, text: rotuloArea(a, { curto }), title: rotuloArea(a), selected: a.id === atual })),
  ];

  function desenharResumo() {
    const conta = contarPorArea(areas, predios);
    const botao = (valor, titulo, n, extra) => el('button', {
      type: 'button', class: 'area-chip', 'data-filtro': valor, 'aria-pressed': String(filtro === valor), title: extra || titulo,
    }, el('strong', { text: titulo }), el('span', { text: String(n) }));
    const chips = [botao('', 'Todas', predios.length)];
    for (const a of areas) {
      const c = conta.get(a.id);
      chips.push(botao(a.id, a.id, c.total, `${rotuloArea(a)} · ${c.total} prédios${c.fora ? ` (${c.fora} fora da ronda)` : ''}`));
    }
    if (conta.get('').total) chips.push(botao('sem-area', 'Sem área', conta.get('').total));
    $('areasResumo').replaceChildren(...chips);
    const sel = $('areasFiltro'), atual = filtro;
    sel.replaceChildren(el('option', { value: '', text: 'Todas as áreas' }),
      ...areas.map(a => el('option', { value: a.id, text: rotuloArea(a) })),
      ...FILTROS_ESPECIAIS.map(f => el('option', { value: f.valor, text: f.rotulo })));
    sel.value = atual;
  }

  function linha(p) {
    const tr = el('tr', { 'data-id': String(p.id) });
    const nome = el('input', { type: 'text', maxlength: '200', value: p.nome, 'aria-label': 'Nome do prédio' });
    const area = el('select', { 'aria-label': 'Área do prédio' }, ...opcoesArea(p.area_id, Boolean(p.catalog_building_id), true));
    area.value = p.area_id ?? '';
    const ronda = el('input', { type: 'checkbox', checked: p.na_ronda });
    const motivo = el('input', { type: 'text', maxlength: '300', value: p.motivo_fora_ronda ?? '', placeholder: 'Motivo (obrigatório)',
      'aria-label': 'Motivo de ficar fora da ronda', class: 'area-motivo' });
    motivo.hidden = p.na_ronda;
    const confirmar = el('input', { type: 'checkbox', checked: p.localizacao_a_confirmar });
    const salvar = el('button', { type: 'button', class: 'area-salvar', disabled: true, text: 'Salvar' });
    const atual = () => montarPredio({ id: p.id, revisao: p.revisao, catalog_building_id: p.catalog_building_id, nome: nome.value,
      area_id: area.value, na_ronda: ronda.checked, motivo_fora_ronda: motivo.value, localizacao_a_confirmar: confirmar.checked });
    const conferir = () => { motivo.hidden = ronda.checked; salvar.disabled = !mudou(p, atual()); tr.classList.toggle('alterada', !salvar.disabled); };
    for (const c of [nome, area, ronda, motivo, confirmar]) { c.addEventListener('input', conferir); c.addEventListener('change', conferir); }
    salvar.addEventListener('click', async () => {
      const dados = atual();
      const pend = validarPredio({ ...dados, catalog_building_id: p.catalog_building_id });
      if (pend) { marcar(`${p.nome}: ${pend}`, true); (ronda.checked ? nome : motivo).focus(); return; }
      salvar.disabled = true; marcar(`Gravando ${dados.nome}…`);
      try {
        const r = await salvarPredio(getClient(), dados);
        Object.assign(p, r);
        marcar(`${r.nome} salvo${r.area_id ? ` · Área ${r.area_id}` : ''}${r.na_ronda ? '' : ' · fora da ronda'}.`);
        desenharResumo(); desenharLista();
      } catch (e) { marcar(e.message, true); salvar.disabled = false; }
    });
    const situacao = el('td', { class: 'area-situacao' },
      p.catalog_building_id ? el('span', { class: 'selo', text: `Catálogo ${p.catalog_building_id}`, title: 'Ligado ao catálogo das OS' })
        : el('span', { class: 'selo selo--novo', text: 'Prédio novo', title: 'Fora do catálogo; também aparece no Nova OS' }),
      p.nome_origem && p.nome_origem !== p.nome ? el('small', { text: `Na apresentação: ${p.nome_origem}` }) : null);
    tr.append(
      el('td', {}, nome),
      el('td', {}, area),
      el('td', { class: 'area-ronda' }, el('label', {}, ronda, ' Na ronda'), motivo),
      el('td', { class: 'area-confirmar' }, el('label', { title: 'Localização a confirmar no mapa' }, confirmar, ' A confirmar')),
      situacao,
      el('td', {}, salvar));
    return tr;
  }

  function desenharLista() {
    const lista = filtrarPredios(predios, { filtro, busca: $('areasBusca').value });
    $('areasLista').replaceChildren(...(lista.length ? lista.map(linha)
      : [el('tr', {}, el('td', { colspan: '6', class: 'dica', text: 'Nenhum prédio com esse filtro.' }))]));
    $('areasTotal').textContent = `${lista.length} de ${predios.length} prédios`;
  }

  async function carregar() {
    if (carregando) return;
    carregando = true; marcar('Carregando áreas e prédios…');
    try {
      ({ areas, edificacoes: predios } = await listarAreas(getClient()));
      $('anArea').replaceChildren(...opcoesArea('', false));
      desenharResumo(); desenharLista(); marcar('');
    } catch (e) { marcar(e.message, true); } finally { carregando = false; }
  }

  bt.addEventListener('click', () => {
    if (getSessao()?.role !== 'gestor') return;
    $('areasFormNovo').hidden = true;
    dlg.showModal();
    void carregar();
  });
  $('fecharAreas').addEventListener('click', () => dlg.close());
  $('areasBusca').addEventListener('input', desenharLista);
  $('areasFiltro').addEventListener('change', e => { filtro = e.target.value; desenharResumo(); desenharLista(); });
  $('areasResumo').addEventListener('click', e => {
    const b = e.target.closest('[data-filtro]');
    if (!b) return;
    filtro = b.dataset.filtro; desenharResumo(); desenharLista();
  });
  $('areasNovo').addEventListener('click', () => {
    const f = $('areasFormNovo');
    f.hidden = !f.hidden;
    if (!f.hidden) { f.reset(); if (/^\d{2}$/.test(filtro)) $('anArea').value = filtro; $('anNome').focus(); }
  });
  $('anCancelar').addEventListener('click', () => { $('areasFormNovo').hidden = true; });
  $('areasFormNovo').addEventListener('submit', async ev => {
    ev.preventDefault();
    const dados = montarPredio({ nome: $('anNome').value, area_id: $('anArea').value, na_ronda: true,
      localizacao_a_confirmar: $('anConfirmar').checked });
    const pend = validarPredio(dados, { novo: true });
    if (pend) { marcar(pend, true); return; }
    $('anSalvar').disabled = true; marcar(`Cadastrando ${dados.nome}…`);
    try {
      const r = await salvarPredio(getClient(), dados);
      predios.push({ ...r, nome_origem: null });
      $('areasFormNovo').hidden = true;
      filtro = r.area_id; $('areasBusca').value = r.nome;
      desenharResumo(); desenharLista();
      marcar(`${r.nome} cadastrado na Área ${r.area_id}. Ele já aparece no Nova OS.`);
      avisar(`Prédio ${r.nome} cadastrado na Área ${r.area_id}.`);
    } catch (e) { marcar(e.message, true); } finally { $('anSalvar').disabled = false; }
  });

  return {
    atualizar: () => { const s = getSessao(); bt.hidden = !s || s.role !== 'gestor'; },
    fechar: () => { if (dlg.open) dlg.close(); bt.hidden = true; },
  };
}
