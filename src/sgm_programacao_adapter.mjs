// SGM V55.7 | Etapa 3D.3 | Contrato para leitura autenticada da programação.
// Módulo independente: NÃO conecta automaticamente a interface legada.
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const nonempty = (x) => typeof x === 'string' && x.trim().length > 0;

function osIdsValidos(lista, total) {
  return Array.isArray(lista) && lista.length === total && lista.every(nonempty) &&
    new Set(lista).size === lista.length;
}

export function validarProgramacao(payload) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.routes)
    || !Number.isInteger(payload.route_count) || !Number.isInteger(payload.item_count)
    || !nonempty(payload.campaign_id)
    || !datePattern.test(payload.from ?? '') || !datePattern.test(payload.to ?? '')
    || payload.from > payload.to || payload.route_count !== payload.routes.length) {
    throw Error('SGM: resposta da programação inválida');
  }
  const routes = new Set();
  const cards = new Set();
  let counted = 0;
  for (const route of payload.routes) {
    if (!route || !nonempty(route.id) || routes.has(route.id)
      || !datePattern.test(route.planned_for ?? '')
      || route.planned_for < payload.from || route.planned_for > payload.to
      || !nonempty(route.team) || !nonempty(route.office)
      || !['rascunho', 'revisar', 'aprovado'].includes(route.review)
      || !positive(route.revision) || !Array.isArray(route.items)) {
      throw Error('SGM: roteiro inválido ou duplicado');
    }
    routes.add(route.id);
    let previous = 0;
    for (const item of route.items) {
      if (!item || !nonempty(item.work_order_id) || cards.has(item.work_order_id)
        || !positive(item.sequence) || item.sequence <= previous
        || !nonempty(item.title) || !nonempty(item.location_label)
        || !nonempty(item.team) || !nonempty(item.office)
        || item.team !== route.team || item.office !== route.office
        || !positive(item.revision) || !Number.isSafeInteger(item.os_count) || item.os_count < 0 // V55.107: OT vazia não bloqueia o login
        || !['rascunho', 'programada', 'em_execucao', 'concluida', 'cancelada'].includes(item.state)) {
        throw Error('SGM: OT duplicada ou dado de programação inconsistente');
      }
      // V55.14: vínculo oficial OT -> OS (quando a consulta o informa).
      if ('os_ids' in item && !osIdsValidos(item.os_ids, item.os_count)) {
        throw Error('SGM: vínculo de OS da OT inválido');
      }
      previous = item.sequence;
      cards.add(item.work_order_id);
      counted++;
    }
  }
  if (counted !== payload.item_count) throw Error('SGM: quantidade de OT divergente');
  return payload;
}

export async function consultarProgramacao(client, campaignId, from, to) {
  if (!client || typeof client.rpc !== 'function'
      || !nonempty(campaignId) || !datePattern.test(from ?? '')
      || !datePattern.test(to ?? '') || from > to) {
    throw Error('SGM: parâmetros de consulta inválidos');
  }
  const { data, error } = await client.rpc('sgm_consultar_programacao', {
    p_campaign_id: campaignId, p_from: from, p_to: to,
  });
  if (error) throw Error('SGM: consulta de programação recusada; verifique acesso e sessão');
  if (data?.campaign_id !== campaignId || data?.from !== from || data?.to !== to) {
    throw Error('SGM: a programação retornada não corresponde à solicitação');
  }
  return validarProgramacao(data);
}

// V55.14: OT criadas e ainda sem roteiro (coluna "A programar"), por escopo.
export function validarOtSemRoteiro(payload, campaignId) {
  if (!payload || payload.campaign_id !== campaignId || !Array.isArray(payload.items) ||
      payload.count !== payload.items.length) {
    throw Error('SGM: resposta de OT sem roteiro inválida');
  }
  const vistos = new Set();
  for (const item of payload.items) {
    if (!item || !nonempty(item.work_order_id) || vistos.has(item.work_order_id) ||
        !nonempty(item.title) || !nonempty(item.location_label) ||
        !nonempty(item.team) || !nonempty(item.office) || !positive(item.revision) ||
        !['rascunho', 'programada', 'em_execucao'].includes(item.state) ||
        !Array.isArray(item.os_ids) || !item.os_ids.length ||
        !osIdsValidos(item.os_ids, item.os_ids.length)) {
      throw Error('SGM: OT sem roteiro inconsistente');
    }
    vistos.add(item.work_order_id);
  }
  return payload.items;
}

export async function consultarOtSemRoteiro(client, campaignId) {
  if (!client || typeof client.rpc !== 'function' || !nonempty(campaignId)) {
    throw Error('SGM: parâmetros de consulta inválidos');
  }
  const { data, error } = await client.rpc('sgm_consultar_ot_sem_roteiro', { p_campaign_id: campaignId });
  if (error) throw Error('SGM: consulta de OT sem roteiro recusada; verifique acesso e sessão');
  return validarOtSemRoteiro(data, campaignId);
}


// Banco de OS: demandas ainda abertas, com vínculo atual de OT e situação operacional.
export function validarBancoOS(payload, campaignId) {
  if (!payload || payload.campaign_id !== campaignId || !Array.isArray(payload.items) ||
      payload.count !== payload.items.length) {
    throw Error('SGM: resposta do Banco de OS inválida');
  }
  const vistos = new Set();
  for (const item of payload.items) {
    const historico = item?.schedule_history;
    if (!item || !nonempty(item.os_id) || vistos.has(item.os_id) ||
        !['pendente', 'programada', 'em_execucao', 'nao_executada'].includes(item.progress_state) ||
        (item.work_order_id != null && !nonempty(item.work_order_id)) ||
        (item.work_order_state != null && !['rascunho', 'programada', 'em_execucao', 'concluida', 'cancelada'].includes(item.work_order_state)) ||
        (item.planned_for != null && !datePattern.test(item.planned_for)) ||
        (item.days_late != null && (!Number.isInteger(item.days_late) || item.days_late < 0)) ||
        (historico != null && (!item.work_order_id || typeof historico.incomplete !== 'boolean' ||
          (historico.original_planned_for != null && !datePattern.test(historico.original_planned_for)) ||
          !Number.isSafeInteger(historico.reschedule_count) || historico.reschedule_count < 0 ||
          !Array.isArray(historico.changes) || historico.changes.some(m => !m ||
            (m.from != null && !datePattern.test(m.from)) ||
            (m.to != null && !datePattern.test(m.to)) ||
            typeof m.recorded_at !== 'string' || !Number.isFinite(Date.parse(m.recorded_at)) ||
            (m.days_late_at_change != null &&
              (!Number.isSafeInteger(m.days_late_at_change) || m.days_late_at_change < 0)))))) {
      throw Error('SGM: OS duplicada ou situação inconsistente no Banco de OS');
    }
    vistos.add(item.os_id);
  }
  return payload.items;
}

export async function consultarBancoOS(client, campaignId) {
  if (!client || typeof client.rpc !== 'function' || !nonempty(campaignId)) {
    throw Error('SGM: parâmetros do Banco de OS inválidos');
  }
  const { data, error } = await client.rpc('sgm_consultar_banco_os', { p_campaign_id: campaignId });
  if (error) throw Error('SGM: consulta do Banco de OS recusada; verifique a migração e a sessão');
  return validarBancoOS(data, campaignId);
}
