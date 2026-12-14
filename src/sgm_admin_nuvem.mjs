// SGM V55.44 — Aba Administração da interface (gestor): Acessos e Áreas de manutenção.
// A interface (iframe isolado) só mostra e PEDE; aqui, na página principal, cada pedido vira
// chamada ao banco com a sessão do gestor. O banco confere o perfil de novo em cada RPC.
import { OFICINAS, EQUIPES, PERFIS_FINAIS, PERFIS_EMAIL_LIVRE, emailUfg, listarAcessos, decidirAcesso, alterarUsuarioAtivo, alterarPerfilEscopos, redefinirSenha } from './sgm_acesso.mjs';
import { listarAreas, salvarPredio, montarPredio, validarPredio } from './sgm_areas.mjs';

export const SECOES_ADMIN = ['acessos', 'areas'];
const ACOES = { carregar: null, decidir: 'acessos', editar_perfil: 'acessos', ativo: 'acessos', senha: 'acessos', salvar_predio: 'areas', vincular: 'areas' };

// Dados de Acessos prontos para a interface: perfis permitidos por pedido (e-mail fora da UFG só
// pode ser Colaborador, como o banco exige) e listas de equipes, oficinas e perfis.
export function prepararAcessos({ pendentes = [], usuarios = [] } = {}) {
  return {
    meta: { oficinas: OFICINAS, equipes: EQUIPES, perfis: PERFIS_FINAIS },
    pendentes: pendentes.map(p => {
      const permitidos = Object.keys(PERFIS_FINAIS).filter(v => emailUfg(p.email) || PERFIS_EMAIL_LIVRE.includes(v));
      return { ...p, perfis_permitidos: permitidos, perfil_sugerido: permitidos.includes(p.requested_role) ? p.requested_role : 'colaborador' };
    }),
    usuarios,
  };
}

async function dadosDa(client, campaignId, secao) {
  if (secao === 'acessos') return prepararAcessos(await listarAcessos(client, campaignId));
  // V55.46: Áreas traz também o técnico responsável de cada área.
  const [areas, tecnicos] = await Promise.all([listarAreas(client), tecnicosDasAreas(client)]);
  return { ...areas, tecnicos };
}

export async function tecnicosDasAreas(client) {
  const { data, error } = await client.rpc('sgm_ronda_tecnicos_areas');
  if (error) throw Error(String(error.message ?? 'Falha ao consultar os técnicos.').replace(/^SGM:\s*/, ''));
  return { tecnicos: data?.tecnicos ?? [], vinculos: data?.vinculos ?? [], historico: data?.historico ?? [] };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const nomeDe = (dados, id) => (dados?.usuarios ?? []).find(u => u.user_id === id) ?? null;

// Executa um pedido da interface e devolve a resposta a ser postada de volta (SGM_OP_ADMIN_DADOS).
export async function executarAdmin(client, campaignId, m) {
  const secao = SECOES_ADMIN.includes(m?.secao) ? m.secao : null;
  if (!secao || !Object.hasOwn(ACOES, m?.acao) || (ACOES[m.acao] && ACOES[m.acao] !== secao)) {
    return { secao: secao ?? 'acessos', erro: 'Pedido inválido.' };
  }
  const resposta = { secao };
  try {
    if (m.acao === 'decidir') {
      await decidirAcesso(client, campaignId, m.request_id, { decisao: m.decisao, perfil: m.perfil, escopos: Array.isArray(m.escopos) ? m.escopos : [], obs: m.obs });
      resposta.mensagem = m.decisao === 'aprovar' ? `Acesso aprovado como ${PERFIS_FINAIS[m.perfil] ?? m.perfil}. A pessoa já pode entrar no SGM.` : 'Solicitação recusada.';
    } else if (m.acao === 'editar_perfil') {
      if (!UUID.test(m.user_id ?? '')) throw Error('Selecione uma pessoa válida.');
      const antes = nomeDe(prepararAcessos(await listarAcessos(client, campaignId)),m.user_id);
      if (!antes || antes.role === 'gestor' || antes.is_self) throw Error('Acesso gestor não pode ser editado nesta tela.');
      const escopos=Array.isArray(m.escopos)?m.escopos:[];
      await alterarPerfilEscopos(client,campaignId,m.user_id,m.perfil,escopos);
      resposta.mensagem = `Perfil e escopos de ${antes.full_name} atualizados no PostgreSQL, com auditoria.`;
    } else if (m.acao === 'ativo') {
      await alterarUsuarioAtivo(client, m.user_id, m.ativo === true, '');
      resposta.mensagem = m.ativo === true ? 'Usuário reativado.' : 'Usuário desativado.';
    } else if (m.acao === 'senha') {
      const antes = nomeDe(prepararAcessos(await listarAcessos(client, campaignId)), m.user_id);
      const r = await redefinirSenha(client, m.user_id);
      resposta.senha = { user_id: m.user_id, senha: r.senha, nome: antes?.full_name ?? 'o usuário', email: antes?.email ?? '' };
      resposta.mensagem = `Senha de ${antes?.full_name ?? 'usuário'} redefinida.`;
    } else if (m.acao === 'vincular') {
      if (!/^\d{2}$/.test(String(m.area_id ?? '')) || (m.user_id != null && !UUID.test(m.user_id))) throw Error('Escolha a área e o técnico.');
      const { error } = await client.rpc('sgm_ronda_vincular_tecnico', { p_area: m.area_id, p_user: m.user_id ?? null });
      if (error) throw Error(String(error.message ?? 'Falha ao gravar.').replace(/^SGM:\s*/, ''));
      resposta.mensagem = m.user_id ? `Técnico responsável da Área ${m.area_id} gravado.` : `Área ${m.area_id} ficou sem responsável.`;
    } else if (m.acao === 'salvar_predio') {
      const predio = montarPredio(m.predio ?? {});
      const pend = validarPredio(predio, { novo: predio.id == null });
      if (pend) throw Error(pend);
      const r = await salvarPredio(client, predio);
      resposta.alvo = r.id;
      if (predio.id == null) resposta.novo = { id: r.id, nome: r.nome, area_id: r.area_id };
      resposta.mensagem = predio.id == null ? `${r.nome} cadastrado na Área ${r.area_id}. Ele já aparece no Nova OS.`
        : `${r.nome} salvo${r.area_id ? ` · Área ${r.area_id}` : ''}${r.na_ronda ? '' : ' · fora da ronda'}.`;
    }
    resposta.dados = await dadosDa(client, campaignId, secao);
  } catch (e) {
    resposta.erro = String(e?.message ?? 'Falha ao gravar.');
  }
  return resposta;
}
