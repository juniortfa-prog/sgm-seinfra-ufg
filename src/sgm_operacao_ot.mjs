// SGM V55.15 — Operações da página operacional (nuvem), feitas pela página
// principal com a sessão do usuário. O banco confere perfil, escopo e revisão.
import { consultarProgramacao, consultarOtSemRoteiro, consultarBancoOS } from './sgm_programacao_adapter.mjs';
import { montarVisoesProgramacao } from './sgm_visoes_programacao.mjs';
import { consultarAlvosExecucaoLocal } from './sgm_consulta_alvos_execucao_local.mjs';
import { registrarLoteOSLocal } from './sgm_baixa_os_local.mjs';
import { transicionarOTLocal } from './sgm_fluxo_institucional_local.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const texto = (x, max) => typeof x === 'string' && x.trim().length > 0 && x.trim().length <= max;
const diaUtil = iso => { const [y, m, d] = iso.split('-').map(Number); const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return w !== 0 && w !== 6; };

// Mensagem do banco ("SGM: ...") vira frase para o usuário; demais erros, texto padrão.
export function mensagemDoBanco(error, padrao) {
  const bruto = String(error?.message ?? '');
  const erro = Error(/^SGM: /.test(bruto)
    ? bruto.replace(/^SGM: /, '').replace(/^./, c => c.toUpperCase()).replace(/\.?$/, '.')
    : padrao);
  if (error?.code === '40001') erro.code = 'SGM_CONFLITO_REVISAO';
  return erro;
}

// Janela de execução: atendimentos valem do dia programado até 30 dias depois e
// nunca no futuro. Desde a V55.21 o banco também aceita baixa ANTECIPADA (data real,
// antes do dia programado) quando a campanha tem liberação antecipada. Por isso a
// consulta cobre hoje-30..hoje e, em outra chamada, os roteiros aprovados dos próximos
// 30 dias (limite de 31 dias por chamada na RPC).
export function janelaExecucao(hoje) {
  if (!DIA.test(hoje ?? '')) throw Error('Data atual inválida.');
  const d = new Date(hoje + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 30);
  return { from: d.toISOString().slice(0, 10), to: hoje };
}

export function janelaAntecipada(hoje) {
  if (!DIA.test(hoje ?? '')) throw Error('Data atual inválida.');
  const a = new Date(hoje + 'T00:00:00Z'), b = new Date(hoje + 'T00:00:00Z');
  a.setUTCDate(a.getUTCDate() + 1); b.setUTCDate(b.getUTCDate() + 30);
  return { from: a.toISOString().slice(0, 10), to: b.toISOString().slice(0, 10) };
}

// V55.48 — "Ver como": mesma regra de escopo do banco (par equipe + oficina liberado).
export function dentroDoEscopo(scopes) {
  const ok = new Set((scopes ?? []).map(s => `${s.team}|${s.office}`));
  return (team, office) => ok.has(`${team}|${office}`);
}
export function filtrarProgramacao(payload, ok) {
  const routes = payload.routes.filter(r => ok(r.team, r.office));
  return { ...payload, routes, route_count: routes.length, item_count: routes.reduce((n, r) => n + r.items.length, 0) };
}

// V55.83: consulta de ranking oficial à auditoria persistida, sem gravação.
export async function consultarRankingAuditado(client,campaignId){
  const {data,error}=await client.rpc('sgm_ranking_encerramentos',{p_campaign_id:campaignId});
  if(error) return {registros:[],erro:'Ranking auditado temporariamente indisponível.'};
  return {registros:Array.isArray(data)?data:[],erro:''};
}

// Indicadores globais: leitura única não filtrada por equipe, oficina ou perfil.
// Diferentemente de programação/execução, NÃO concede acesso para alterar OS/OT.
export async function consultarResultadosGlobais(client,campaignId,from,to) {
  const {data,error}=await client.rpc('sgm_resultados_globais',{
    p_campaign_id:campaignId,p_from:from,p_to:to
  });
  if(error) throw mensagemDoBanco(error,'Não foi possível consultar os resultados globais.');
  if(!data || data.campaign_id!==campaignId || !Array.isArray(data.items) ||
     ![data.route_total,data.ot_total,data.sem_roteiro_total].every(n=>Number.isSafeInteger(n)&&n>=0)) {
    throw Error('SGM: resultados globais inconsistentes.');
  }
  const ids=new Set();
  for(const item of data.items) {
    if(!item || typeof item.os_id!=='string' || !item.os_id.trim() || ids.has(item.os_id) ||
      !['concluida','nao_executada'].includes(item.status) ||
      (item.dia!=null && !DIA.test(item.dia))) {
      throw Error('SGM: situação global de OS inválida.');
    }
    ids.add(item.os_id);
  }
  return data;
}

// escopo (opcional, V55.48): escopos da pessoa vista no "Ver como"; sem ele, tudo o que o banco devolveu.
// V55.110 — relatório da última geração automática da semana e capacidade (frentes) por equipe/oficina.
// Sem a migração aplicada (ou sem perfil), devolve null e a tela segue sem o painel.
export async function consultarGeracaoSemana(client, campaignId) {
  try {
    const { data, error } = await client.rpc('sgm_geracao_semana_ultima', { p_campaign_id: campaignId });
    if (error || !data || typeof data !== 'object' || !Array.isArray(data.capacidade)) return null;
    return data;
  } catch { return null; }
}
export async function salvarCapacidade(client, campaignId, { team, office, frentes }) {
  if (!UUID.test(campaignId ?? '') || !['Equipe 1', 'Equipe 2'].includes(team) || typeof office !== 'string' || !office.trim() ||
      !Number.isSafeInteger(frentes) || frentes < 0 || frentes > 30) throw Error('Capacidade inválida (0 a 30 frentes).');
  const { data, error } = await client.rpc('sgm_capacidade_salvar', { p_campaign_id: campaignId, p_team: team, p_office: office, p_frentes: frentes });
  if (error) throw mensagemDoBanco(error, 'Não foi possível salvar a capacidade.');
  return data;
}

export async function carregarOperacao(client, campaignId, from, to, hoje, escopo = null) {
  const janela = janelaExecucao(hoje), futura = janelaAntecipada(hoje);
  const [programacao, semRoteiro, passado, adiante, encerradas, bancoOS, ranking, resultadosGlobais, geracaoSemana] = await Promise.all([
    consultarProgramacao(client, campaignId, from, to),
    consultarOtSemRoteiro(client, campaignId),
    consultarAlvosExecucaoLocal(client, campaignId, janela.from, janela.to),
    consultarAlvosExecucaoLocal(client, campaignId, futura.from, futura.to),
    listarOsEncerradas(client, campaignId),
    consultarBancoOS(client, campaignId),
    consultarRankingAuditado(client, campaignId),
    consultarResultadosGlobais(client, campaignId, from, to),
    consultarGeracaoSemana(client, campaignId),
  ]);
  const vistos = new Set(passado.map(e => `${e.work_order_id}|${e.os_id}`));
  const execucao = [...passado, ...adiante.filter(e => !vistos.has(`${e.work_order_id}|${e.os_id}`))];
  if (!escopo) return { programacao: montarVisoesProgramacao(programacao), semRoteiro, execucao, hoje, encerradas, bancoOS, ranking, resultadosGlobais, geracaoSemana };
  const ok = dentroDoEscopo(escopo);
  return { programacao: montarVisoesProgramacao(filtrarProgramacao(programacao, ok)), semRoteiro: semRoteiro.filter(i => ok(i.team, i.office)),
    execucao: execucao.filter(e => ok(e.team, e.office)), hoje, encerradas, bancoOS, ranking, resultadosGlobais, geracaoSemana };
}

// Lote de OS de uma OT (Concluída, Impedida, Não localizada, Cancelamento
// solicitado) pela barra nativa da OT. Concluída dá baixa definitiva na OS.
export async function registrarLoteOS(client, campaignId, lote, hoje) {
  if (!UUID.test(campaignId ?? '') || !lote) throw Error('Pedido de lote inválido.');
  const dia = lote.day || hoje;
  if (!DIA.test(dia) || dia > hoje) throw Error('A data do registro não pode ser futura.');
  return registrarLoteOSLocal(client, { ...lote, day: dia, campaignId });
}

// V55.50 — conclui várias OT de uma vez (todas as OS abertas de cada OT). O banco confere perfil e escopo.
export async function concluirOts(client, campaignId, ids, dia, responsavel, hoje) {
  const lista = [...new Set(Array.isArray(ids) ? ids : [])];
  if (!UUID.test(campaignId ?? '') || !lista.length || lista.length > 200 || !lista.every(id => UUID.test(String(id)))) throw Error('Selecione de 1 a 200 OT.');
  if (!DIA.test(dia ?? '') || dia > hoje) throw Error('A data da conclusão não pode ser futura.');
  const resp = String(responsavel ?? '').trim().slice(0, 200);
  const { data, error } = await client.rpc('sgm_concluir_ots', { p_campaign_id: campaignId, p_work_orders: lista, p_work_day: dia, p_responsible: resp || null, p_note: null });
  if (error) throw mensagemDoBanco(error, 'Não foi possível concluir as OT.');
  return data;
}

// V55.97 — Finalizar OT: concluir só as OS escolhidas e (opcional) devolver as outras ao Banco de OS.
// V55.105 — divide uma OT grande (refrigeração: até 8 h por frente/dia). O banco confere perfil e revisão.
export async function dividirOt(client, campaignId, { workOrderId, expectedRevision, lotes }) {
  if (!UUID.test(campaignId ?? '') || !UUID.test(String(workOrderId ?? ''))) throw Error('OT inválida.');
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw Error('Revisão da OT inválida; atualize a tela.');
  if (!Array.isArray(lotes) || !lotes.length || lotes.length > 30 ||
      lotes.some(l => !Array.isArray(l) || !l.length || l.length > 100 || l.some(id => typeof id !== 'string' || !id.trim())))
    throw Error('Divisão inválida.');
  const { data, error } = await client.rpc('sgm_dividir_ot', { p_campaign_id: campaignId, p_work_order_id: workOrderId,
    p_expected_revision: expectedRevision, p_lotes: lotes });
  if (error) throw mensagemDoBanco(error, 'Não foi possível dividir a OT.');
  return data;
}

export async function concluirOsDaOt(client, campaignId, { ot, os, dia, responsavel, devolver }, hoje) {
  const lista = [...new Set(Array.isArray(os) ? os.map(String) : [])].filter(Boolean);
  if (!UUID.test(campaignId ?? '') || !UUID.test(String(ot ?? ''))) throw Error('OT inválida.');
  if (!lista.length || lista.length > 500) throw Error('Marque ao menos uma OS para concluir.');
  if (!DIA.test(dia ?? '') || dia > hoje) throw Error('A data da conclusão não pode ser futura.');
  const resp = String(responsavel ?? '').trim().slice(0, 200);
  const { data, error } = await client.rpc('sgm_concluir_os_da_ot', { p_campaign_id: campaignId, p_work_order_id: ot,
    p_os_ids: lista, p_work_day: dia, p_responsible: resp || null, p_devolver: devolver === true });
  if (error) throw mensagemDoBanco(error, 'Não foi possível concluir as OS.');
  return data;
}

// V55.53 — OS encerradas pela ficha (lista; sem a migration ainda aplicada, segue sem elas).
export async function listarOsEncerradas(client, campaignId) {
  try {
    const { data, error } = await client.rpc('sgm_listar_os_encerradas', { p_campaign_id: campaignId });
    return !error && Array.isArray(data) ? data : [];
  } catch { return []; }
}
export async function encerrarOsFicha(client, campaignId, { osId, tipo, motivo, dia }, hoje) {
  if (!UUID.test(campaignId ?? '') || typeof osId !== 'string' || !osId.trim() || osId.length > 120) throw Error('OS inválida.');
  if (!['executada', 'sem_execucao'].includes(tipo)) throw Error('Escolha como a OS foi encerrada.');
  const m = String(motivo ?? '').trim();
  if (m.length < 5 || m.length > 500) throw Error('Escreva o motivo (de 5 a 500 caracteres).');
  if (!DIA.test(dia ?? '') || dia > hoje) throw Error('A data não pode ser futura.');
  const { data, error } = await client.rpc('sgm_encerrar_os_ficha', { p_campaign_id: campaignId, p_os_id: osId, p_tipo: tipo, p_motivo: m, p_dia: dia });
  if (error) throw mensagemDoBanco(error, 'Não foi possível encerrar a OS.');
  return data;
}
export async function reabrirOsFicha(client, campaignId, { osId, motivo }) {
  const m = String(motivo ?? '').trim();
  if (!UUID.test(campaignId ?? '') || typeof osId !== 'string' || !osId.trim()) throw Error('OS inválida.');
  if (m.length < 5 || m.length > 500) throw Error('Escreva o motivo (de 5 a 500 caracteres).');
  const { data, error } = await client.rpc('sgm_reabrir_os_ficha', { p_campaign_id: campaignId, p_os_id: osId, p_motivo: m });
  if (error) throw mensagemDoBanco(error, 'Não foi possível reabrir a OS.');
  return data;
}

// V55.82 — reversão administrativa autenticada (gestor, revisão e auditoria no PostgreSQL).
export async function reabrirFinalizada(client, campaignId, { entity, id, motivo, revision, requestId }) {
  const m=String(motivo??'').trim();
  if(!UUID.test(campaignId??'') || !['OS','OT'].includes(entity) || typeof id!=='string' ||
     id.length<1 || id.length>120 || (entity==='OT'&&!UUID.test(id)) ||
     m.length<5 || m.length>500 || !Number.isSafeInteger(revision) || revision<1 ||
     !UUID.test(requestId??'')) throw Error('Dados da reabertura inválidos.');
  const {data,error}=await client.rpc('sgm_reabrir_finalizada',{
    p_campaign_id:campaignId,p_entity:entity,p_entity_id:id,p_motivo:m,
    p_expected_revision:revision,p_request_id:requestId
  });
  if(error)throw mensagemDoBanco(error,'Não foi possível reabrir o registro.');
  return data;
}

export async function transicionarOT(client, campaignId, transicao) {
  return transicionarOTLocal(client, campaignId, transicao);
}

export function conferirPropostas(propostas) {
  if (!Array.isArray(propostas) || propostas.length < 1 || propostas.length > 300) {
    throw Error('Informe de 1 a 300 OT por lote.');
  }
  const vistas = new Set();
  return propostas.map(p => {
    if (!p || !['Equipe 1', 'Equipe 2'].includes(p.team) || !texto(p.office, 100) ||
        !texto(p.location_label, 240) || !texto(p.title, 240) ||
        !Array.isArray(p.os_ids) || p.os_ids.length < 1 || p.os_ids.length > 100 ||
        (p.planned_for != null && (!DIA.test(p.planned_for) || !diaUtil(p.planned_for)))) {
      throw Error('Proposta de OT inválida. Recarregue a página e tente de novo.');
    }
    for (const id of p.os_ids) {
      if (!texto(id, 80) || vistas.has(id)) throw Error('A mesma OS aparece em mais de uma OT.');
      vistas.add(id);
    }
    return { team: p.team, office: p.office.trim(), location_label: p.location_label.trim(),
      title: p.title.trim(), os_ids: [...p.os_ids], ...(p.planned_for ? { planned_for: p.planned_for } : {}) };
  });
}

export async function gerarOtsLote(client, campaignId, propostas) {
  if (!client || typeof client.rpc !== 'function' || !UUID.test(campaignId ?? '')) throw Error('Sessão inválida.');
  const lote = conferirPropostas(propostas);
  const { data, error } = await client.rpc('sgm_gerar_ots_lote', { p_campaign_id: campaignId, p_proposals: lote });
  if (error) throw mensagemDoBanco(error, 'O banco recusou a geração das OT. Nada foi gravado.');
  if (data?.campaign_id !== campaignId || data?.created !== lote.length || !Array.isArray(data?.items)) {
    throw Error('Resposta inesperada do banco. Recarregue a página para conferir.');
  }
  return data;
}

export async function moverOtParaDia(client, campaignId, movimento) {
  const { workOrderId, date, expectedRevision } = movimento ?? {};
  if (!client || typeof client.rpc !== 'function' || !UUID.test(campaignId ?? '') ||
      !UUID.test(workOrderId ?? '') || !DIA.test(date ?? '') ||
      !Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
    throw Error('Movimentação de OT inválida.');
  }
  if (!diaUtil(date)) throw Error('Sábado e domingo não são dias de programação.');
  const { data, error } = await client.rpc('sgm_mover_ot_para_dia', {
    p_campaign_id: campaignId, p_work_order_id: workOrderId,
    p_planned_for: date, p_expected_revision: expectedRevision,
  });
  if (error) throw mensagemDoBanco(error, 'O banco recusou a movimentação.');
  if (data?.work_order_id !== workOrderId || data?.planned_for !== date || !UUID.test(data?.route_id ?? '')) {
    throw Error('Resposta inesperada do banco. Recarregue a página para conferir.');
  }
  return data;
}

// Desfaz OT que ainda não começou (somente gestor). A OT fica "cancelada" no
// banco, sai do roteiro e libera as OS. O servidor recusa o pedido inteiro se
// alguma OT tiver atendimento, conferência ou estiver em roteiro aprovado.
export async function desfazerOts(client, campaignId, itens, motivo) {
  const reason = String(motivo ?? '').trim();
  if (!client || typeof client.rpc !== 'function' || !UUID.test(campaignId ?? '') ||
      !Array.isArray(itens) || itens.length < 1 || itens.length > 300 ||
      itens.some(i => !UUID.test(i?.work_order_id ?? '') || !Number.isSafeInteger(i?.revision) || i.revision < 1) ||
      new Set(itens.map(i => i.work_order_id)).size !== itens.length) {
    throw Error('Pedido para desfazer OT inválido.');
  }
  if (reason.length < 10 || reason.length > 500) throw Error('Informe o motivo (10 a 500 caracteres).');
  const { data, error } = await client.rpc('sgm_desfazer_ots', {
    p_campaign_id: campaignId,
    p_items: itens.map(i => ({ work_order_id: i.work_order_id, revision: i.revision })),
    p_reason: reason,
  });
  if (error) throw mensagemDoBanco(error, 'O banco recusou o pedido. Nada foi desfeito.');
  if (data?.campaign_id !== campaignId || data?.cancelled !== itens.length) {
    throw Error('Resposta inesperada do banco. Recarregue a página para conferir.');
  }
  return data;
}

export async function reabrirRoteiro(client, campaignId, pedido) {
  const { routeId, expectedRevision } = pedido ?? {};
  const reason = String(pedido?.reason ?? '').trim();
  if (!client || typeof client.rpc !== 'function' || !UUID.test(campaignId ?? '') ||
      !UUID.test(routeId ?? '') || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
    throw Error('Pedido de reabertura inválido.');
  }
  if (reason.length < 10 || reason.length > 500) throw Error('Informe a justificativa da reabertura (10 a 500 caracteres).');
  const { data, error } = await client.rpc('sgm_reabrir_roteiro', {
    p_campaign_id: campaignId, p_route_id: routeId, p_expected_revision: expectedRevision, p_reason: reason,
  });
  if (error) throw mensagemDoBanco(error, 'O banco recusou a reabertura.');
  if (data?.route_id !== routeId || data?.review !== 'revisar') throw Error('Resposta inesperada do banco. Recarregue a página.');
  return data;
}

// Período consultado: da segunda-feira da semana do início do serviço (ou de
// hoje, se o início não estiver definido) até 90 dias depois (limite da RPC).
export function periodoOperacao(inicio, hoje) {
  const base = DIA.test(inicio ?? '') ? inicio : hoje;
  const d = new Date(base + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const from = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + 90);
  return { from, to: d.toISOString().slice(0, 10) };
}

/** Vincula OS ainda não vinculadas a uma OT existente; RPC valida grupo, estado e revisão. */
export async function vincularOsOtExistente(client, campaignId, { workOrderId, osIds, expectedRevision }) {
  const ids = [...new Set(Array.isArray(osIds) ? osIds : [])];
  if (!UUID.test(campaignId ?? '') || !UUID.test(workOrderId ?? '') ||
      !Number.isSafeInteger(expectedRevision) || expectedRevision < 1 ||
      ids.length < 1 || ids.length > 100 || ids.length !== (osIds || []).length ||
      !ids.every(x => typeof x === 'string' && x.trim().length > 0 && x.length <= 80)) {
    throw Error('Seleção de OS ou revisão da OT inválida.');
  }
  const { data, error } = await client.rpc('sgm_vincular_os_ot_existente', {
    p_campaign_id: campaignId, p_work_order_id: workOrderId,
    p_os_ids: ids, p_expected_revision: expectedRevision,
  });
  if (error) throw mensagemDoBanco(error, 'Não foi possível vincular as OS à OT existente.');
  return data;
}
