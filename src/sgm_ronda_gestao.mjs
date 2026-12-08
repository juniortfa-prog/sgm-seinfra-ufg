// SGM V55.46 — Execução → Rondas (gestor e supervisor): solicitações da ronda e situação das áreas.
// A interface (iframe isolado) só pede; aqui cada pedido vira RPC com a sessão do usuário.
import { mensagemDoBanco } from './sgm_operacao_ot.mjs';

export const PERFIS_RONDA_GESTAO = ['gestor', 'supervisor'];
export const OFICINAS_OS = ['Elétrica', 'Hidráulica', 'Refrigeração', 'Serralheria', 'Marcenaria', 'Alvenaria', 'Pintura/Gesso', 'Vidraçaria'];
export const MOTIVOS_EMERGENCIA = [
  'Energia elétrica / risco elétrico', 'Iluminação de circulação', 'Sanitário sem condições de uso',
  'Bebedouro sem funcionamento', 'Vazamento / alagamento', 'Esgoto obstruído / retorno',
  'Forro com risco de queda', 'Risco à segurança — vistoria imediata',
];

// Motivo de emergência sugerido para a OS, pelo item e pela oficina da solicitação.
export function emergenciaSugerida(s) {
  if (s?.prioridade !== 'Emergencial') return '';
  const t = `${s.item ?? ''} ${s.ambiente ?? ''}`.toLowerCase();
  if (/esgoto|ralo/.test(t)) return 'Esgoto obstruído / retorno';
  if (/bebedouro/.test(t)) return 'Bebedouro sem funcionamento';
  if (/forro/.test(t)) return 'Forro com risco de queda';
  if (/ilumina/.test(t)) return 'Iluminação de circulação';
  if (s.oficina === 'Elétrica') return 'Energia elétrica / risco elétrico';
  if (s.oficina === 'Hidráulica') return /sanit|bacia|descarga|mict/.test(t) ? 'Sanitário sem condições de uso' : 'Vazamento / alagamento';
  return 'Risco à segurança — vistoria imediata';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEMAS = ['qualquer', 'completa', 'eletrica', 'hidraulica', 'cobertura', 'civil', 'serralheria', 'refrigeracao'];

async function rpc(client, nome, args, padrao) {
  const r = await client.rpc(nome, args);
  if (r.error) throw mensagemDoBanco(r.error, padrao);
  return r.data;
}

export async function carregarRondas(client, { tema = 'qualquer', dias = 30 } = {}) {
  const t = TEMAS.includes(tema) ? tema : 'qualquer';
  const d = Number.isInteger(dias) && dias > 0 && dias <= 365 ? dias : 30;
  const [solicitacoes, painel] = await Promise.all([
    rpc(client, 'sgm_ronda_solicitacoes', { p_situacao: null }, 'Não foi possível carregar as solicitações.'),
    rpc(client, 'sgm_ronda_painel', { p_tema: t === 'qualquer' ? null : t, p_dias: d }, 'Não foi possível carregar o painel.'),
  ]);
  return { solicitacoes: (solicitacoes ?? []).map(s => ({ ...s, emergencia_sugerida: emergenciaSugerida(s) })), painel, oficinas: OFICINAS_OS, motivos: MOTIVOS_EMERGENCIA };
}

// Pedido da interface → resposta para SGM_OP_RONDA_DADOS.
export async function executarRonda(client, campaignId, m) {
  const filtro = { tema: m?.tema, dias: Number(m?.dias) };
  const resposta = {};
  try {
    if (m?.acao === 'decidir') {
      if (!UUID.test(campaignId ?? '') || !Number.isInteger(m.id)) throw Error('Solicitação inválida.');
      if (m.decisao === 'descartar') {
        const motivo = String(m.motivo ?? '').trim();
        if (motivo.length < 10) throw Error('Escreva o motivo do descarte (mínimo 10 caracteres).');
        await rpc(client, 'sgm_ronda_decidir_solicitacao', { p_campaign_id: campaignId, p_id: m.id, p_decisao: { acao: 'descartar', motivo } }, 'Não foi possível descartar.');
        resposta.mensagem = 'Solicitação descartada.';
      } else if (m.decisao === 'criar_os') {
        if (m.oficina && !OFICINAS_OS.includes(m.oficina)) throw Error('Oficina inválida.');
        if (m.emergencia && !MOTIVOS_EMERGENCIA.includes(m.emergencia)) throw Error('Motivo de emergência inválido.');
        const r = await rpc(client, 'sgm_ronda_decidir_solicitacao', { p_campaign_id: campaignId, p_id: m.id,
          p_decisao: { acao: 'criar_os', oficina: m.oficina || null, emergencia: m.emergencia || null } }, 'Não foi possível criar a OS.');
        resposta.os = r;
        resposta.mensagem = `OS ${r.os_id} criada (${r.team}${r.hierarchy === 'H2' ? ' · emergência' : ''}). Clique em ↻ para ela aparecer na programação.`;
      } else throw Error('Pedido inválido.');
    } else if (m?.acao !== 'carregar') throw Error('Pedido inválido.');
    resposta.dados = await carregarRondas(client, filtro);
  } catch (e) { resposta.erro = String(e?.message ?? 'Falha ao gravar.'); }
  return resposta;
}
