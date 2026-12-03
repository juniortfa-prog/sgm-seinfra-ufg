// SGM V55.7 | Etapa 3D.3 | Contrato para leitura autenticada da programação.
// Módulo independente: NÃO conecta automaticamente a interface legada.
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const nonempty = (x) => typeof x === 'string' && x.trim().length > 0;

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
        || !positive(item.revision) || !positive(item.os_count)
        || !['rascunho', 'programada', 'em_execucao', 'concluida', 'cancelada'].includes(item.state)) {
        throw Error('SGM: OT duplicada ou dado de programação inconsistente');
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
