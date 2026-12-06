// SGM V55.14 | Parâmetros da campanha gravados no PostgreSQL.
// Data de início do serviço: única para todos; somente o gestor altera (RPC).
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const nonempty = (x) => typeof x === 'string' && x.trim().length > 0;

function dataValida(iso) {
  if (!datePattern.test(iso ?? '')) return false;
  const d = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === iso;
}
function diaUtil(iso) {
  const dia = new Date(iso + 'T00:00:00Z').getUTCDay();
  return dia !== 0 && dia !== 6;
}

// Converte a resposta da RPC no formato usado pela interface.
export function validarParametros(payload, campaignId) {
  if (!payload || typeof payload !== 'object' || payload.campaign_id !== campaignId ||
      !Number.isSafeInteger(payload.revision) || payload.revision < 0 ||
      typeof payload.start_confirmed !== 'boolean' || typeof payload.can_edit !== 'boolean') {
    throw Error('SGM: parâmetros da campanha inválidos');
  }
  const inicio = payload.service_start ?? null;
  if (inicio !== null && (!dataValida(inicio) || !diaUtil(inicio))) {
    throw Error('SGM: data de início inválida no banco');
  }
  if ((inicio === null) !== (payload.revision === 0)) {
    throw Error('SGM: revisão da data de início inconsistente');
  }
  return {
    serviceStart: inicio,
    startConfirmed: inicio !== null && payload.start_confirmed,
    revision: payload.revision,
    canEdit: payload.can_edit,
    aprovacaoObrigatoria: payload.approval_required !== false,   // V55.32
  };
}

export async function consultarParametros(client, campaignId) {
  if (!client || typeof client.rpc !== 'function' || !nonempty(campaignId)) {
    throw Error('SGM: parâmetros de consulta inválidos');
  }
  const { data, error } = await client.rpc('sgm_consultar_parametros', { p_campaign_id: campaignId });
  if (error) throw Error('SGM: consulta da data de início recusada; verifique acesso e sessão');
  return validarParametros(data, campaignId);
}

function erroDoServidor(error) {
  const mensagem = String(error?.message ?? '');
  const erro = Error(mensagem.startsWith('SGM:') ? mensagem
    : 'SGM: não foi possível gravar a data de início.');
  if (error?.code === '40001') erro.code = 'SGM_CONFLITO_REVISAO';
  else if (error?.code === '42501') erro.code = 'SGM_SEM_PERMISSAO';
  return erro;
}

// Somente valida e envia; a autorização efetiva é do servidor (gestor ativo).
export function conferirInicioServico(pedido) {
  const { data, confirmado, revisao } = pedido ?? {};
  if (!dataValida(data)) throw Error('SGM: informe uma data válida.');
  if (!diaUtil(data)) throw Error('SGM: a data de início deve ser um dia útil (segunda a sexta).');
  if (data < '2026-01-01' || data > '2030-12-31') {
    throw Error('SGM: data de início fora do intervalo aceito (2026 a 2030).');
  }
  if (typeof confirmado !== 'boolean') throw Error('SGM: informe se a data está confirmada.');
  if (!Number.isSafeInteger(revisao) || revisao < 0) throw Error('SGM: revisão da data inválida.');
  return { data, confirmado, revisao };
}

export async function definirInicioServico(client, campaignId, pedido) {
  if (!client || typeof client.rpc !== 'function' || !nonempty(campaignId)) {
    throw Error('SGM: parâmetros de gravação inválidos');
  }
  const { data, confirmado, revisao } = conferirInicioServico(pedido);
  const { data: resposta, error } = await client.rpc('sgm_definir_inicio_servico', {
    p_campaign_id: campaignId, p_service_start: data,
    p_confirmed: confirmado, p_expected_revision: revisao,
  });
  if (error) throw erroDoServidor(error);
  if (resposta?.campaign_id !== campaignId || resposta?.service_start !== data ||
      resposta?.start_confirmed !== confirmado || !Number.isSafeInteger(resposta?.revision) ||
      typeof resposta?.changed !== 'boolean') {
    throw Error('SGM: resposta da gravação da data inconsistente');
  }
  // Lê de volta para não exibir valor que não foi confirmado pelo banco.
  return consultarParametros(client, campaignId);
}
