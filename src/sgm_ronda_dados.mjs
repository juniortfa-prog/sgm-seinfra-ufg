// SGM V55.46 — Ronda do técnico de manutenção: regras puras e chamadas ao banco.
// O banco confere tudo de novo (perfil, área do técnico, tema, campos obrigatórios).
import { mensagemDoBanco } from './sgm_operacao_ot.mjs';

export const SITUACOES = [
  { id: 'ok', rotulo: 'OK' },
  { id: 'reparado', rotulo: 'Reparado' },
  { id: 'abrir_os', rotulo: 'Abrir OS' },
  { id: 'risco', rotulo: 'Risco' },
  { id: 'na', rotulo: 'N/A' },
];
export const OFICINAS_RONDA = ['Elétrica', 'Hidráulica', 'Refrigeração', 'Serralheria', 'Alvenaria', 'Pintura/Gesso', 'Marcenaria', 'Vidraçaria'];
export const DIAS_EM_DIA = 30;

const texto = v => String(v ?? '').trim().replace(/\s+/g, ' ');
const DIA = 86400000;

// Situação do prédio para o tema escolhido: a ronda Completa vale para todos os temas.
export function situacaoPredio(predio, tema, agora = Date.now(), dias = DIAS_EM_DIA) {
  const u = predio?.ultimas ?? {};
  const datas = [u[tema], tema === 'completa' ? null : u.completa].filter(Boolean).map(d => Date.parse(d)).filter(Number.isFinite);
  if (!datas.length) return { tipo: 'nunca', texto: 'Nunca visitada', dias: null };
  const ultima = Math.max(...datas);
  const n = Math.max(0, Math.floor((agora - ultima) / DIA));
  if (n > dias) return { tipo: 'atrasada', texto: `Ronda há ${n} dias`, dias: n, ultima };
  return { tipo: 'em_dia', texto: n === 0 ? 'Em dia · hoje' : `Em dia · há ${n} dia${n > 1 ? 's' : ''}`, dias: n, ultima };
}

// Prédios na ordem de visita: nunca visitados, depois os mais atrasados, depois em dia.
export function ordenarPredios(predios, tema, agora = Date.now()) {
  const peso = s => (s.tipo === 'nunca' ? 0 : s.tipo === 'atrasada' ? 1 : 2);
  return [...(predios ?? [])].map(p => ({ ...p, situacao: situacaoPredio(p, tema, agora) }))
    .sort((a, b) => peso(a.situacao) - peso(b.situacao) || (b.situacao.dias ?? 0) - (a.situacao.dias ?? 0) || a.nome.localeCompare(b.nome, 'pt-BR'));
}

// Itens agrupados por ambiente, na ordem de percurso do checklist.
export function agruparItens(itens) {
  const grupos = new Map();
  for (const i of itens ?? []) {
    if (!grupos.has(i.ambiente)) grupos.set(i.ambiente, []);
    grupos.get(i.ambiente).push(i);
  }
  return [...grupos.entries()].map(([ambiente, lista]) => ({ ambiente, lista, marcados: lista.filter(i => i.marca).length }));
}

export function progresso(itens) {
  const total = (itens ?? []).length, marcados = (itens ?? []).filter(i => i.marca).length;
  return { total, marcados, faltam: total - marcados, completo: total > 0 && marcados === total };
}

// Mesmas regras do banco; devolve a primeira pendência ou null.
export function validarMarca(m) {
  if (!SITUACOES.some(s => s.id === m?.situacao)) return 'Marque OK, Reparado, Abrir OS, Risco ou N/A.';
  if (m.situacao === 'abrir_os' || m.situacao === 'risco') {
    if (!texto(m.local)) return 'Informe o local exato (sala ou ambiente).';
    if (texto(m.local).length > 200) return 'Local com mais de 200 caracteres.';
    const d = texto(m.descricao);
    if (d.length < 10) return 'Descreva o problema (pelo menos 10 caracteres).';
    if (d.length > 500) return 'Descrição com mais de 500 caracteres.';
    if (!OFICINAS_RONDA.includes(m.oficina)) return 'Escolha a oficina.';
  }
  if (m.situacao === 'reparado' && texto(m.feito).length > 300) return '"O que foi feito" com mais de 300 caracteres.';
  return null;
}

export function montarMarca(m) {
  const base = { situacao: m.situacao };
  if (m.situacao === 'reparado' && texto(m.feito)) base.feito = texto(m.feito);
  if (m.situacao === 'abrir_os' || m.situacao === 'risco') Object.assign(base, { local: texto(m.local), descricao: texto(m.descricao), oficina: m.oficina });
  return base;
}

export const dataHoraBr = iso => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
};

async function rpc(client, nome, args, padrao) {
  const r = await client.rpc(nome, args);
  if (r.error) throw mensagemDoBanco(r.error, padrao);
  return r.data;
}
export const inicioRonda = client => rpc(client, 'sgm_ronda_inicio', {}, 'Não foi possível carregar as rondas.');
export const iniciarRonda = (client, edificacao, tema, pavimento) =>
  rpc(client, 'sgm_ronda_iniciar', { p_edificacao: edificacao, p_tema: tema, p_pavimento: texto(pavimento) }, 'Não foi possível iniciar a ronda.');
export const abrirRonda = (client, ronda) => rpc(client, 'sgm_ronda_abrir', { p_ronda: ronda }, 'Não foi possível abrir a ronda.');
export const marcarItem = (client, ronda, item, marca) =>
  rpc(client, 'sgm_ronda_marcar', { p_ronda: ronda, p_item: item, p_marca: montarMarca(marca) }, 'Não foi possível salvar.');
export const restantesOk = (client, ronda) => rpc(client, 'sgm_ronda_restantes_ok', { p_ronda: ronda }, 'Não foi possível marcar os restantes.');
export const finalizarRonda = (client, ronda, obs) =>
  rpc(client, 'sgm_ronda_finalizar', { p_ronda: ronda, p_observacao: texto(obs) || null }, 'Não foi possível finalizar a ronda.');
export const cancelarRonda = (client, ronda) => rpc(client, 'sgm_ronda_cancelar', { p_ronda: ronda }, 'Não foi possível cancelar a ronda.');
export const minhasSolicitacoes = client => rpc(client, 'sgm_ronda_minhas_solicitacoes', {}, 'Não foi possível carregar as solicitações.');
