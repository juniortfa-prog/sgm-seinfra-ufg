// SGM V55.48 — "Ver como" (somente o gestor, somente leitura).
// O gestor escolhe uma pessoa e vê a tela dela para ajudar quando ela relata um problema.
// Nada é gravado no nome da pessoa: na tela de operação as gravações ficam bloqueadas na
// página; na tela de campo o cliente só encaminha CONSULTAS para sgm_ver_como, que o banco
// confere (gestor ativo, lista fechada de consultas) e registra.
import { PERFIS_FINAIS } from './sgm_acesso.mjs';
import { mensagemDoBanco } from './sgm_operacao_ot.mjs';

export const PERFIS_TELA_OPERACAO = ['supervisor', 'encarregado', 'secretaria_os'];
export const PERFIS_TELA_CAMPO = ['colaborador', 'tecnico'];
export const MSG_SO_LEITURA = 'Modo Ver como: só leitura. Nada foi gravado. Clique em "Voltar para Gestor" para fazer alterações.';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const uuidValido = v => UUID.test(String(v ?? ''));

// Pessoas que o gestor pode ver: ativas, que não são gestor, menos ele mesmo.
export function pessoasParaVerComo(usuarios) {
  const ordem = [...PERFIS_TELA_OPERACAO, ...PERFIS_TELA_CAMPO];
  return (usuarios ?? [])
    .filter(u => u && u.active && !u.is_self && ordem.includes(u.role) && uuidValido(u.user_id))
    .sort((a, b) => ordem.indexOf(a.role) - ordem.indexOf(b.role) || String(a.full_name ?? '').localeCompare(String(b.full_name ?? ''), 'pt-BR'));
}

// Texto do escopo de cada pessoa na lista.
export function escopoTexto(u) {
  if (u.todos) return 'todas as equipes e oficinas';
  if (u.role === 'tecnico') return 'Serviços gerais · área em Áreas de manutenção';
  const sc = (u.scopes ?? []).filter(s => s.active !== false);
  if (!sc.length) return 'Sem equipe/oficina';
  if (sc.length >= 8) return `${sc.length} equipes/oficinas`;
  return sc.map(s => `${s.team.replace('Equipe ', 'Eq. ')} ${s.office}`).join(', ');
}

// Tela de operação: confere no banco e devolve { user_id, role, nome, scopes }.
export async function registrarVerComo(client, campaignId, userId) {
  if (!uuidValido(campaignId) || !uuidValido(userId)) throw Error('Escolha uma pessoa da lista.');
  const r = await client.rpc('sgm_ver_como_registrar', { p_campaign_id: campaignId, p_user: userId });
  if (r.error) throw mensagemDoBanco(r.error, 'Não foi possível abrir a tela desta pessoa.');
  if (!PERFIS_TELA_OPERACAO.includes(r.data?.role)) throw Error('Esta pessoa usa a tela de campo.');
  return r.data;
}

// Tela de campo: cliente que só faz as consultas da pessoa; o resto é recusado sem ir ao banco.
const CONSULTAS_CAMPO = {
  sgm_meu_acesso: 'meu_acesso', sgm_campo_listar: 'campo_listar', sgm_ronda_inicio: 'ronda_inicio',
  sgm_ronda_abrir: 'ronda_abrir', sgm_ronda_minhas_solicitacoes: 'ronda_minhas',
};
export function clienteVerComo(client, userId) {
  if (!uuidValido(userId)) throw Error('Pessoa inválida.');
  return {
    auth: client.auth,
    rpc: async (nome, args = {}) => {
      const acao = CONSULTAS_CAMPO[nome];
      if (!acao) return { data: null, error: { message: 'SGM: ' + MSG_SO_LEITURA } };
      return client.rpc('sgm_ver_como', { p_user: userId, p_acao: acao, p_args: args ?? {} });
    },
    from: () => { throw Error(MSG_SO_LEITURA); },
  };
}

// V55.95 — /campo/?perfil=colaborador: o gestor vê a tela do Colaborador com o próprio acesso
// (todas as equipes e oficinas). Só as consultas passam; qualquer gravação é recusada aqui.
const CONSULTAS_PERFIL = new Set(['sgm_meu_acesso', 'sgm_campo_listar', 'sgm_campo_conquistas']);
export function clienteSoLeitura(client) {
  return {
    auth: client.auth,
    rpc: async (nome, args = {}) => CONSULTAS_PERFIL.has(nome) ? client.rpc(nome, args)
      : { data: null, error: { message: 'SGM: ' + MSG_SO_LEITURA } },
    from: () => { throw Error(MSG_SO_LEITURA); },
  };
}

export const rotuloPerfil = role => PERFIS_FINAIS[role]?.replace(/ \(.*\)$/, '') ?? role;

// Lista para escolher a pessoa (diálogo #painelVerComo da página de operação).
// V55.95 — Ver por perfil (sem escolher pessoa): a tela do perfil com todas as equipes e oficinas.
export const PERFIS_VER_PERFIL = [
  ['supervisor', 'Supervisor', 'Tela de operação'],
  ['encarregado', 'Encarregado', 'Tela de operação'],
  ['secretaria_os', 'Secretaria de OS', 'Tela de operação'],
  ['colaborador', 'Colaborador', 'Aplicativo de campo · outra aba'],
  ['acompanhamento', 'Acompanhamento', 'Painel de Resultados · outra aba'],
];
export function montarEscolhaVerComo({ getClient, getSessao, aoEscolher, aoEscolherPerfil, avisar }) {
  const $ = id => document.getElementById(id);
  const dlg = $('painelVerComo'), lista = $('listaVerComo'), busca = $('buscaVerComo'), msg = $('msgVerComo');
  let pessoas = [];
  const norm = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function desenhar() {
    const termos = norm(busca.value).split(/\s+/).filter(Boolean);
    const vis = pessoas.filter(u => { const t = norm(`${u.full_name} ${u.email} ${rotuloPerfil(u.role)}`); return termos.every(p => t.includes(p)); });
    lista.replaceChildren(...vis.map(u => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'vc-pessoa';
      const nome = document.createElement('strong'); nome.textContent = u.full_name || u.email;
      const det = document.createElement('span');
      det.textContent = `${rotuloPerfil(u.role)} · ${escopoTexto(u)}${PERFIS_TELA_CAMPO.includes(u.role) ? ' · abre a tela de campo em outra aba' : ''}`;
      b.append(nome, det);
      b.addEventListener('click', () => { dlg.close(); aoEscolher(u); });
      return b;
    }));
    if (!vis.length) { const p = document.createElement('p'); p.className = 'dica'; p.textContent = pessoas.length ? 'Ninguém com esse nome.' : 'Nenhuma pessoa ativa além do gestor.'; lista.append(p); }
  }
  async function abrir() {
    const s = getSessao();
    if (!s) return;
    msg.textContent = 'Carregando as pessoas…'; lista.replaceChildren(); busca.value = '';
    if (!dlg.open) dlg.showModal();
    const r = await getClient().rpc('sgm_listar_acessos', { p_campaign_id: s.campaignId });
    if (r.error) { msg.textContent = mensagemDoBanco(r.error, 'Não foi possível carregar as pessoas.').message; return; }
    pessoas = pessoasParaVerComo(r.data?.usuarios);
    msg.textContent = 'Você vê a tela exatamente como a pessoa vê, sem poder gravar nada no nome dela.';
    desenhar(); busca.focus();
  }
  const perfis = document.getElementById('perfisVerComo');
  if (perfis && aoEscolherPerfil) perfis.replaceChildren(...PERFIS_VER_PERFIL.map(([role, rotulo, onde]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'vc-perfil';
    const t = document.createElement('strong'); t.textContent = rotulo;
    const d = document.createElement('span'); d.textContent = onde;
    b.append(t, d);
    b.addEventListener('click', () => { dlg.close(); aoEscolherPerfil(role, rotulo); });
    return b;
  }));
  busca.addEventListener('input', desenhar);
  $('fecharVerComo').addEventListener('click', () => dlg.close());
  $('verComo').addEventListener('click', () => void abrir().catch(e => avisar?.(e.message, true)));
  return { abrir, fechar: () => { if (dlg.open) dlg.close(); } };
}
