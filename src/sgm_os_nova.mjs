// SGM V55.34 — Cadastro de OS nova (regras do formulário e chamadas ao banco).
// O banco confere tudo de novo (perfil, escopo do encarregado, edificação, datas).

export const PERFIS_CADASTRO_OS = ['gestor', 'supervisor', 'encarregado', 'secretaria_os'];
export const OFICINAS_OS = ['Elétrica', 'Hidráulica', 'Refrigeração', 'Serralheria', 'Marcenaria', 'Alvenaria', 'Pintura/Gesso', 'Vidraçaria'];
// Mesmos motivos da hierarquia H2 da interface (V54.3).
export const MOTIVOS_EMERGENCIA = [
  'Energia elétrica / risco elétrico', 'Iluminação de circulação', 'Sanitário sem condições de uso',
  'Bebedouro sem funcionamento', 'Vazamento / alagamento', 'Esgoto obstruído / retorno',
  'Forro com risco de queda', 'Risco à segurança — vistoria imediata',
];

const texto = v => String(v ?? '').trim();
const diaValido = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
const somarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// Edificações do catálogo territorial, agrupadas pelo rótulo da localidade.
// V55.40: `novos` são os prédios cadastrados em Áreas de manutenção sem par no catálogo
// ({ id: 'AE-n', nome, site }); entram no mesmo grupo do câmpus, marcados como novos.
export function edificacoesPorLocal(territorio, novos = []) {
  const locais = new Map((territorio?.localities ?? []).map(l => [l.id, l.site || l.name]));
  const grupos = new Map();
  const incluir = (site, item) => { if (!grupos.has(site)) grupos.set(site, []); grupos.get(site).push(item); };
  for (const b of territorio?.buildings ?? []) {
    const site = locais.get(b.locality_id) ?? 'Outros locais';
    incluir(site, { id: String(b.id), nome: b.name, site });
  }
  for (const b of Array.isArray(novos) ? novos : []) {
    if (!/^AE-\d+$/.test(String(b?.id ?? '')) || !texto(b.nome)) continue;
    const site = texto(b.site) || 'Outros locais';
    incluir(site, { id: String(b.id), nome: `${texto(b.nome)} (prédio novo)`, site, novo: true });
  }
  const ordem = s => (/Colemar/.test(s) ? 0 : /Samambaia/.test(s) ? 1 : 2);
  return [...grupos.entries()]
    .sort(([a], [b]) => ordem(a) - ordem(b) || a.localeCompare(b, 'pt-BR'))
    .map(([site, lista]) => ({ site, lista: lista.sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR')) }));
}

const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function filtrarEdificacoes(grupos, busca) {
  // Cada palavra digitada precisa aparecer (em qualquer ordem): "centro aul" acha "Centro de Aulas D".
  const palavras = norm(busca).split(/\s+/).filter(Boolean);
  if (!palavras.length) return grupos;
  return grupos.map(g => ({ ...g, lista: g.lista.filter(b => { const t = norm(`${b.nome} ${g.site}`); return palavras.every(p => t.includes(p)); }) }))
    .filter(g => g.lista.length);
}

// Mesmas regras do banco; devolve a primeira pendência ou null.
export function validarOS(os, hoje) {
  if (!texto(os.building_id)) return 'Escolha a edificação na lista.';
  if (!OFICINAS_OS.includes(os.office)) return 'Escolha a oficina.';
  const unit = texto(os.requester);
  if (unit.length < 2) return 'Informe o solicitante ou a unidade.';
  if (unit.length > 200) return 'Solicitante com mais de 200 caracteres.';
  if (texto(os.local).length > 200) return 'Local exato com mais de 200 caracteres.';
  const desc = texto(os.description);
  if (desc.length < 10) return 'Descreva o serviço (pelo menos 10 caracteres).';
  if (desc.length > 2000) return 'Descrição com mais de 2000 caracteres.';
  if (!diaValido(os.opened_on || '')) return 'Informe a data de abertura.';
  if (os.opened_on > hoje) return 'A data de abertura não pode ser futura.';
  if (os.opened_on < somarDias(hoje, -365)) return 'A data de abertura deve ser de no máximo um ano atrás.';
  if (os.emergency != null && !MOTIVOS_EMERGENCIA.includes(os.emergency)) return 'Escolha o motivo da emergência.';
  return null;
}

export function montarPayload(campos) {
  return {
    building_id: texto(campos.building_id), office: campos.office, requester: texto(campos.requester),
    local: texto(campos.local), description: texto(campos.description), opened_on: campos.opened_on,
    emergency: campos.emergencial ? campos.emergency || '' : null,
  };
}

const mensagem = error => String(error?.message ?? 'Falha ao gravar.').replace(/^SGM:\s*/, '');

export async function cadastrarOS(client, campaignId, os) {
  const { data, error } = await client.rpc('sgm_cadastrar_os', { p_campaign_id: campaignId, p_os: os });
  if (error) throw Error(mensagem(error));
  return data;
}

// V55.104 — destino da OS nova: OT aberta do mesmo prédio/oficina/equipe, ou Banco de OS com "OS nova".
export async function listarOtsParaOSNova(client, campaignId, osId) {
  const { data, error } = await client.rpc('sgm_os_nova_ots', { p_campaign_id: campaignId, p_os_id: osId });
  if (error) throw Error(mensagem(error));
  return Array.isArray(data) ? data : [];
}
export async function destinoOSNova(client, campaignId, osId, workOrderId, planejarPara) {
  const { data, error } = await client.rpc('sgm_os_nova_destino', { p_campaign_id: campaignId, p_os_id: osId,
    p_work_order_id: workOrderId || null, p_planejar_para: planejarPara || null });
  if (error) throw Error(mensagem(error));
  return data;
}

// V55.40 — prédios novos (Áreas de manutenção) que podem receber OS.
export async function listarEdificacoesNovas(client) {
  const { data, error } = await client.rpc('sgm_edificacoes_novas_os');
  if (error) throw Error(mensagem(error));
  return Array.isArray(data) ? data : [];
}

export async function listarOSCadastradas(client, campaignId) {
  const { data, error } = await client.rpc('sgm_listar_os_cadastradas', { p_campaign_id: campaignId });
  if (error) throw Error(mensagem(error));
  return Array.isArray(data) ? data : [];
}
