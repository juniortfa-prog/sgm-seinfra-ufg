// SGM V55.19 — Telas de solicitação de acesso (login) e painel "Acessos" do gestor.
// Todo texto vindo do banco entra por textContent (nome e observação são digitados por terceiros).
import { OFICINAS, EQUIPES, PERFIS_FINAIS, PERFIS_EMAIL_LIVRE, emailUfg, regrasSenha, redefinirSenha, solicitarAcesso, listarAcessos, decidirAcesso, alterarUsuarioAtivo } from './sgm_acesso.mjs';

const $ = id => document.getElementById(id);
function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  e.append(...filhos.filter(f => f != null));
  return e;
}
const marcar = (alvo, msg, erro = false) => { alvo.textContent = msg; alvo.dataset.erro = String(erro); };
const dataBr = iso => iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';

// ---------- Tela de login: formulário "Solicitar acesso" ----------
export function montarSolicitacao(getClient, formEntrar) {
  const form = $('solicitar'), msg = $('msgSolicitar'), caixa = $('sOficinas');
  for (const o of OFICINAS) caixa.append(el('label', {}, el('input', { type: 'checkbox', value: o }), o));
  const mostrar = sim => { form.hidden = !sim; formEntrar.hidden = sim; $('abrirSolicitar').hidden = sim; if (sim) $('sNome').focus(); };
  // V55.47: Técnico de manutenção não informa oficina; o quadro some para ele.
  const ajustarPerfil = () => {
    const tec = ['tecnico', 'acompanhamento'].includes($('sPerfil').value);   // V55.89: Acompanhamento também não informa equipe/oficina
    caixa.closest('fieldset').hidden = tec;
    // Técnico de manutenção faz serviços gerais: sem oficina e sem equipe (a área é definida pelo gestor).
    $('sEquipe').hidden = tec; form.querySelector('label[for="sEquipe"]').hidden = tec;
    if (tec) $('sEquipe').value = '';
  };
  $('sPerfil').addEventListener('change', ajustarPerfil);
  // V55.90: o perfil Acompanhamento só é pedido pelo link do Painel de Resultados
  // (#solicitar-acompanhamento): ali o perfil fica fixo e os textos falam só do painel.
  const opAcomp = $('sPerfil').querySelector('option[value="acompanhamento"]');
  if (opAcomp) opAcomp.hidden = true;
  const fixarAcompanhamento = () => {
    for (const o of $('sPerfil').options) o.hidden = o.value !== 'acompanhamento';
    $('sPerfil').value = 'acompanhamento'; $('sPerfil').disabled = true;
    form.querySelector('h2').textContent = 'Solicitar acesso ao Painel de Resultados';
    form.querySelector('p.dica').textContent = 'Use o seu e-mail institucional @ufg.br. O acesso é só para consultar os resultados da manutenção. Depois de enviar, aguarde a aprovação da gestão da SEINFRA; você entrará no painel com este e-mail e esta senha.';
    form.querySelector('label[for="sEmail"]').textContent = 'E-mail institucional (@ufg.br)';
    form.querySelector('label[for="sPerfil"]').textContent = 'Perfil';
  };
  const abrirCom = perfil => {
    if (perfil === 'acompanhamento') fixarAcompanhamento();
    else if (perfil && [...$('sPerfil').options].some(o => o.value === perfil && !o.hidden)) $('sPerfil').value = perfil;
    ajustarPerfil(); mostrar(true);
  };
  $('btSolicitar').addEventListener('click', () => { marcar(msg, ''); mostrar(true); });
  // Ajuda e critérios da senha, atualizados enquanto a pessoa digita.
  $('sAjuda').addEventListener('click', () => {
    const abrir = $('sAjudaTexto').hidden;
    $('sAjudaTexto').hidden = !abrir; $('sAjuda').setAttribute('aria-expanded', String(abrir));
  });
  const conferirRegras = () => {
    const r = regrasSenha($('sSenha').value, $('sSenha2').value);
    for (const li of form.querySelectorAll('.regras li')) li.classList.toggle('ok', !!r[li.dataset.regra]);
  };
  $('sSenha').addEventListener('input', conferirRegras);
  $('sSenha2').addEventListener('input', conferirRegras);
  form.addEventListener('reset', () => setTimeout(() => { conferirRegras(); ajustarPerfil(); }));

  $('sVoltar').addEventListener('click', () => mostrar(false));
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const dados = {
      nome: $('sNome').value, email: $('sEmail').value, senha: $('sSenha').value, senha2: $('sSenha2').value,
      perfil: $('sPerfil').value, equipe: $('sEquipe').value, obs: $('sObs').value,
      oficinas: [...caixa.querySelectorAll('input:checked')].map(i => i.value),
    };
    const campos = form.querySelectorAll('input,select,button');
    campos.forEach(c => { c.disabled = true; });
    marcar(msg, 'Enviando a solicitação…');
    try {
      await solicitarAcesso(getClient(), dados);
      $('sSenha').value = $('sSenha2').value = '';
      form.reset();
      if ($('sPerfil').disabled) $('sPerfil').value = 'acompanhamento';   // V55.90: perfil fixo continua fixo
      mostrar(false);
      $('email').value = dados.email.trim().toLowerCase();
      marcar($('status'), dados.perfil === 'acompanhamento'
        ? 'Solicitação enviada. Depois da aprovação da gestão, entre no Painel de Resultados (/painel/) com o seu e-mail e senha.'
        : ['colaborador', 'tecnico'].includes(dados.perfil)
        ? 'Solicitação enviada. Depois da aprovação da gestão, entre na tela de campo (/campo/) com o seu e-mail e senha.'
        : 'Solicitação enviada. Aguarde a aprovação da gestão; depois entre aqui com o seu e-mail e senha.');
    } catch (error) {
      marcar(msg, error.message, true);
    } finally {
      campos.forEach(c => { c.disabled = false; });
    }
  });
  return { mostrarLink: sim => { $('abrirSolicitar').hidden = !sim || !form.hidden; }, abrir: abrirCom };
}

// ---------- Painel do gestor ----------
export function montarPainelAcessos({ getClient, getSessao, avisar, aoAbrir }) {
  const dlg = $('painelAcessos'), bt = $('acessos'), msg = $('msgPainel');
  let ocupado = false;

  // V55.41 — Acessos fica em Administração; na barra de cima o botão só aparece quando há
  // pedido pendente, como aviso para o gestor.
  async function contar() {
    const s = getSessao();
    if (!s || s.role !== 'gestor') { bt.hidden = true; return; }
    try {
      const { pendentes } = await listarAcessos(getClient(), s.campaignId);
      bt.dataset.n = pendentes.length ? String(pendentes.length) : '';
      bt.hidden = !pendentes.length;
      bt.setAttribute('aria-label', pendentes.length ? `Acessos: ${pendentes.length} pendente${pendentes.length > 1 ? 's' : ''}` : 'Acessos');
    } catch { bt.dataset.n = ''; bt.hidden = true; }
  }

  function grade(marcados) {
    const t = el('table', { class: 'grade' });
    t.append(el('tr', {}, el('th', { text: 'Oficina' }), ...EQUIPES.map(e => el('th', { text: e }))));
    for (const o of OFICINAS) {
      t.append(el('tr', {}, el('th', { text: o }), ...EQUIPES.map(e => {
        const cb = el('input', { type: 'checkbox', 'data-team': e, 'data-office': o, 'aria-label': `${e} · ${o}` });
        cb.checked = marcados.has(e + '|' + o);
        return el('td', {}, cb);
      })));
    }
    return t;
  }

  async function agir(rotulo, fn) {
    if (ocupado) return;
    ocupado = true;
    dlg.querySelectorAll('button,input,select,textarea').forEach(b => { b.disabled = true; });
    marcar(msg, rotulo);
    try {
      const texto = await fn();
      await carregar();
      marcar(msg, texto);
      avisar(texto);
    } catch (error) {
      marcar(msg, error.message, true);
      dlg.querySelectorAll('button,input,select,textarea').forEach(b => { b.disabled = false; });
    } finally { ocupado = false; void contar(); }
  }

  function cartaoPendente(p) {
    const s = getSessao();
    const pedido = new Set((p.requested_offices ?? []).flatMap(o => (p.requested_team ? [p.requested_team] : EQUIPES).map(e => e + '|' + o)));
    // E-mail fora da UFG só pode ser Colaborador (o banco também confere).
    const opcoes = Object.entries(PERFIS_FINAIS).filter(([v]) => emailUfg(p.email) || PERFIS_EMAIL_LIVRE.includes(v));
    const perfil = el('select', { 'aria-label': 'Perfil a conceder' }, ...opcoes.map(([v, t]) => el('option', { value: v, text: t })));
    perfil.value = opcoes.some(([v]) => v === p.requested_role) ? p.requested_role : 'colaborador';
    const tabela = grade(pedido);
    const obs = el('input', { type: 'text', maxlength: '500', placeholder: 'Observação (obrigatória para recusar)' });
    const escopos = () => [...tabela.querySelectorAll('input:checked')].map(c => ({ team: c.dataset.team, office: c.dataset.office }));
    return el('div', { class: 'cartao' },
      el('div', { class: 'linha' }, el('strong', { text: p.full_name }), el('span', { text: p.email }), el('span', { class: 'dica', text: `pedido em ${dataBr(p.created_at)}` })),
      el('p', { class: 'dica', text: `Pediu: ${PERFIS_FINAIS[p.requested_role] ?? p.requested_role} · ${p.requested_team ?? 'equipe não informada'} · ${(p.requested_offices ?? []).join(', ') || 'sem oficina'}${p.note ? ` · “${p.note}”` : ''}` }),
      el('div', { class: 'linha' }, el('label', { text: 'Perfil a conceder:' }), perfil),
      el('p', { class: 'dica', text: 'Marque as equipes e oficinas que esta pessoa poderá ver e operar (o gestor vê tudo):' }),
      tabela, obs,
      el('div', { class: 'linha', style: 'margin-top:.5rem' },
        el('button', { type: 'button', text: 'Aprovar', onclick: () => agir('Gravando a aprovação…', async () => {
          await decidirAcesso(getClient(), s.campaignId, p.request_id, { decisao: 'aprovar', perfil: perfil.value, escopos: escopos(), obs: obs.value });
          return `${p.full_name} aprovado(a) como ${PERFIS_FINAIS[perfil.value]}. Já pode entrar no SGM.`;
        }) }),
        el('button', { type: 'button', class: 'recusar', text: 'Recusar', onclick: () => agir('Gravando a recusa…', async () => {
          await decidirAcesso(getClient(), s.campaignId, p.request_id, { decisao: 'recusar', obs: obs.value });
          return `Solicitação de ${p.full_name} recusada.`;
        }) })));
  }

  function cartaoUsuario(u) {
    const escopos = (u.scopes ?? []).filter(x => x.active).map(x => `${x.team} · ${x.office}`);
    const acao = u.active ? 'Desativar' : 'Reativar';
    // Sem motivo obrigatório (V55.23); o 1º clique pede confirmação para evitar engano.
    let armado = null;
    const botao = el('button', { type: 'button', class: u.active ? 'recusar' : '', text: acao });
    botao.addEventListener('click', () => {
      if (!armado) {
        botao.textContent = `Confirmar: ${acao.toLowerCase()} ${u.full_name}`;
        armado = setTimeout(() => { armado = null; botao.textContent = acao; }, 5000);
        return;
      }
      clearTimeout(armado); armado = null;
      void agir(`${acao} usuário…`, async () => {
        await alterarUsuarioAtivo(getClient(), u.user_id, !u.active, '');
        return `${u.full_name} ${u.active ? 'desativado(a)' : 'reativado(a)'}.`;
      });
    });
    return el('div', { class: 'cartao' + (u.active ? '' : ' inativo') },
      el('div', { class: 'linha' }, el('strong', { text: u.full_name }), el('span', { text: u.email }),
        el('span', { text: `${PERFIS_FINAIS[u.role] ?? u.role} · ${u.active ? 'ativo' : 'DESATIVADO'}` })),
      el('p', { class: 'dica', text: u.role === 'gestor' ? 'Gestor: vê todas as equipes e oficinas.' : (escopos.length ? escopos.join(' | ') : 'Sem equipe/oficina nesta campanha.') }),
      u.is_self ? el('p', { class: 'dica', text: 'Esta é a sua conta.' }) : el('div', { class: 'linha' }, botao, botaoSenha(u)),
      el('div', { class: 'resultado-senha' }));
  }

  // V55.28 — senha provisória: 2 cliques; mostrada só aqui, uma vez, para o gestor repassar.
  function botaoSenha(u) {
    let armado = null;
    const bt = el('button', { type: 'button', class: 'recusar', text: 'Redefinir senha' });
    bt.addEventListener('click', async () => {
      if (!armado) {
        bt.textContent = `Confirmar: nova senha para ${u.full_name}`;
        armado = setTimeout(() => { armado = null; bt.textContent = 'Redefinir senha'; }, 5000);
        return;
      }
      clearTimeout(armado); armado = null;
      const caixa = bt.closest('.cartao').querySelector('.resultado-senha');
      bt.disabled = true; bt.textContent = 'Gerando…'; marcar(msg, 'Redefinindo a senha…');
      try {
        const r = await redefinirSenha(getClient(), u.user_id);
        const copiar = el('button', { type: 'button', text: 'Copiar' });
        copiar.addEventListener('click', async () => { try { await navigator.clipboard.writeText(r.senha); copiar.textContent = 'Copiada'; } catch { copiar.textContent = 'Copie à mão'; } });
        caixa.replaceChildren(el('div', { class: 'senha-prov' },
          el('span', { text: 'Senha provisória:' }), el('code', { text: r.senha }), copiar,
          el('span', { class: 'dica', text: `Passe para ${u.full_name} (${u.email}). No primeiro acesso o SGM pede uma senha nova. Ela não aparece de novo depois que você fechar.` })));
        marcar(msg, `Senha de ${u.full_name} redefinida.`); avisar(`Senha de ${u.full_name} redefinida.`);
      } catch (e) { marcar(msg, e.message, true); }
      finally { bt.disabled = false; bt.textContent = 'Redefinir senha'; }
    });
    return bt;
  }

  async function carregar() {
    const s = getSessao();
    const { pendentes, usuarios } = await listarAcessos(getClient(), s.campaignId);
    $('listaPendentes').replaceChildren(...(pendentes.length ? pendentes.map(cartaoPendente) : [el('p', { class: 'dica', text: 'Nenhuma solicitação pendente.' })]));
    $('listaUsuarios').replaceChildren(...usuarios.map(cartaoUsuario));
  }

  async function abrir() {
    if (getSessao()?.role !== 'gestor' || dlg.open) return;
    marcar(msg, 'Carregando…');
    dlg.showModal();
    try { await carregar(); marcar(msg, ''); } catch (error) { marcar(msg, error.message, true); }
  }
  // V55.44: com aoAbrir, o botão leva à aba Administração → Acessos (página, não janela).
  bt.addEventListener('click', () => (aoAbrir ? aoAbrir() : abrir()));
  $('fecharAcessos').addEventListener('click', () => { dlg.close(); void contar(); });
  return { contar, abrir, fechar: () => { if (dlg.open) dlg.close(); bt.hidden = true; } };
}
