// SGM V55.15 — Página OPERACIONAL na nuvem (login real, base real, gravação no banco).
// A interface V55.14 roda num iframe isolado e só PEDE operações; esta página grava
// por RPC com a sessão do usuário. O PostgreSQL confere perfil, escopo e revisão.
import { createClient } from '@supabase/supabase-js';
import { abrirConsulta, configurarSupabase } from './sgm_auth.mjs';
import { documentoV55, rolesV55 } from './sgm_v55_boot.mjs';
import { estiloInterfaceV55 } from './sgm_estilo_v55.mjs';
import { consultarParametros, definirInicioServico } from './sgm_parametros.mjs';
import { injetarPonteOperacao } from './sgm_operacao_ponte.mjs';
import { carregarOperacao, salvarCapacidade, vincularOsOtExistente, concluirOts, concluirOsDaOt, dividirOt, encerrarOsFicha, reabrirOsFicha, reabrirFinalizada, gerarOtsLote, moverOtParaDia, reabrirRoteiro, desfazerOts, periodoOperacao, registrarLoteOS, transicionarOT } from './sgm_operacao_ot.mjs';
import { conectarBotaoLoteOriginalV557 } from './sgm_estados_operacionais_v557.mjs';
import { aprovarRoteiroLocal } from './sgm_aprovacao_roteiro_local.mjs';
import { situacaoAcesso, precisaTrocarSenha } from './sgm_acesso.mjs';
import { pedirNovaSenha } from './sgm_trocar_senha_ui.mjs';
import { montarSolicitacao, montarPainelAcessos } from './sgm_acesso_ui.mjs';
import { montarRelatorioSemana } from './sgm_relatorio_ui.mjs';
import { montarConferenciaCampo } from './sgm_conferencia_ui.mjs';
import { montarCadastroOS } from './sgm_os_nova_ui.mjs';
import { executarAdmin } from './sgm_admin_nuvem.mjs';
import { executarRonda, PERFIS_RONDA_GESTAO } from './sgm_ronda_gestao.mjs';
import { carregarBaseSgm } from './sgm_data_adapter.mjs';
import { corrigirLocalOS, aceitarLocaisSugeridos, PERFIS_CORRIGIR_LOCAL } from './sgm_local_os.mjs';
import { instalarOlhoSenha } from './sgm_olho_senha.mjs';
import { montarEscolhaVerComo, registrarVerComo, MSG_SO_LEITURA, PERFIS_TELA_CAMPO, rotuloPerfil, escopoTexto } from './sgm_ver_como.mjs';

instalarOlhoSenha();

const $ = id => document.getElementById(id);
const form = $('entrar');
const status = $('status');
let client = null;
let sessao = null;          // { geracao, campaignId, role, frame, canal, periodo, pacote, inicio }
let geracao = 0;
let ocupado = false;
let temporizador = null;
let consultaAutomaticaEmAndamento = false;
let ultimaSincronizacao = null;
let sincronizacaoComErro = false;
let solicitacao = null;
let souGestor = false;      // V55.48: quem entrou é gestor (o "Ver como" troca só a tela, nunca a sessão)
const relatorio = montarRelatorioSemana({ getSessao: () => sessao, hoje: () => hojeISO() });
const campo = montarConferenciaCampo({ getClient: () => client, getSessao: () => sessao, avisar: t => avisar(t),
  aoMudar: () => recarregar() });
const cadastro = montarCadastroOS({ getClient: () => client, getSessao: () => sessao, hoje: () => hojeISO(),
  avisar: t => avisar(t), aoCadastrar: () => recarregarBase() });
// V55.44 — o botão Acessos (só aparece com pedido pendente) leva à aba Administração → Acessos.
// V55.48 — "Ver como" (só o gestor, só leitura).
const verComo = montarEscolhaVerComo({ getClient: () => client, getSessao: () => sessao, avisar: (t, e) => avisar(t, e),
  aoEscolher: pessoa => void escolherVerComo(pessoa), aoEscolherPerfil: (role, rotulo) => void escolherPerfil(role, rotulo) });
const painel = montarPainelAcessos({ getClient: () => client, getSessao: () => sessao, avisar: t => avisar(t),
  aoAbrir: () => postar({ type: 'SGM_OP_IR_ADMIN', secao: 'acessos' }) });

const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const br = iso => iso ? iso.split('-').reverse().join('/') : '';
// Mensagens herdadas da homologação citam o banco "local"; aqui é a nuvem.
const limpar = msg => String(msg ?? '').replace(/PostgreSQL local/gi, 'banco').replace(/PostgreSQL LOCAL/g, 'banco').replace(/fict[ií]cio/gi, '');

function avisar(texto, erro = false) {
  const e = $('estado');
  e.textContent = limpar(texto);
  e.title = e.textContent;
  e.dataset.erro = String(erro);
}

function postar(msg) {
  if (!sessao?.frame?.contentWindow) return;
  // V55.32: avisa a interface quando a campanha não tem etapa de aprovação de roteiro.
  const pacote = msg.pacote ? { ...msg.pacote, semAprovacao: sessao.inicio?.aprovacaoObrigatoria === false } : undefined;
  sessao.frame.contentWindow.postMessage({ ...msg, ...(pacote ? { pacote } : {}), canal: sessao.canal }, '*');
}

function atualizarAprovacao() {
  const sel = $('roteiroAprovar'), bt = $('aprovar');
  const pode = sessao && ['gestor', 'supervisor'].includes(sessao.role) && sessao.inicio?.aprovacaoObrigatoria !== false;
  sel.hidden = bt.hidden = !pode;
  if (!pode) return;
  const pend = (sessao.pacote?.programacao.kanban ?? []).filter(r => r.ot.length && ['rascunho', 'revisar'].includes(r.revisao));
  const anterior = sel.value;
  sel.replaceChildren();
  for (const r of pend) {
    const o = document.createElement('option'); o.value = r.id;
    o.textContent = `${br(r.dia)} · ${r.equipe} · ${r.oficina} · ${r.ot.length} OT`;
    sel.append(o);
  }
  if (!pend.length) { const o = document.createElement('option'); o.value = ''; o.textContent = 'Nenhum roteiro pendente'; sel.append(o); }
  if (pend.some(r => r.id === anterior)) sel.value = anterior;
  sel.disabled = bt.disabled = ocupado || !pend.length;
}

async function recarregar(tipo = 'SGM_OP_PROGRAMACAO_ATUALIZADA') {
  const s = sessao;
  if (!s) return;
  const pacote = await carregarOperacao(client, s.campaignId, s.periodo.from, s.periodo.to, hojeISO(), s.verComo?.scopes);
  if (sessao !== s) return;
  s.pacote = pacote;
  ultimaSincronizacao = new Date();
  sincronizacaoComErro = false;
  postar({ type: tipo, pacote });
  atualizarAprovacao();
}

// V55.85 — Barra de cima: saudação para quem está usando, no lugar dos números da programação.
let nomeUsuario = '';
async function carregarNomeUsuario() {
  try {
    const { data } = await client.auth.getUser();
    const u = data?.user;
    const bruto = String(u?.user_metadata?.full_name || u?.email?.split('@')[0] || '').replace(/[._\-0-9]+/g, ' ').trim();
    const primeiro = bruto.split(/\s+/)[0] || '';
    nomeUsuario = primeiro ? primeiro.charAt(0).toLocaleUpperCase('pt-BR') + primeiro.slice(1).toLocaleLowerCase('pt-BR') : '';
  } catch { nomeUsuario = ''; }
}
function saudacao() {
  const h = new Date().getHours();
  const periodo = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  return `${periodo}${nomeUsuario ? ', ' + nomeUsuario : ''}! Bom trabalho.`;
}
function saudar() {
  avisar(saudacao());
  const e = $('estado'); if (e && resumo()) e.title = resumo();   // os números continuam no balão ao passar o mouse
}

function resumo() {
  const p = sessao?.pacote;
  if (!p) return '';
  const g=p.resultadosGlobais;
  const ot=Number.isInteger(g?.ot_total)?g.ot_total:p.programacao.otTotal;
  const rotas=Number.isInteger(g?.route_total)?g.route_total:p.programacao.rotaTotal;
  const semRoteiro=Number.isInteger(g?.sem_roteiro_total)?g.sem_roteiro_total:p.semRoteiro.length;
  return `${ot} OT em ${rotas} roteiros · ${semRoteiro} OT a programar`;
}

async function executar(rotulo, acao, alvo = 'kanban') {
  if (ocupado || !sessao) { postar({ type: 'SGM_OP_RESULTADO', alvo, ok: false, mensagem: 'Aguarde a operação anterior.' }); return; }
  ocupado = true; atualizarAprovacao();
  avisar(rotulo);
  try {
    const mensagem = await acao();
    try { await recarregar(); } catch { avisar(`${mensagem} Recarregue a página para conferir.`); postar({ type: 'SGM_OP_RESULTADO', alvo, ok: true, mensagem }); return; }
    avisar(mensagem);
    postar({ type: 'SGM_OP_RESULTADO', alvo, ok: true, mensagem });
  } catch (error) {
    const mensagem = limpar(error.message);
    if (alvo === 'programacao-semana' || alvo === 'aprovacao-semana' || error.code === 'SGM_CONFLITO_REVISAO' || error.code === '40001') { try { await recarregar(); } catch { /* mantém o aviso */ } }
    avisar(mensagem, true);
    postar({ type: 'SGM_OP_RESULTADO', alvo, ok: false, mensagem, conflito: error.code === 'SGM_CONFLITO_REVISAO' || error.code === '40001' });
  } finally {
    ocupado = false; atualizarAprovacao();
  }
}

async function receberInicio(dados) {
  const s = sessao;
  const responder = (type, extra) => { if (sessao === s) postar({ type, ...extra }); };
  if (s.role !== 'gestor') { responder('SGM_INICIO_ERRO_V5514', { mensagem: 'Somente o gestor pode alterar a data de início.' }); return; }
  try {
    const inicio = await definirInicioServico(client, s.campaignId, { data: dados.data, confirmado: dados.confirmado, revisao: dados.revisao });
    s.inicio = inicio;
    responder('SGM_INICIO_ATUALIZADO_V5514', { inicio });
    avisar(`Data de início gravada no banco: ${br(inicio.serviceStart)} (${inicio.startConfirmed ? 'confirmada' : 'prevista'}).`);
  } catch (error) {
    let inicio;
    if (error.code === 'SGM_CONFLITO_REVISAO') { try { inicio = await consultarParametros(client, s.campaignId); } catch { /* aviso */ } }
    responder('SGM_INICIO_ERRO_V5514', {
      mensagem: error.code === 'SGM_CONFLITO_REVISAO' ? 'Outra pessoa alterou a data. A data atual foi recarregada; confira e tente de novo.' : error.message,
      ...(inicio ? { inicio } : {}),
    });
  }
}

// V55.36 — abre o WhatsApp numa aba normal (fora do iframe isolado), só com a mensagem pronta.
function linkWhatsApp(texto) {
  // Código interno do roteiro (UUID) no formato curto das telas: ROT-9A8188D3.
  const t = String(texto ?? '').slice(0, 4000)
    .replace(/\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, (_, p) => `ROT-${p.toUpperCase()}`);
  return 'https://wa.me/?text=' + encodeURIComponent(t);
}
// V55.37 — só WhatsApp (mensagem pronta) e Gmail (escrever e-mail); qualquer outro endereço é ignorado.
function destinoExterno(url) {
  let u;
  try { u = new URL(String(url ?? '')); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  if (u.hostname === 'wa.me' || u.hostname === 'api.whatsapp.com') return { nome: 'WhatsApp', url: linkWhatsApp(u.searchParams.get('text')) };
  if (u.hostname === 'mail.google.com' && u.pathname.startsWith('/mail/')) return { nome: 'Gmail', url: u.href };
  return null;
}
function abrirLinkExterno(url) {
  const d = destinoExterno(url);
  if (!d) return;
  const janela = window.open(d.url, '_blank');
  if (janela) { try { janela.opener = null; } catch {} return; }
  avisar(`O navegador bloqueou a aba do ${d.nome}. Permita pop-ups para este site e clique de novo.`, true);
}

const GRAVACOES = { SGM_OP_GERAR_SEMANA: 'programacao-semana', SGM_OP_APROVAR_SEMANA: 'aprovacao-semana', SGM_OP_MOVER_DIA: 'kanban', SGM_OP_REABRIR: 'kanban', SGM_OP_DESFAZER: 'kanban', SGM_OP_GERAR_OT: 'kanban', SGM_OP_CAPACIDADE: 'kanban', SGM_OP_DIVIDIR_OT: 'kanban', SGM_OP_VINCULAR_OT: 'kanban',
  SGM_OP_LOTE_OS: 'lote', SGM_OP_TRANSICAO: 'transicao', SGM_OP_CONCLUIR_OTS: 'concluir', SGM_OP_CONCLUIR_OS_OT: 'concluir',
  SGM_OP_ENCERRAR_OS: 'encerrar', SGM_OP_REABRIR_OS: 'encerrar', SGM_OP_REABRIR_FINALIZADA: 'reabrir-finalizada' };
// V55.62 — o iframe isolado não consegue sobrepor o cabeçalho do host.
// O host ativa o modo imersivo somente após receber mensagem autenticada
// da sessão/iframe/canal já verificados na rotina abaixo.
function alternarApresentacaoHost(ativo) {
  let css = document.getElementById('sgm-apresentacao-host-css');
  if (!css) {
    css = document.createElement('style');
    css.id = 'sgm-apresentacao-host-css';
    css.textContent = `
      body.sgm-apresentacao-host #area {
        position:fixed!important;inset:0!important;z-index:2147483500!important;
        width:100vw!important;height:100dvh!important;max-width:none!important;
        margin:0!important;padding:0!important;background:#eff5f9!important
      }
      body.sgm-apresentacao-host #area iframe{width:100%!important;height:100%!important}
      body.sgm-apresentacao-host{overflow:hidden!important}
    `;
    document.head.appendChild(css);
  }
  document.body.classList.toggle('sgm-apresentacao-host', Boolean(ativo));
}
window.addEventListener('message', ev => {
  const s = sessao;
  if (!s || ev.source !== s.frame.contentWindow || ev.origin !== 'null') return;
  const m = ev.data ?? {};
  if (m.type === 'SGM_INICIO_SOLICITAR_V5514') {
    if (s.verComo) { postar({ type: 'SGM_INICIO_ERRO_V5514', mensagem: MSG_SO_LEITURA }); return; }
    void receberInicio(m); return;
  }
  if (m.canal !== s.canal) return;
  if (m.type === 'SGM_OP_APRESENTACAO') {
    if (typeof m.ativo !== 'boolean') return;
    alternarApresentacaoHost(m.ativo);
    return;
  }
  // V55.48 — no "Ver como" nada é gravado: a página recusa antes de chamar o banco.
  if (s.verComo && GRAVACOES[m.type]) { void executar('', async () => { throw Error(MSG_SO_LEITURA); }, GRAVACOES[m.type]); return; }
  if (s.verComo && m.type === 'SGM_OP_RONDA' && m.acao !== 'carregar') { postar({ type: 'SGM_OP_RONDA_DADOS', erro: MSG_SO_LEITURA }); return; }
  if (m.type === 'SGM_OP_RELATORIO_SEMANAL') {
    const segunda = typeof m.segunda === 'string' ? m.segunda : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(segunda) ||
        !['', 'Equipe 1', 'Equipe 2'].includes(m.equipe) ||
        typeof m.oficina !== 'string' || m.oficina.length > 100 ||
        (m.localidade != null && (typeof m.localidade !== 'string' || m.localidade.length > 160))) return;
    relatorio.abrirSelecionado({ segunda, equipe: m.equipe, oficina: m.oficina,
      localidade: m.localidade || '' });
    return;
  }
  if (m.type === 'SGM_OP_APROVAR_SEMANA') {
    const segunda = String(m.segunda || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(segunda) ||
        !['gestor','supervisor'].includes(s.role) || s.inicio?.aprovacaoObrigatoria === false ||
        s.verComo) { avisar('Aprovação não autorizada para esta sessão.', true); return; }
    const dia = new Date(segunda + 'T12:00:00Z');
    if (!Number.isFinite(dia.getTime()) || dia.toISOString().slice(0,10) !== segunda ||
        dia.getUTCDay() !== 1) return;
    const fim = new Date(dia); fim.setUTCDate(dia.getUTCDate() + 4);
    const sexta = fim.toISOString().slice(0, 10);
    const rotas = (s.pacote.programacao.kanban || [])
      .filter(x => x.dia >= segunda && x.dia <= sexta && x.ot?.length);
    const pendentes = rotas.filter(x => ['rascunho','revisar'].includes(x.revisao));
    if (!pendentes.length) { avisar('Não há roteiros pendentes de aprovação nessa semana.'); return; }
    if (rotas.some(x => x.revisao !== 'aprovado' && !['rascunho','revisar'].includes(x.revisao))) {
      avisar('Existe roteiro com situação incompatível. Atualize a programação antes de aprovar.', true); return;
    }
    // Os roteiros existentes são aprovados individualmente pela RPC auditada.
    // Em caso de falha, não afirmar atomicidade: registrar quantos foram aprovados.
    void executar('Aprovando os roteiros da semana no PostgreSQL…', async () => {
      let aprovados = 0;
      for (const rota of pendentes) {
        try {
          await aprovarRoteiroLocal(client, s.campaignId, s.pacote.programacao, rota.id,
            { from: s.periodo.from, to: s.periodo.to });
          aprovados++;
        } catch (erro) {
          throw Error('Aprovação parcial: ' + aprovados + '/' + pendentes.length +
            ' roteiros aprovados. Os demais não foram aprovados. Detalhe: ' + erro.message);
        }
      }
      return 'Semana de ' + segunda.split('-').reverse().join('/') + ' aprovada: ' +
        aprovados + ' roteiro(s), com auditoria individual.';
    }, 'aprovacao-semana');
    return;
  }
  if (m.type === 'SGM_OP_FRAME_PRONTO') postar({ type: 'SGM_OP_PROGRAMACAO', pacote: s.pacote });
  else if (m.type === 'SGM_OP_PRONTO') saudar();
  else if (m.type === 'SGM_OP_ERRO') avisar(`A interface não conseguiu montar a programação: ${m.mensagem}`, true);
  else if (m.type === 'SGM_OP_ABRIR_LINK') abrirLinkExterno(m.url);
  // V55.44 — aba Administração da interface (Acessos e Áreas): só o gestor; o banco confere de novo.
  else if (m.type === 'SGM_OP_ADMIN' && s.role === 'gestor') {
    void executarAdmin(client, s.campaignId, m).then(r => {
      if (sessao !== s) return;
      postar({ type: 'SGM_OP_ADMIN_DADOS', ...r });
      if (r.secao === 'acessos' && m.acao !== 'carregar') void painel.contar();
      if (r.mensagem && m.acao !== 'carregar') avisar(r.mensagem);
    });
  }
  // V55.46 — Execução → Rondas (gestor e supervisor): solicitações da ronda e situação das áreas.
  else if (m.type === 'SGM_OP_RONDA' && PERFIS_RONDA_GESTAO.includes(s.role)) {
    void executarRonda(client, s.campaignId, m).then(r => {
      if (sessao !== s) return;
      if (r.os) s.baseNova = true;
      postar({ type: 'SGM_OP_RONDA_DADOS', ...r });
      if (r.mensagem) avisar(r.mensagem);
    });
  }
  // V55.51 — "Corrigir local / edifício" (gestor e supervisor): grava no banco e atualiza a linha na interface.
  else if (m.type === 'SGM_OP_CORRIGIR_LOCAL') {
    if (s.verComo || !PERFIS_CORRIGIR_LOCAL.includes(s.role)) { postar({ type: 'SGM_OP_LOCAL_RESULTADO', ok: false, mensagem: s.verComo ? MSG_SO_LEITURA : 'Somente gestor ou supervisor corrigem o local da OS.' }); return; }
    void corrigirLocalOS(client, s.campaignId, s.territorio, m).then(r => {
      if (sessao !== s) return;
      const row = s.rows.get(m.osId); if (row) Object.assign(row, r.proj);
      const msg = `Local da OS gravado: ${r.site}${r.building ? ` · ${r.building}` : ''} (${r.team}).`;
      postar({ type: 'SGM_OP_LOCAL_RESULTADO', ok: true, osId: m.osId, proj: r.proj, mensagem: msg });
      avisar(msg);
    }).catch(e => postar({ type: 'SGM_OP_LOCAL_RESULTADO', ok: false, mensagem: limpar(e.message) }));
  }
  // V55.105 — aceitar em lote o local sugerido das OS da tela "Sem localização".
  else if (m.type === 'SGM_OP_ACEITAR_LOCAIS') {
    if (s.verComo || !PERFIS_CORRIGIR_LOCAL.includes(s.role)) { postar({ type: 'SGM_OP_LOCAIS_RESULTADO', ok: false, mensagem: s.verComo ? MSG_SO_LEITURA : 'Somente gestor ou supervisor corrigem o local da OS.' }); return; }
    if (ocupado) { postar({ type: 'SGM_OP_LOCAIS_RESULTADO', ok: false, mensagem: 'Aguarde a operação anterior.' }); return; }
    ocupado = true; avisar('Gravando os locais sugeridos no banco…');
    void aceitarLocaisSugeridos(client, s.campaignId, s.territorio, m.itens, (feitas, total) => avisar(`Gravando os locais sugeridos… ${feitas} de ${total}`)).then(r => {
      if (sessao !== s) return;
      for (const it of r.itens) { const row = s.rows.get(it.osId); if (row) Object.assign(row, it.proj); }
      const msg = `${r.aceitas} OS com local aceito (${r.catalogo} com prédio do catálogo).` + (r.ignoradas ? ` ${r.ignoradas} ficaram para corrigir à mão.` : '');
      postar({ type: 'SGM_OP_LOCAIS_RESULTADO', ok: true, itens: r.itens, mensagem: msg });
      avisar(msg);
    }).catch(e => { const msg = limpar(e.message); postar({ type: 'SGM_OP_LOCAIS_RESULTADO', ok: false, mensagem: msg }); avisar(msg, true); })
      .finally(() => { ocupado = false; });
  }
  else if (m.type === 'SGM_OP_MOVER_DIA') {
    void executar('Gravando a movimentação no banco…', async () => {
      const r = await moverOtParaDia(client, s.campaignId, m.movimento);
      const semAprovacao = s.inicio?.aprovacaoObrigatoria === false;
      return r.changed === false ? 'A OT já estava neste dia.'
        : r.route_created ? `OT programada para ${br(r.planned_for)}. Roteiro do dia criado${semAprovacao ? ' e programação válida, sem etapa de aprovação.' : ', aguardando aprovação.'}`
          : `OT programada para ${br(r.planned_for)}, no roteiro do dia${semAprovacao ? ' (programação válida).' : '.'}`;
    });
  } else if (m.type === 'SGM_OP_REABRIR') {
    void executar('Reabrindo o roteiro no banco…', async () => {
      await reabrirRoteiro(client, s.campaignId, m.reabertura);
      return 'Roteiro reaberto para ajuste. Mova as OT necessárias e aprove novamente.';
    });
  } else if (m.type === 'SGM_OP_DESFAZER') {
    void executar('Desfazendo OT no banco…', async () => {
      if (s.role !== 'gestor') throw Error('Somente o gestor desfaz OT.');
      const r = await desfazerOts(client, s.campaignId, m.itens, m.motivo);
      return `${r.cancelled} OT desfeita(s). As OS voltaram a ficar disponíveis para nova OT.`;
    });
  } else if (m.type === 'SGM_OP_LOTE_OS') {
    void executar('Registrando a execução das OS no banco…', async () => {
      const r = await registrarLoteOS(client, s.campaignId, m.lote, hojeISO());
      if (!r.changed) return 'Este registro já tinha sido gravado; nenhuma duplicidade criada.';
      const nomes = { concluida: 'concluída(s) — baixa definitiva', nao_executada: 'marcada(s) como impedida(s)',
        nao_localizada: 'marcada(s) como não localizada(s)', cancelamento_solicitado: 'com cancelamento solicitado' };
      return `${r.count} OS ${nomes[r.outcome] ?? 'atualizada(s)'}.`;
    }, 'lote');
  } else if (m.type === 'SGM_OP_TRANSICAO') {
    void executar('Registrando a etapa da OT no banco…', async () => {
      const r = await transicionarOT(client, s.campaignId, m.transicao);
      const t = { conferir_ot: 'Conferência registrada.', finalizar_ot: 'Finalização administrativa registrada.',
        desfazer_conferencia_ot: 'Conferência desfeita.', desfazer_finalizacao_ot: 'Finalização desfeita.' };
      return r.changed ? t[r.action] : 'Etapa já registrada, sem duplicidade.';
    }, 'transicao');
  } else if (m.type === 'SGM_OP_CONCLUIR_OTS') {
    void executar('Concluindo as OT no banco…', async () => {
      const r = await concluirOts(client, s.campaignId, m.ids, m.dia, m.responsavel, hojeISO());
      return `${r.ots} OT concluída(s) · ${r.os} OS com baixa em ${br(m.dia)}.` + (r.puladas ? ` ${r.puladas} OT não puderam ser concluídas (já concluídas, fora do seu acesso ou de roteiro não liberado).` : '');
    }, 'concluir');
  } else if (m.type === 'SGM_OP_CAPACIDADE') {
    void executar('Salvando a capacidade no banco…', async () => {
      if (s.role !== 'gestor') throw Error('Só o Gestor altera a capacidade.');
      const r = await salvarCapacidade(client, s.campaignId, { team: m.team, office: m.office, frentes: m.frentes });
      return `Capacidade salva: ${r.equipe} · ${r.oficina} com ${r.frentes} frente(s). Vale a partir da próxima geração.`;
    });
  } else if (m.type === 'SGM_OP_DIVIDIR_OT') {
    void executar('Dividindo a OT no banco…', async () => {
      if (!['gestor', 'supervisor'].includes(s.role)) throw Error('Somente Gestor ou Supervisor dividem OT.');
      const r = await dividirOt(client, s.campaignId, m);
      return `OT dividida: ficou com ${r.ficaram} OS e ${r.novas.length} OT nova(s) foram para "A programar".`;
    });
  } else if (m.type === 'SGM_OP_CONCLUIR_OS_OT') {
    void executar('Concluindo as OS escolhidas no banco…', async () => {
      const r = await concluirOsDaOt(client, s.campaignId, m, hojeISO());
      return `${r.concluidas} OS concluída(s) em ${br(m.dia)}.` + (r.devolvidas ? ` ${r.devolvidas} OS voltaram para o Banco de OS.` : '') +
        (r.ot_state === 'concluida' ? ' A OT foi concluída.' : ' A OT continua aberta com as demais OS.');
    }, 'concluir');
  } else if (m.type === 'SGM_OP_ENCERRAR_OS') {
    void executar('Encerrando a OS no banco…', async () => {
      const r = await encerrarOsFicha(client, s.campaignId, m, hojeISO());
      return `OS encerrada (${r.tipo === 'executada' ? 'feita fora da programação' : 'sem execução'}). Ela saiu do passivo.`;
    }, 'encerrar');
  } else if (m.type === 'SGM_OP_REABRIR_FINALIZADA') {
    void executar('Reabrindo no banco com auditoria…', async () => {
      if(s.role!=='gestor'||s.verComo)throw Error('Apenas o Gestor pode reabrir OS/OT finalizada.');
      const resultado=await reabrirFinalizada(client,s.campaignId,m);
      return resultado.changed ? (resultado.entity==='OT'
        ? 'OT reaberta; '+resultado.os_reabertas+' OS restituídas à programação.'
        : 'OS reaberta; OT disponível para reprogramação.') : 'Operação já registrada, sem duplicidade.';
    },'reabrir-finalizada');
  } else if (m.type === 'SGM_OP_REABRIR_OS') {
    void executar('Reabrindo a OS no banco…', async () => {
      await reabrirOsFicha(client, s.campaignId, m);
      return 'OS reaberta: ela volta ao passivo.';
    }, 'encerrar');
  } else if (m.type === 'SGM_OP_GERAR_SEMANA') {
    void executar('Gravando a programação da semana no PostgreSQL…', async () => {
      if (!['gestor', 'supervisor', 'encarregado'].includes(s.role) || s.verComo) throw Error('A geração semanal requer perfil Gestor, Supervisor ou Encarregado.');
      if (typeof m.segunda !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(m.segunda))
        throw Error('Semana inválida.');
      const inicio = new Date(m.segunda + 'T12:00:00Z');
      if (!Number.isFinite(inicio.getTime()) || inicio.toISOString().slice(0,10) !== m.segunda ||
          inicio.getUTCDay() !== 1) throw Error('Selecione a segunda-feira da semana.');
      const ultima = new Date(inicio); ultima.setUTCDate(inicio.getUTCDate()+4);
      const fim = ultima.toISOString().slice(0,10);
      const novas = m.novas || [], existentes = m.existentes || [];
      if (!Array.isArray(novas) || !Array.isArray(existentes) ||
          novas.length + existentes.length < 1 || novas.length > 300 || existentes.length > 300)
        throw Error('Lote inválido. O máximo é de 300 OT novas e 300 OT existentes por operação.');
      const validDia = d => typeof d === 'string' && d >= m.segunda && d <= fim;
      if (novas.some(p=>!validDia(p.planned_for)) ||
          existentes.some(p=>!validDia(p.date) || !Number.isSafeInteger(p.expectedRevision) ||
            p.expectedRevision < 1 || typeof p.workOrderId !== 'string') ||
          new Set(existentes.map(x=>x.workOrderId)).size !== existentes.length)
        throw Error('Datas ou identificadores inconsistentes na programação semanal.');
      // OTs com roteiro passado continuam elegíveis para reprogramação:
      // somente roteiro FUTURO ou revisão desatualizada impede inclusão.
      const dataHoje=hojeISO();
      const roteiros=(s.pacote.programacao?.kanban || []);
      const jaProgramadasFuturo=new Set(roteiros
        .filter(rota=>rota.dia>=dataHoje)
        .flatMap(rota=>(rota.ot||[]).map(ot=>ot.work_order_id)));
      const versoesExistentes=new Map([
        ...s.pacote.semRoteiro.map(ot=>[ot.work_order_id,ot.revision]),
        ...roteiros.flatMap(rota=>(rota.ot||[]).map(ot=>[ot.work_order_id,ot.revision]))
      ]);
      if (existentes.some(p=>jaProgramadasFuturo.has(p.workOrderId) ||
          versoesExistentes.get(p.workOrderId)!==p.expectedRevision)) {
        throw Error('OT com programação futura ou revisão desatualizada. Atualize o Kanban antes de gerar a semana.');
      }
      // A validação definitiva de permissões, estado das OS e concorrência ocorre nas RPC do PostgreSQL.
      // O lote de novas OT é atômico na RPC existente; movimentações de OT existentes são individuais.
      let criadas=0, movidas=0;
      try {
        if (novas.length) {
          const resultado = await gerarOtsLote(client,s.campaignId,novas);
          criadas=resultado.created;
        }
        for(const mov of existentes) {
          await moverOtParaDia(client,s.campaignId,mov);
          movidas++;
        }
      } catch (error) {
        if (criadas || movidas) throw Error('Programação parcialmente gravada: '+criadas+
          ' novas OT e '+movidas+' OT existentes programadas. Atualize a tela; não repita o lote inteiro. Motivo: '+error.message);
        throw error;
      }
      return 'Programação da semana registrada: '+criadas+' novas OT e '+movidas+
        ' OT existentes. Confira no Kanban e no Calendário; a impressão utiliza as datas oficiais.';
    }, 'programacao-semana');
  } else if (m.type === 'SGM_OP_VINCULAR_OT') {
    void executar('Vinculando OS à OT existente no banco…', async () => {
      if (!['gestor', 'supervisor', 'encarregado'].includes(s.role)) throw Error('Somente Gestor, Supervisor ou Encarregado podem vincular OS a uma OT.');
      const r = await vincularOsOtExistente(client,s.campaignId,{
        workOrderId:m.workOrderId,osIds:m.osIds,expectedRevision:m.expectedRevision,
      });
      return r.linked+' OS vinculada(s) à OT existente. Nenhuma nova OT foi criada. Consulte o Banco de OS e o Kanban.';
    },'kanban');
  } else if (m.type === 'SGM_OP_GERAR_OT') {
    void executar('Gravando as OT no banco…', async () => {
      if (!['gestor', 'supervisor', 'encarregado'].includes(s.role)) throw Error('Somente Gestor, Supervisor ou Encarregado geram OT.');
      const r = await gerarOtsLote(client, s.campaignId, m.propostas);
      return `${r.created} OT gravadas no banco. ${r.placed} já programadas e ${r.created-r.placed} disponíveis em A programar no Kanban.`;
    });
  }
});

$('aprovar').addEventListener('click', () => {
  const id = $('roteiroAprovar').value;
  if (!id || !sessao) return;
  if (sessao.verComo) { avisar(MSG_SO_LEITURA, true); return; }
  void executar('Conferindo e aprovando o roteiro no banco…', async () => {
    const { resultado } = await aprovarRoteiroLocal(client, sessao.campaignId, sessao.pacote.programacao, id,
      { from: sessao.periodo.from, to: sessao.periodo.to });
    return `Roteiro aprovado · revisão ${resultado.revision} · auditoria registrada.`;
  });
});
$('atualizar').addEventListener('click', () => {
  if (ocupado) return;
  // V55.46: OS criada pela ronda entra na base: remonta a interface com a base nova.
  if (sessao?.baseNova) { void recarregarBase().then(() => avisar('Atualizado com as OS novas.')).catch(e => avisar(limpar(e.message), true)); return; }
  void recarregar().then(() => saudar()).catch(e => avisar(limpar(e.message), true));
});

// V55.48 — "Ver como": troca só a tela (perfil e escopo da pessoa); a sessão continua a do gestor.
function mostrarVerComo() {
  const s = sessao, faixa = $('faixaVerComo');
  $('verComo').hidden = !(souGestor && s);
  document.body.classList.toggle('ver-como', !!s?.verComo);
  faixa.hidden = !s?.verComo;
  if (!s?.verComo) return;
  $('textoVerComo').textContent = s.verComo.todos
    ? `Vendo como o perfil ${rotuloPerfil(s.verComo.role)} · todas as equipes e oficinas — só leitura, nada é gravado`
    : `Vendo como ${s.verComo.nome} · ${rotuloPerfil(s.verComo.role)} · ${escopoTexto(s.verComo)} — só leitura, nada é gravado`;
}

async function trocarTela(role, alvo, rotulo) {
  const s = sessao;
  if (!s || ocupado) { avisar('Aguarde a operação em andamento.', true); return; }
  ocupado = true; avisar(rotulo);
  try {
    const pacote = await carregarOperacao(client, s.campaignId, s.periodo.from, s.periodo.to, hojeISO(), alvo?.scopes);
    if (sessao !== s) return;
    await montarInterface({ role, base: s.base }, { tentativa: s.geracao, campaignId: s.campaignId, periodo: s.periodo, pacote, inicio: s.inicio, verComo: alvo });
    $('perfil').textContent = alvo ? `Gestor · vendo como ${rolesV55[role] ?? role}` : rolesV55[role];
    if (alvo) avisar(alvo.todos ? `Vendo a tela do ${alvo.nome.replace('Perfil', 'perfil')}.` : `Vendo a tela de ${alvo.nome}.`); else saudar();
  } catch (e) { avisar(limpar(e.message), true); }
  finally { ocupado = false; atualizarAprovacao(); }
}

async function escolherVerComo(pessoa) {
  const s = sessao;
  if (!s || !souGestor) return;
  if (PERFIS_TELA_CAMPO.includes(pessoa.role)) {
    // Colaborador e técnico usam a tela de campo: abre em outra aba, já no modo Ver como.
    const janela = window.open(`/campo/?ver=${encodeURIComponent(pessoa.user_id)}`, '_blank');
    if (janela) { try { janela.opener = null; } catch {} avisar(`A tela de campo de ${pessoa.full_name || pessoa.email} abriu em outra aba.`); }
    else avisar('O navegador bloqueou a nova aba. Permita pop-ups para este site e escolha a pessoa de novo.', true);
    return;
  }
  try {
    const alvo = await registrarVerComo(client, s.campaignId, pessoa.user_id);
    await trocarTela(alvo.role, alvo, `Abrindo a tela de ${alvo.nome}…`);
  } catch (e) { avisar(limpar(e.message), true); }
}
// V55.95 — Ver por perfil: a tela do perfil, com todas as equipes e oficinas, só leitura.
async function escolherPerfil(role, rotulo) {
  const s = sessao;
  if (!s || !souGestor) return;
  const outraAba = { colaborador: '/campo/?perfil=colaborador', acompanhamento: '/painel/' }[role];
  if (outraAba) {
    const janela = window.open(outraAba, '_blank');
    if (janela) { try { janela.opener = null; } catch {} avisar(`A tela do perfil ${rotulo} abriu em outra aba.`); }
    else avisar('O navegador bloqueou a nova aba. Permita pop-ups para este site e escolha o perfil de novo.', true);
    return;
  }
  await trocarTela(role, { role, nome: `Perfil ${rotulo}`, todos: true }, `Abrindo a tela do perfil ${rotulo}…`);
}
$('voltarGestor').addEventListener('click', () => { if (sessao?.verComo) void trocarTela('gestor', null, 'Voltando para o perfil Gestor…'); });

// V55.93: depois de uma publicação, uma aba aberta antes dela pede um arquivo que não existe
// mais ("Failed to fetch dynamically imported module"). Recarrega a página uma vez, sozinha.
export const ERRO_VERSAO_NOVA = /dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;
function recarregarPorVersaoNova() {
  try {
    const ultima = Number(sessionStorage.getItem('sgm-recarga-versao') || 0);
    if (Date.now() - ultima < 60000) return false;   // evita ficar recarregando em loop
    sessionStorage.setItem('sgm-recarga-versao', String(Date.now()));
  } catch { /* sem sessionStorage: recarrega mesmo assim */ }
  location.reload();
  return true;
}
window.addEventListener('vite:preloadError', ev => { if (recarregarPorVersaoNova()) ev.preventDefault(); });
async function importarInterface() {
  try { return await import('../referencia/SGM_V55_14_interface_sem_dados.html?raw'); }
  catch (e) {
    if (ERRO_VERSAO_NOVA.test(String(e?.message)) && recarregarPorVersaoNova()) return new Promise(() => {});
    if (ERRO_VERSAO_NOVA.test(String(e?.message))) throw Error('O SGM foi atualizado. Recarregue a página (puxe a tela para baixo ou aperte F5).');
    throw e;
  }
}

// Monta (ou remonta) a interface V55 no iframe isolado. Devolve false se a sessão mudou no meio.
async function montarInterface(aberto, { tentativa, campaignId, periodo, pacote, inicio, verComo: alvo = null }) {
  if (!nomeUsuario) await carregarNomeUsuario();
  const { default: template } = await importarInterface();
  if (tentativa !== geracao) return false;
  const canal = crypto.randomUUID();
  const html = injetarPonteOperacao(conectarBotaoLoteOriginalV557(documentoV55(template, aberto.base, aberto.role, { inicio, estilo: estiloInterfaceV55() }))
    .replace('Seleção fora do escopo autorizado para conclusão de OS.', 'Só é possível registrar OS abertas de OT em roteiro APROVADO e dentro do seu escopo. A data do registro não pode ser futura.'),
    location.origin, canal, aberto.role);
  const frame = document.createElement('iframe');
  frame.title = 'SGM V55.14 — operação com banco';
  frame.setAttribute('sandbox', 'allow-scripts allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-top-navigation-to-custom-protocols');
  frame.allow = 'web-share'; // V55.36 — no celular, "Compartilhar" envia o PDF direto para o WhatsApp
  frame.referrerPolicy = 'no-referrer';
  frame.srcdoc = html;
  sessao = { geracao: tentativa, campaignId, role: aberto.role, frame, canal, periodo, pacote, inicio, base: aberto.base, verComo: alvo,
    territorio: aberto.base.territory, rows: new Map(aberto.base.rows.map(r => [r.id, r])) };
  alternarApresentacaoHost(false);
  $('area').replaceChildren(frame);
  mostrarVerComo();
  cadastro.atualizar();
  return true;
}

// V55.34 — depois de cadastrar uma OS, recarrega a base e a programação e remonta a interface.
async function recarregarBase() {
  const s = sessao;
  if (!s) return;
  const carregado = await carregarBaseSgm(client);
  const pacote = await carregarOperacao(client, s.campaignId, s.periodo.from, s.periodo.to, hojeISO(), s.verComo?.scopes);
  if (sessao !== s) return;
  await montarInterface({ role: s.role, ...carregado }, { tentativa: s.geracao, campaignId: s.campaignId, periodo: s.periodo, pacote, inicio: s.inicio, verComo: s.verComo });
  atualizarAprovacao();
}

function encerrar(msg) {
  alternarApresentacaoHost(false);
  geracao++;
  clearInterval(temporizador);
  consultaAutomaticaEmAndamento = false;
  ultimaSincronizacao = null;
  sincronizacaoComErro = false;
  sessao = null;
  $('area').replaceChildren();
  document.body.classList.remove('ativo');
  form.hidden = false;
  painel.fechar();
  relatorio.fechar();
  campo.fechar();
  cadastro.fechar();
  verComo.fechar();
  souGestor = false;
  mostrarVerComo();
  solicitacao?.mostrarLink(true);
  status.textContent = msg;
}

$('sair').addEventListener('click', async () => {
  encerrar('Encerrando sessão…');
  try { await client.auth.signOut({ scope: 'local' }); status.textContent = 'Sessão encerrada.'; }
  catch { status.textContent = 'Falha ao encerrar a sessão. Recarregue a página.'; }
});

// Outras pessoas também alteram a programação: confere a cada 20 s, sem
// interromper uma operação em andamento.
async function observar() {
  if (!sessao || ocupado || document.hidden || consultaAutomaticaEmAndamento) return;
  consultaAutomaticaEmAndamento = true;
  void painel.contar();
  void campo.contar();
  const s = sessao, antes = JSON.stringify(s.pacote);
  try {
    const pacote = await carregarOperacao(client, s.campaignId, s.periodo.from, s.periodo.to, hojeISO(), s.verComo?.scopes);
    // Uma sessão substituída, ou uma gravação iniciada durante a consulta, não deve receber resultados antigos.
    if (sessao !== s || ocupado) return;
    const mudou = JSON.stringify(pacote) !== antes;
    s.pacote = pacote;
    ultimaSincronizacao = new Date();
    const recuperou = sincronizacaoComErro;
    sincronizacaoComErro = false;
    if (mudou) {
      postar({ type: 'SGM_OP_PROGRAMACAO_ATUALIZADA', pacote });
      atualizarAprovacao();
      saudar();
    } else if (recuperou) {
      saudar();
    }
  } catch (error) {
    if (sessao !== s || ocupado) return;
    sincronizacaoComErro = true;
    const horario = ultimaSincronizacao?.toLocaleTimeString('pt-BR') ?? 'não disponível';
    avisar(`Falha na atualização automática. Dados podem estar desatualizados; última sincronização: ${horario}. Use Atualizar para tentar novamente.`, true);
    console.warn('SGM: atualização automática não concluída', error);
  } finally {
    consultaAutomaticaEmAndamento = false;
  }
}
// Revalida a programação assim que o usuário retorna à aba, sem esperar até 20 s.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void observar();
});

form.addEventListener('submit', async ev => {
  ev.preventDefault();
  const tentativa = ++geracao;
  const senha = $('senha').value;
  $('senha').value = '';
  for (const el of form.querySelectorAll('input,button')) el.disabled = true;
  status.textContent = 'Validando acesso e carregando a base…';
  try {
    const aberto = await abrirConsulta(client, $('email').value.trim(), senha, undefined, async c => {
      if (await precisaTrocarSenha(c)) throw Object.assign(Error('Crie sua nova senha.'), { code: 'SGM_TROCAR_SENHA' });
    });
    if (tentativa !== geracao) return;
    const campaignId = aberto.campaign.id;
    const inicio = await consultarParametros(client, campaignId);
    const periodo = periodoOperacao(inicio.serviceStart, hojeISO());
    status.textContent = 'Carregando OT e roteiros do banco…';
    const pacote = await carregarOperacao(client, campaignId, periodo.from, periodo.to, hojeISO());
    if (tentativa !== geracao) return;
    souGestor = aberto.role === 'gestor';
    if (!(await montarInterface(aberto, { tentativa, campaignId, periodo, pacote, inicio }))) return;
    document.body.classList.add('ativo');
    form.hidden = true;
    $('perfil').textContent = rolesV55[aberto.role];
    ultimaSincronizacao = new Date();
    sincronizacaoComErro = false;
    avisar('Abrindo o SGM…');
    solicitacao?.mostrarLink(false);
    void painel.contar();
    void campo.contar();
    atualizarAprovacao();
    clearInterval(temporizador);
    temporizador = setInterval(() => void observar(), 20000);
  } catch (error) {
    if (tentativa !== geracao) return;
    if (error.code === 'SGM_TROCAR_SENHA') {
      // Senha redefinida pela gestão: cria a nova antes de entrar (a sessão continua aberta).
      form.hidden = true; solicitacao?.mostrarLink(false); status.textContent = '';
      const caixa = $('trocaSenha'); caixa.hidden = false;
      await pedirNovaSenha(caixa, client);
      caixa.hidden = true;
      try { await client.auth.signOut({ scope: 'local' }); } catch { /* sessão local */ }
      encerrar('Senha nova salva. Entre com o seu e-mail e a nova senha.');
      return;
    }
    let texto = limpar(error.message);
    if (/perfil institucional/.test(texto)) { try { texto = await situacaoAcesso(client); } catch { /* mantém o texto */ } }
    try { await client.auth.signOut({ scope: 'local' }); } catch { /* nada a desfazer */ }
    encerrar(texto);
  } finally {
    for (const el of form.querySelectorAll('input,button')) el.disabled = false;
  }
});

try {
  client = configurarSupabase(createClient, import.meta.env.VITE_SGM_SUPABASE_URL, import.meta.env.VITE_SGM_SUPABASE_PUBLISHABLE_KEY);
  solicitacao = montarSolicitacao(() => client, form);
  encerrar('Entre com sua conta institucional habilitada.');
  // Link "Solicitar acesso" da página inicial (/operacao/#solicitar) já abre o formulário.
  // V55.47: #solicitar-colaborador e #solicitar-tecnico já trazem o perfil escolhido.
  const pedido = /^#solicitar(?:-(colaborador|tecnico|acompanhamento))?$/.exec(location.hash);
  if (pedido) { solicitacao.abrir(pedido[1] || ''); history.replaceState(null, '', location.pathname); }
} catch (error) {
  status.textContent = error.message;
}
