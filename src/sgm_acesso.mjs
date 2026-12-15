// SGM V55.19 — Solicitação de acesso (autocadastro @ufg.br) e aprovação pelo gestor.
// A conta é criada pelo Supabase Auth; o PERFIL só existe depois que o gestor aprova.
// O banco repete todas as conferências (e-mail @ufg.br, perfil, equipe, oficinas).
import { mensagemDoBanco } from './sgm_operacao_ot.mjs';

export const OFICINAS = ['Elétrica', 'Hidráulica', 'Alvenaria', 'Marcenaria', 'Serralheria', 'Pintura/Gesso', 'Refrigeração', 'Vidraçaria'];
export const EQUIPES = ['Equipe 1', 'Equipe 2'];
export const PERFIS_PEDIDO = { colaborador: 'Colaborador (equipe de campo)', tecnico: 'Técnico de manutenção (rondas)', acompanhamento: 'Acompanhamento (consulta de resultados)', encarregado: 'Encarregado', supervisor: 'Supervisor', secretaria_os: 'Secretaria de OS' };
// Perfis que podem usar e-mail pessoal (V55.46: técnico; V55.49: supervisor, até receber o @ufg.br).
export const PERFIS_EMAIL_LIVRE = ['colaborador', 'tecnico', 'supervisor'];
export const PERFIS_FINAIS = { gestor: 'Gestor', ...PERFIS_PEDIDO };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Critério da senha (V55.26): 8+ caracteres, ao menos uma letra e um número.
export function regrasSenha(senha, senha2) {
  const s = String(senha ?? '');
  return { tamanho: s.length >= 8, letra: /\p{L}/u.test(s), numero: /\d/.test(s), igual: s.length > 0 && s === String(senha2 ?? '') };
}

export const emailUfg = e => /^[^@\s]+@ufg\.br$/i.test(String(e ?? '').trim());
export const emailValido = e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e ?? '').trim());

export function validarSolicitacao(d) {
  const erros = [];
  const nome = String(d.nome ?? '').trim();
  const email = String(d.email ?? '').trim().toLowerCase();
  if (nome.length < 3 || nome.length > 120) erros.push('Informe o nome completo.');
  const livre = PERFIS_EMAIL_LIVRE.includes(d.perfil);
  if (livre ? !emailValido(email) : !emailUfg(email)) {
    erros.push(livre ? 'Informe um e-mail válido.' : 'Use o seu e-mail institucional @ufg.br (só Colaborador, Técnico de manutenção e Supervisor podem usar e-mail pessoal).');
  }
  const regras = regrasSenha(d.senha, d.senha2);
  if (!regras.tamanho || !regras.letra || !regras.numero) erros.push('A senha precisa ter pelo menos 8 caracteres, com pelo menos uma letra e um número.');
  else if (!regras.igual) erros.push('As duas senhas não conferem.');
  if (!PERFIS_PEDIDO[d.perfil]) erros.push('Escolha o perfil pretendido.');
  if (d.equipe && !EQUIPES.includes(d.equipe)) erros.push('Equipe inválida.');
  const oficinas = [...new Set(d.oficinas ?? [])];
  if (oficinas.some(o => !OFICINAS.includes(o))) erros.push('Oficina inválida.');
  if (!['secretaria_os', 'tecnico', 'acompanhamento'].includes(d.perfil) && !oficinas.length) erros.push('Marque ao menos uma oficina.');
  const obs = String(d.obs ?? '').trim();
  if (obs.length > 500) erros.push('A observação pode ter até 500 caracteres.');
  if (erros.length) throw Error(erros.join(' '));
  const semEscopo = d.perfil === 'acompanhamento';   // V55.89: Acompanhamento só consulta o painel
  return { nome, email, senha: d.senha, perfil: d.perfil, equipe: semEscopo ? null : (d.equipe || null), oficinas: semEscopo ? [] : oficinas, obs: obs || null };
}

// Cria a conta, registra o pedido e encerra a sessão. Se a conta já existir
// (pedido recusado antes, por exemplo), entra com a mesma senha e reenvia.
export async function solicitarAcesso(client, dados) {
  const d = validarSolicitacao(dados);
  let { data, error } = await client.auth.signUp({ email: d.email, password: d.senha, options: { data: { full_name: d.nome } } });
  const jaExiste = error && /already|registered|exists/i.test(error.message ?? '');
  if (jaExiste || (data?.user && !data.session)) {
    ({ data, error } = await client.auth.signInWithPassword({ email: d.email, password: d.senha }));
    if (error) throw Error(jaExiste
      ? 'Este e-mail já tem conta. Use a mesma senha cadastrada antes (ou peça ao gestor para redefinir).'
      : 'Conta criada, mas o projeto ainda exige confirmação de e-mail. Avise o gestor.');
  } else if (error) {
    throw Error(/password/i.test(error.message ?? '') ? 'Senha fraca: use letras, números e símbolos.' : 'Não foi possível criar a conta agora. Tente novamente.');
  }
  if (!data?.session) throw Error('Não foi possível abrir a sessão para enviar o pedido.');
  try {
    const r = await client.rpc('sgm_solicitar_acesso', {
      p_full_name: d.nome, p_role: d.perfil, p_team: d.equipe, p_offices: d.oficinas, p_note: d.obs });
    if (r.error) throw mensagemDoBanco(r.error, 'Não foi possível registrar a solicitação.');
    return r.data;
  } finally {
    try { await client.auth.signOut({ scope: 'local' }); } catch { /* sessão local apenas */ }
  }
}

// Situação de quem entrou mas ainda não tem perfil ativo (texto para a tela de login).
export async function situacaoAcesso(client) {
  const r = await client.rpc('sgm_meu_acesso');
  if (r.error || !r.data) return 'O acesso ao SGM depende de um perfil institucional ativo.';
  const s = r.data;
  if (s.request_status === 'pendente') return 'Sua solicitação de acesso está aguardando a aprovação da gestão.';
  if (s.request_status === 'recusado') return `Sua solicitação foi recusada${s.decision_note ? `: ${s.decision_note}` : ''}. Você pode enviar nova solicitação em "Solicitar acesso".`;
  if (s.role && !s.profile_active) return 'Seu acesso ao SGM está desativado. Procure a gestão.';
  if (s.role === 'colaborador') return 'Seu perfil é Colaborador: use a tela de campo em /campo/.';
  if (s.role === 'tecnico') return 'Seu perfil é Técnico de manutenção: as rondas ficam na tela de campo, em /campo/.';
  if (s.role === 'acompanhamento') return 'Seu perfil é Acompanhamento: os números das OS ficam no Painel de Resultados, em /painel/.';
  return 'Esta conta ainda não pediu acesso. Use "Solicitar acesso" abaixo do formulário.';
}

export async function listarAcessos(client, campaignId) {
  if (!UUID.test(campaignId ?? '')) throw Error('Campanha inválida.');
  const r = await client.rpc('sgm_listar_acessos', { p_campaign_id: campaignId });
  if (r.error) throw mensagemDoBanco(r.error, 'Não foi possível consultar as solicitações.');
  return { pendentes: r.data?.pending ?? [], usuarios: r.data?.users ?? [] };
}

export function validarDecisao({ decisao, perfil, escopos = [], obs }) {
  if (decisao === 'recusar') {
    if (String(obs ?? '').trim().length < 5) throw Error('Escreva o motivo da recusa (mínimo 5 caracteres).');
    return { p_decision: 'recusar', p_role: null, p_scopes: null, p_note: String(obs).trim() };
  }
  if (decisao !== 'aprovar' || !PERFIS_FINAIS[perfil]) throw Error('Escolha o perfil para aprovar.');
  const vistos = new Set(), lista = [];
  for (const s of escopos) {
    if (!EQUIPES.includes(s.team) || !OFICINAS.includes(s.office)) throw Error('Equipe ou oficina inválida.');
    const k = s.team + '|' + s.office;
    if (!vistos.has(k)) { vistos.add(k); lista.push({ team: s.team, office: s.office }); }
  }
  // Técnico de manutenção (V55.46): o escopo é a área, vinculada em Áreas de manutenção.
  if (perfil === 'tecnico' || perfil === 'acompanhamento') return { p_decision: 'aprovar', p_role: perfil, p_scopes: [], p_note: String(obs ?? '').trim() || null };
  if (perfil !== 'gestor' && !lista.length) throw Error('Marque ao menos uma equipe e uma oficina.');
  return { p_decision: 'aprovar', p_role: perfil, p_scopes: lista, p_note: String(obs ?? '').trim() || null };
}

export async function decidirAcesso(client, campaignId, requestId, decisao) {
  if (!UUID.test(campaignId ?? '') || !UUID.test(requestId ?? '')) throw Error('Solicitação inválida.');
  const r = await client.rpc('sgm_decidir_acesso', { p_campaign_id: campaignId, p_request_id: requestId, ...validarDecisao(decisao) });
  if (r.error) throw mensagemDoBanco(r.error, 'Não foi possível gravar a decisão.');
  return r.data;
}

export async function alterarUsuarioAtivo(client, userId, ativo, motivo) {
  if (!UUID.test(userId ?? '')) throw Error('Usuário inválido.');
  const nota = String(motivo ?? '').trim();   // opcional desde a V55.23
  if (nota.length > 500) throw Error('A observação pode ter até 500 caracteres.');
  const r = await client.rpc('sgm_alterar_usuario_ativo', { p_user_id: userId, p_active: !!ativo, p_note: nota || null });
  if (r.error) throw mensagemDoBanco(r.error, 'Não foi possível alterar o usuário.');
  return r.data;
}

// V55.28 — o gestor redefine a senha (Edge Function no servidor) e recebe a provisória.
export async function redefinirSenha(client, userId) {
  if (!UUID.test(userId ?? '')) throw Error('Usuário inválido.');
  const { data, error } = await client.functions.invoke('sgm-redefinir-senha', { body: { user_id: userId } });
  if (error) {
    let msg = 'Não foi possível redefinir a senha agora.';
    try { const corpo = await error.context?.json?.(); if (corpo?.erro) msg = corpo.erro; } catch { /* mantém */ }
    throw Error(msg.replace(/^./, c => c.toUpperCase()));
  }
  if (typeof data?.senha !== 'string' || data.senha.length < 8) throw Error('Resposta inesperada do servidor.');
  return data;
}

// V55.28 — a própria pessoa troca a senha provisória (obrigatório no primeiro acesso).
export async function trocarSenha(client, senha, senha2) {
  const r = regrasSenha(senha, senha2);
  if (!r.tamanho || !r.letra || !r.numero) throw Error('A senha precisa ter pelo menos 8 caracteres, com pelo menos uma letra e um número.');
  if (!r.igual) throw Error('As duas senhas não conferem.');
  const { error } = await client.auth.updateUser({ password: senha });
  if (error) throw Error(/same|different|igual/i.test(error.message ?? '') ? 'Use uma senha diferente da provisória.' : 'Não foi possível salvar a nova senha. Tente de novo.');
  const t = await client.rpc('sgm_senha_trocada');
  if (t.error) throw mensagemDoBanco(t.error, 'Senha salva, mas não foi possível registrar a troca.');
  return true;
}

export async function precisaTrocarSenha(client) {
  const r = await client.rpc('sgm_meu_acesso');
  return !r.error && r.data?.must_change_password === true;
}

/** Gestor administra perfil e equipes/oficinas de conta já aprovada.
 * Não permite conceder nem alterar Gestor; o PostgreSQL repete a verificação
 * e grava evento de auditoria. */
export async function alterarPerfilEscopos(client, campaignId, userId, perfil, escopos) {
  if (!UUID.test(campaignId ?? '') || !UUID.test(userId ?? '')) throw Error('Usuário ou campanha inválidos.');
  if (!['supervisor','encarregado','colaborador','secretaria_os','tecnico'].includes(perfil))
    throw Error('O perfil Gestor não pode ser atribuído nesta tela.');
  if (!Array.isArray(escopos) || escopos.length > 40) throw Error('Lista de escopos inválida.');
  const duplicados=new Set();
  for (const escopo of escopos) {
    if (!EQUIPES.includes(escopo?.team) || !OFICINAS.includes(escopo?.office))
      throw Error('Selecione equipe e oficina válidas.');
    const id=escopo.team+'|'+escopo.office;
    if (duplicados.has(id)) throw Error('Escopo duplicado.');
    duplicados.add(id);
  }
  if (perfil==='tecnico' && escopos.length) throw Error('Técnico utiliza a vinculação por área.');
  if (perfil!=='tecnico' && !escopos.length) throw Error('Escolha ao menos uma equipe e oficina.');
  const { data, error } = await client.rpc('sgm_alterar_perfil_escopos', {
    p_campaign_id:campaignId,p_user_id:userId,p_role:perfil,p_scopes:escopos,
  });
  if (error) throw mensagemDoBanco(error,'Não foi possível alterar perfil e escopos.');
  return data;
}
