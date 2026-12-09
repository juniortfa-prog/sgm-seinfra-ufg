// SGM V55.51 — "Corrigir local / edifício" de uma OS, gravado no banco (gestor e supervisor).
// A interface escolhe o campus e, se souber, o edifício pelos nomes do catálogo; aqui viram os ids
// do catálogo territorial. O banco confere tudo de novo e guarda o valor anterior na auditoria.
import { indexarTerritorio, projetarLocalizacao } from './sgm_territory.mjs';
import { mensagemDoBanco } from './sgm_operacao_ot.mjs';

export const PERFIS_CORRIGIR_LOCAL = ['gestor', 'supervisor'];
const norm = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

// catalogo = territory_catalog da campanha (listas de localidades e edifícios).
export function resolverLocal(catalogo, site, edificio) {
  const loc = (catalogo?.localities ?? []).find(l => l.site === site);
  if (!loc) throw Error('Escolha um campus da lista.');
  const nome = String(edificio ?? '').trim();
  if (nome.length > 220 || /[\x00-\x1F\x7F]/.test(nome)) throw Error('Nome do edifício inválido.');
  if (!nome) return { localidade: loc.id, edificio: null, texto: null };
  const ed = (catalogo?.buildings ?? []).find(b => b.locality_id === loc.id && norm(b.name) === norm(nome));
  return ed ? { localidade: loc.id, edificio: String(ed.id), texto: null } : { localidade: loc.id, edificio: null, texto: nome };
}

export async function corrigirLocalOS(client, campaignId, catalogo, { osId, site, edificio }) {
  if (typeof osId !== 'string' || !osId.trim() || osId.length > 120) throw Error('OS inválida.');
  const alvo = resolverLocal(catalogo, site, edificio);
  const { data, error } = await client.rpc('sgm_corrigir_local_os', {
    p_campaign_id: campaignId, p_os_id: osId, p_localidade: alvo.localidade, p_edificio: alvo.edificio, p_texto: alvo.texto,
  });
  if (error) throw mensagemDoBanco(error, 'Não foi possível gravar o local da OS.');
  return { ...data, proj: projetarLocalizacao(data.location, indexarTerritorio(catalogo)) };
}
