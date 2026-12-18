// SGM V55.22 — Tela de campo (Colaborador): regras puras e chamadas ao banco.
import { mensagemDoBanco } from './sgm_operacao_ot.mjs';

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOMES = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const utc = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const iso = d => d.toISOString().slice(0, 10);
const somar = (dia, n) => { const d = utc(dia); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

export const nomeDia = dia => `${NOMES[utc(dia).getUTCDay()]}, ${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
export const hojeLocal = (agora = new Date()) =>
  `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;

// Semana exibida: segunda a sexta da semana atual; no sábado e domingo, a próxima.
export function semanaDe(hoje) {
  if (!DIA.test(hoje ?? '')) throw Error('Data inválida.');
  const w = utc(hoje).getUTCDay();
  const segunda = w === 6 ? somar(hoje, 2) : w === 0 ? somar(hoje, 1) : somar(hoje, 1 - w);
  return { from: segunda, to: somar(segunda, 4) };
}

// V55.104: a lista carrega da segunda-feira da semana até 8 semanas à frente (aba "Todas").
export function periodoCampo(hoje) {
  const { from } = semanaDe(hoje);
  return { from, to: somar(from, 55) };
}

export const rotuloOT = id => /^[0-9a-f]{8}-/i.test(id ?? '') ? `OT-${id.slice(0, 8).toUpperCase()}` : '';
// "Sem nota" é termo da Matriz GUT; no campo vira "Prioridade a definir".
export function textoPrioridade(i) {
  const semNota = !i.priority || /sem nota|triagem/i.test(i.priority) || i.gut == null;
  return semNota ? 'Prioridade a definir' : `${i.priority} · GUT ${i.gut}`;
}
const SIGLAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

// Monta a visão: filtra equipe/oficina, separa pendentes de conferência, agrupa por dia e local.
export function montarVisao(items, { modo = 'hoje', hoje, equipe = '', oficina = '', semana = null, dia = null }) {
  const alvo = dia || hoje;   // dia escolhido no resumo da semana (padrão: hoje)
  const daVez = (items ?? []).filter(i => (!equipe || i.team === equipe) && (!oficina || i.office === oficina));
  const locaisHoje = new Set(daVez.filter(i => i.day === hoje).map(i => i.location));
  const escolhidos = modo === 'hoje' ? daVez.filter(i => i.day === alvo)
    : modo === 'semana' && semana ? daVez.filter(i => i.day >= semana.from && i.day <= semana.to) : daVez;
  const aguardando = escolhidos.filter(i => i.pending);
  const abertas = escolhidos.filter(i => !i.pending);
  const dias = new Map();
  for (const i of abertas) {
    if (!dias.has(i.day)) dias.set(i.day, new Map());
    const locais = dias.get(i.day);
    if (!locais.has(i.location)) locais.set(i.location, []);
    locais.get(i.location).push({ ...i, mesmoLocalHoje: i.day !== hoje && locaisHoje.has(i.location), atrasada: i.day < hoje });
  }
  // Resumo da semana (sempre segunda a sexta), com o que falta fazer em cada dia.
  const abertasSemana = daVez.filter(i => !i.pending);
  const resumo = (semana ? (() => { const out = []; for (let d = semana.from; d <= semana.to; d = somar(d, 1)) out.push(d); return out; })() : [])
    .map(d => ({ dia: d, sigla: SIGLAS[utc(d).getUTCDay()], num: d.slice(8, 10), n: abertasSemana.filter(i => i.day === d).length, hoje: d === hoje, sel: modo === 'hoje' && d === alvo }));
  return {
    resumo,
    alvo,
    impedidas: abertas.filter(i => i.os_state === 'nao_executada').length,
    total: abertas.length,
    aguardando,
    dias: [...dias.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dia, locais]) => ({
      dia, nome: nomeDia(dia), hoje: dia === hoje, atrasado: dia < hoje,
      locais: [...locais.entries()].map(([local, os]) => ({ local, os, mesmoLocalHoje: os.some(o => o.mesmoLocalHoje),
        ots: [...new Set(os.map(o => rotuloOT(o.work_order_id)).filter(Boolean))] })),
    })),
  };
}

export async function listarCampo(client, campaignCode, periodo) {
  if (!DIA.test(periodo?.from ?? '') || !DIA.test(periodo?.to ?? '')) throw Error('Período inválido.');
  const r = await client.rpc('sgm_campo_listar', { p_campaign_code: campaignCode, p_from: periodo.from, p_to: periodo.to });
  if (r.error) throw mensagemDoBanco(r.error, 'Não foi possível carregar as OS.');
  const d = r.data ?? {};
  if (!Array.isArray(d.items) || !Array.isArray(d.scopes)) throw Error('Resposta inesperada do banco.');
  return d;
}

export async function relatarCampo(client, campaignCode, { workOrderId, osId, tipo, motivo }) {
  if (!UUID.test(workOrderId ?? '') || !String(osId ?? '').trim()) throw Error('OS inválida.');
  if (!['executada', 'nao_executada'].includes(tipo)) throw Error('Escolha Executei ou Não consegui.');
  const nota = String(motivo ?? '').trim();
  if (tipo === 'nao_executada' && nota.length < 3) throw Error('Escreva o motivo (por exemplo: sem acesso, falta de material).');
  if (nota.length > 500) throw Error('O motivo pode ter até 500 caracteres.');
  const r = await client.rpc('sgm_campo_relatar', { p_campaign_code: campaignCode, p_work_order_id: workOrderId,
    p_os_id: osId, p_kind: tipo, p_note: nota || null });
  if (r.error) throw mensagemDoBanco(r.error, 'Não foi possível registrar.');
  return r.data;
}

// Conferência (encarregado, supervisor, gestor) — usada na /operacao/.
export async function listarConferencia(client, campaignId) {
  if (!UUID.test(campaignId ?? '')) throw Error('Campanha inválida.');
  const r = await client.rpc('sgm_conferencia_campo', { p_campaign_id: campaignId });
  if (r.error) throw mensagemDoBanco(r.error, 'Não foi possível carregar a conferência de campo.');
  return Array.isArray(r.data) ? r.data : [];
}

export async function conferirRelato(client, campaignId, reportId, decisao, obs) {
  if (!UUID.test(campaignId ?? '') || !UUID.test(reportId ?? '')) throw Error('Relato inválido.');
  if (!['confirmar', 'devolver'].includes(decisao)) throw Error('Decisão inválida.');
  const nota = String(obs ?? '').trim();
  if (decisao === 'devolver' && nota.length < 5) throw Error('Escreva o motivo da devolução (mínimo 5 caracteres).');
  const r = await client.rpc('sgm_conferir_relato', { p_campaign_id: campaignId, p_report_id: reportId, p_decision: decisao, p_note: nota || null });
  if (r.error) throw mensagemDoBanco(r.error, 'Não foi possível gravar a conferência.');
  return r.data;
}
