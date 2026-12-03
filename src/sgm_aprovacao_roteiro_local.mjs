// Etapa 3D.10 - aprovação controlada de roteiro fictício.
// Perfil e escopo são conferidos no PostgreSQL; interface é apenas uma camada extra.
import { consultarProgramacao } from './sgm_programacao_adapter.mjs';
import { montarVisoesProgramacao } from './sgm_visoes_programacao.mjs';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const date = /^\d{4}-\d{2}-\d{2}$/;
const serializar = a => JSON.stringify(a);

export function fotografiaRoteiro(rota) {
  if (!rota || !ID.test(rota.id ?? '') || !Array.isArray(rota.ot) || rota.ot.length < 1 ||
      !['rascunho','revisar'].includes(rota.revisao)) {
    throw Error('Selecione um roteiro pendente que tenha pelo menos uma OT.');
  }
  const itens = rota.ot.map(ot => {
    if (!ID.test(ot.work_order_id ?? '') || !Number.isSafeInteger(ot.revision) ||
        ot.revision < 1 || !Number.isSafeInteger(ot.sequence) || ot.sequence < 1) {
      throw Error('OT com identificação, posição ou revisão inválida.');
    }
    return { work_order_id: ot.work_order_id, revision: ot.revision, sequence: ot.sequence };
  });
  if (new Set(itens.map(item => item.work_order_id)).size !== itens.length ||
      new Set(itens.map(item => item.sequence)).size !== itens.length) {
    throw Error('Roteiro contém OT ou posições duplicadas.');
  }
  return itens.sort((a,b) => a.sequence - b.sequence);
}

export async function aprovarRoteiroLocal(client,campanha,modelo,id,periodo) {
  if (!client || typeof client.rpc !== 'function' || !ID.test(campanha ?? '') ||
      !modelo?.kanban?.length || !ID.test(id ?? '') ||
      !date.test(periodo?.from ?? '') || !date.test(periodo?.to ?? '') ||
      periodo.from > periodo.to) throw Error('Parâmetros de aprovação inválidos.');
  const rota = modelo.kanban.find(r => r.id === id);
  const esperado = fotografiaRoteiro(rota);

  // Busca a revisão real no PostgreSQL antes do comando. O banco valida o
  // instantâneo inteiro novamente em transação e rejeita alterações concorrentes.
  const atual = await consultarProgramacao(client,campanha,periodo.from,periodo.to);
  const registro = atual.routes.find(r => r.id === id);
  if (!registro || registro.review !== rota.revisao ||
      !Number.isSafeInteger(registro.revision) || registro.revision < 1) {
    throw Error('Situação do roteiro mudou. Atualize a programação.');
  }
  const servidor = registro.items.map(item => ({
    work_order_id: item.work_order_id, revision: item.revision, sequence: item.sequence,
  })).sort((a,b) => a.sequence - b.sequence);
  if (serializar(esperado) !== serializar(servidor)) {
    const err = new Error('A composição do roteiro foi alterada. Atualize e confira novamente.');
    err.code='SGM_CONFLITO_REVISAO'; throw err;
  }
  const {data,error} = await client.rpc('sgm_aprovar_roteiro',{
    p_campaign_id: campanha, p_route_id:id,
    p_expected_revision:registro.revision, p_expected_items:esperado,
  });
  if (error) {
    const err = new Error(error.code === '40001'
      ? 'Roteiro alterado por outro usuário. Atualize e confira novamente.'
      : `A aprovação não foi autorizada pelo PostgreSQL local: ${error.message || 'erro não informado'}`);
    err.code=error.code==='40001'?'SGM_CONFLITO_REVISAO':error.code;
    throw err;
  }
  if (data?.route_id !== id || data?.review !== 'aprovado' || data?.changed !== true ||
      !Number.isSafeInteger(data.revision) || data.revision < 1) {
    throw Error('Retorno da aprovação incompleto ou inesperado. Consulte a auditoria.');
  }
  const depois = await consultarProgramacao(client,campanha,periodo.from,periodo.to);
  const atualizado = depois.routes.find(r => r.id === id);
  if (atualizado?.review !== 'aprovado' || atualizado?.revision !== data.revision) {
    throw Error('A aprovação foi registrada, mas a leitura atualizada não conferiu. Recarregue.');
  }
  return {modelo:montarVisoesProgramacao(depois),resultado:data};
}
