// SGM V55.40 — Áreas de manutenção (módulo Ronda, etapa 1): regras da tela do gestor.
// O banco confere tudo de novo (perfil gestor, área, nome repetido, motivo, revisão).

const texto = v => String(v ?? '').trim().replace(/\s+/g, ' ');
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const mensagem = error => String(error?.message ?? 'Falha ao gravar.').replace(/^SGM:\s*/, '');

// Filtros da lista: todas, uma área ("01"…"10"), sem área, fora da ronda, prédios novos, a confirmar.
export const FILTROS_ESPECIAIS = [
  { valor: 'sem-area', rotulo: 'Sem área' },
  { valor: 'fora', rotulo: 'Fora da ronda' },
  { valor: 'novos', rotulo: 'Prédios novos (fora do catálogo)' },
  { valor: 'confirmar', rotulo: 'Localização a confirmar' },
];

export function rotuloArea(a, { curto = false } = {}) {
  if (!a) return 'Sem área';
  const campus = String(a.campus ?? '').replace(/^Câmpus\s+/, '');
  return curto ? `Área ${a.id} · ${campus}` : `Área ${a.id} · ${campus} · ${a.quadras}`;
}

// Quantos prédios (ativos) cada área tem, e quantos estão fora da ronda.
export function contarPorArea(areas, edificacoes) {
  const conta = new Map((areas ?? []).map(a => [a.id, { total: 0, fora: 0 }]));
  conta.set('', { total: 0, fora: 0 });
  for (const e of edificacoes ?? []) {
    const c = conta.get(e.area_id ?? '') ?? conta.get('');
    c.total++; if (!e.na_ronda) c.fora++;
  }
  return conta;
}

export function filtrarPredios(edificacoes, { filtro = '', busca = '' } = {}) {
  const palavras = norm(busca).split(/\s+/).filter(Boolean);
  return (edificacoes ?? []).filter(e => {
    if (filtro === 'sem-area' && e.area_id) return false;
    if (filtro === 'fora' && e.na_ronda) return false;
    if (filtro === 'novos' && e.catalog_building_id) return false;
    if (filtro === 'confirmar' && !e.localizacao_a_confirmar) return false;
    if (/^\d{2}$/.test(filtro) && e.area_id !== filtro) return false;
    const t = norm(`${e.nome} ${e.nome_origem ?? ''} ${e.catalog_building_id ?? ''}`);
    return palavras.every(p => t.includes(p));
  });
}

// Mesmas regras do banco; devolve a primeira pendência ou null.
export function validarPredio(p, { novo = false } = {}) {
  const nome = texto(p.nome);
  if (nome.length < 2) return 'Informe o nome do prédio.';
  if (nome.length > 200) return 'Nome com mais de 200 caracteres.';
  if ((novo || !p.catalog_building_id) && !p.area_id) return 'Escolha a área do prédio.';
  if (p.na_ronda === false) {
    const m = texto(p.motivo_fora_ronda);
    if (m.length < 3) return 'Informe o motivo de deixar o prédio fora da ronda.';
    if (m.length > 300) return 'Motivo com mais de 300 caracteres.';
  }
  return null;
}

export function montarPredio(campos) {
  const naRonda = campos.na_ronda !== false;
  return {
    ...(campos.id != null ? { id: campos.id, revisao: campos.revisao } : {}),
    nome: texto(campos.nome), area_id: campos.area_id || null, na_ronda: naRonda,
    motivo_fora_ronda: naRonda ? null : texto(campos.motivo_fora_ronda),
    localizacao_a_confirmar: Boolean(campos.localizacao_a_confirmar),
  };
}

// O que mudou na linha em relação ao que veio do banco.
export function mudou(original, atual) {
  return ['nome', 'area_id', 'na_ronda', 'motivo_fora_ronda', 'localizacao_a_confirmar']
    .some(k => (k === 'nome' || k === 'motivo_fora_ronda' ? texto(original[k]) !== texto(atual[k]) : (original[k] ?? null) !== (atual[k] ?? null)));
}

export async function listarAreas(client) {
  const { data, error } = await client.rpc('sgm_area_listar');
  if (error) throw Error(mensagem(error));
  return { areas: data?.areas ?? [], edificacoes: data?.edificacoes ?? [] };
}

export async function salvarPredio(client, predio) {
  const { data, error } = await client.rpc('sgm_area_salvar_edificacao', { p_edificacao: predio });
  if (error) throw Error(mensagem(error));
  return data;
}
