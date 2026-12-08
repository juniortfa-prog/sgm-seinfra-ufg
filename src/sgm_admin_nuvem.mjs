// SGM V55.44 — Aba Administração da interface (gestor): Acessos e Áreas de manutenção.
// A interface (iframe isolado) só mostra e PEDE; aqui, na página principal, cada pedido vira
// chamada ao banco com a sessão do gestor. O banco confere o perfil de novo em cada RPC.
import { OFICINAS, EQUIPES, PERFIS_FINAIS, emailUfg, listarAcessos, decidirAcesso, alterarUsuarioAtivo, redefinirSenha } from './sgm_acesso.mjs';
import { listarAreas, salvarPredio, montarPredio, validarPredio } from './sgm_areas.mjs';

export const SECOES_ADMIN = ['acessos', 'areas'];
const ACOES = { carregar: null, decidir: 'acessos', ativo: 'acessos', senha: 'acessos', salvar_predio: 'areas' };

// Dados de Acessos prontos para a interface: perfis permitidos por pedido (e-mail fora da UFG só
// pode ser Colaborador, como o banco exige) e listas de equipes, oficinas e perfis.
export function prepararAcessos({ pendentes = [], usuarios = [] } = {}) {
  return {
    meta: { oficinas: OFICINAS, equipes: EQUIPES, perfis: PERFIS_FINAIS },
    pendentes: pendentes.map(p => {
      const permitidos = Object.keys(PERFIS_FINAIS).filter(v => emailUfg(p.email) || v === 'colaborador');
      return { ...p, perfis_permitidos: permitidos, perfil_sugerido: permitidos.includes(p.requested_role) ? p.requested_role : 'colaborador' };
    }),
    usuarios,
  };
}

async function dadosDa(client, campaignId, secao) {
  return secao === 'acessos' ? prepararAcessos(await listarAcessos(client, campaignId)) : await listarAreas(client);
}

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
    } else if (m.acao === 'ativo') {
      await alterarUsuarioAtivo(client, m.user_id, m.ativo === true, '');
      resposta.mensagem = m.ativo === true ? 'Usuário reativado.' : 'Usuário desativado.';
    } else if (m.acao === 'senha') {
      const antes = nomeDe(prepararAcessos(await listarAcessos(client, campaignId)), m.user_id);
      const r = await redefinirSenha(client, m.user_id);
      resposta.senha = { user_id: m.user_id, senha: r.senha, nome: antes?.full_name ?? 'o usuário', email: antes?.email ?? '' };
      resposta.mensagem = `Senha de ${antes?.full_name ?? 'usuário'} redefinida.`;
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
