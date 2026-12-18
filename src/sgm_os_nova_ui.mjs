// SGM V55.34 — Botão "Nova OS" da barra superior e painel de cadastro.
// Todo texto que veio do banco entra por textContent.
import {
  PERFIS_CADASTRO_OS, OFICINAS_OS, MOTIVOS_EMERGENCIA, edificacoesPorLocal, filtrarEdificacoes,
  validarOS, montarPayload, cadastrarOS, listarOSCadastradas, listarEdificacoesNovas,
  listarOtsParaOSNova, destinoOSNova,
} from './sgm_os_nova.mjs';

const $ = id => document.getElementById(id);
const br = iso => String(iso ?? '').slice(0, 10).split('-').reverse().join('/');
function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v; else e.setAttribute(k, v);
  }
  e.append(...filhos);
  return e;
}

export function montarCadastroOS({ getClient, getSessao, hoje, avisar, aoCadastrar }) {
  const dlg = $('painelNovaOS'), bt = $('novaOS'), form = $('formNovaOS'), msg = $('msgNovaOS');
  const marcar = (t, erro = false) => { msg.textContent = t; msg.dataset.erro = String(erro); };
  let grupos = [], ocupado = false;

  $('osOficina').replaceChildren(el('option', { value: '', text: 'Escolha a oficina' }), ...OFICINAS_OS.map(o => el('option', { value: o, text: o })));
  $('osMotivo').replaceChildren(el('option', { value: '', text: 'Escolha o motivo' }), ...MOTIVOS_EMERGENCIA.map(o => el('option', { value: o, text: o })));

  function desenharEdificacoes() {
    const sel = $('osEdificio'), atual = sel.value;
    const visiveis = filtrarEdificacoes(grupos, $('osBusca').value);
    sel.replaceChildren(...visiveis.map(g => el('optgroup', { label: g.site }, ...g.lista.map(b => el('option', { value: b.id, text: b.nome })))));
    if ([...sel.options].some(o => o.value === atual)) sel.value = atual;
    $('osSemEdificio').hidden = visiveis.length > 0;
  }

  function prioridade() {
    const emerg = form.querySelector('input[name="osPrioridade"]:checked')?.value === 'emergencial';
    $('osMotivoCaixa').hidden = !emerg;
    if (!emerg) $('osMotivo').value = '';
  }

  async function ultimas() {
    const s = getSessao(), lista = $('osUltimas');
    try {
      const itens = await listarOSCadastradas(getClient(), s.campaignId);
      lista.replaceChildren(...(itens.length ? itens.slice(0, 10).map(i => el('li', {},
        el('strong', { text: i.os_id }), ' ',
        el('span', { text: `${i.building}${i.local && i.local !== i.building ? ` · ${i.local}` : ''} · ${i.team} · ${i.office}` }),
        i.emergency ? el('span', { class: 'os-emerg', text: 'Emergência' }) : '',
        el('small', { text: `Cadastrada por ${i.registered_by} em ${br(i.registered_at)} · aberta em ${br(i.opened_on)}` }),
        el('small', { text: i.desc }))) : [el('li', { class: 'dica', text: 'Nenhuma OS cadastrada no SGM ainda.' })]));
    } catch (e) { lista.replaceChildren(el('li', { class: 'dica', text: e.message })); }
  }

  function limpar() {
    form.reset(); form.hidden = false; $('osDestino').hidden = true; $('osDestino').replaceChildren();
    $('osData').value = hoje(); $('osData').max = hoje(); $('osPlanejar').min = hoje();
    prioridade(); desenharEdificacoes();
  }

  bt.addEventListener('click', () => {
    const s = getSessao();
    if (!s) return;
    grupos = edificacoesPorLocal(s.territorio);
    limpar(); marcar('');
    dlg.showModal();
    $('osBusca').focus();
    void ultimas();
    // V55.40: acrescenta os prédios novos cadastrados em Áreas de manutenção.
    listarEdificacoesNovas(getClient()).then(novos => {
      if (getSessao() !== s || !novos.length) return;
      grupos = edificacoesPorLocal(s.territorio, novos);
      desenharEdificacoes();
    }).catch(() => {});
  });
  $('fecharNovaOS').addEventListener('click', () => dlg.close());
  $('cancelarNovaOS').addEventListener('click', () => dlg.close());
  $('osBusca').addEventListener('input', desenharEdificacoes);
  form.addEventListener('input', () => { if (msg.dataset.erro === 'true') marcar(''); });
  form.addEventListener('change', () => { if (msg.dataset.erro === 'true') marcar(''); });
  for (const r of form.querySelectorAll('input[name="osPrioridade"]')) r.addEventListener('change', prioridade);

  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (ocupado) return;
    const s = getSessao();
    if (!s) return;
    const emergencial = form.querySelector('input[name="osPrioridade"]:checked')?.value === 'emergencial';
    const os = montarPayload({
      building_id: $('osEdificio').value, office: $('osOficina').value, requester: $('osSolicitante').value,
      local: $('osLocal').value, description: $('osDescricao').value, opened_on: $('osData').value,
      emergencial, emergency: $('osMotivo').value,
    });
    const pendencia = validarOS(os, hoje());
    if (pendencia) { marcar(pendencia, true); return; }
    ocupado = true; $('salvarNovaOS').disabled = true;
    marcar('Gravando a OS no banco…');
    const planejar = $('osPlanejar').value || '';
    if (planejar && planejar < hoje()) { marcar('O dia a planejar não pode ser no passado.', true); ocupado = false; $('salvarNovaOS').disabled = false; return; }
    try {
      const r = await cadastrarOS(getClient(), s.campaignId, os);
      const texto = `OS ${r.os_id} cadastrada · ${r.building} · ${r.team} · ${r.office}${r.hierarchy === 'H2' ? ' · emergência' : ''}.`;
      // V55.104: há OT aberta no mesmo prédio e oficina? Pergunta o destino; se não houver, vai ao Banco de OS.
      let ots = [];
      try { ots = await listarOtsParaOSNova(getClient(), s.campaignId, r.os_id); } catch { ots = []; }
      if (!ots.length) {
        try { await destinoOSNova(getClient(), s.campaignId, r.os_id, null, planejar); } catch { /* a OS já está no Banco de OS */ }
        marcar(`${texto} Atualizando a programação…`);
        avisar(`${texto} Foi para o Banco de OS como OS nova${planejar ? ` · planejar para ${br(planejar)}` : ''}.`);
        await aoCadastrar(r);
        dlg.close();
        return;
      }
      escolherDestino(s, r, texto, ots, planejar);
    } catch (e) {
      marcar(e.message, true);
    } finally {
      ocupado = false; $('salvarNovaOS').disabled = false;
    }
  });

  function escolherDestino(s, r, texto, ots, planejar) {
    const caixa = $('osDestino');
    form.hidden = true; caixa.hidden = false;
    const msgD = el('p', { role: 'status', class: 'dica' });
    const ir = async (workOrderId, rotulo) => {
      for (const b of caixa.querySelectorAll('button')) b.disabled = true;
      msgD.textContent = 'Gravando no banco…';
      try {
        await destinoOSNova(getClient(), s.campaignId, r.os_id, workOrderId, planejar);
        avisar(`${texto} ${rotulo}`);
        await aoCadastrar(r);
        dlg.close();
      } catch (e) {
        msgD.textContent = e.message;
        for (const b of caixa.querySelectorAll('button')) b.disabled = false;
      }
    };
    const lista = el('div', { class: 'os-dest-lista' },
      ...ots.map(o => {
        const b = el('button', { type: 'button', class: 'os-dest' },
          el('b', { text: `Incluir na OT ${String(o.work_order_id).slice(0, 8).toUpperCase()}` }),
          el('span', { text: `${o.title || o.location} · ${o.planned_for ? 'dia ' + br(o.planned_for) : 'sem dia'} · ${o.os_count} OS` }));
        b.addEventListener('click', () => void ir(o.work_order_id, `Incluída na OT ${String(o.work_order_id).slice(0, 8).toUpperCase()}.`));
        return b;
      }),
      (() => {
        const b = el('button', { type: 'button', class: 'os-dest banco' },
          el('b', { text: 'Mandar para o Banco de OS' }),
          el('span', { text: `Fica com a observação "OS nova"${planejar ? ` · planejar para ${br(planejar)}` : ''}` }));
        b.addEventListener('click', () => void ir(null, `Foi para o Banco de OS como OS nova${planejar ? ` · planejar para ${br(planejar)}` : ''}.`));
        return b;
      })());
    caixa.replaceChildren(
      el('h3', { text: `OS ${r.os_id} cadastrada` }),
      el('p', { class: 'dica', text: `Já existe OT aberta para ${r.building} · ${r.office}. Incluir a OS numa delas ou mandar para o Banco de OS?` }),
      lista, msgD);
    lista.querySelector('button')?.focus();
  }

  return {
    atualizar: () => { const s = getSessao(); bt.hidden = !s || !PERFIS_CADASTRO_OS.includes(s.role); },
    fechar: () => { if (dlg.open) dlg.close(); },
  };
}
