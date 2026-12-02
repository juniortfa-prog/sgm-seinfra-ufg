// V55.7 / 3D.7 — escrita restrita a OT ficticias em PostgreSQL LOCAL.
// Validacao client-side adicional; a autorizacao definitiva e feita pela RPC no Postgres.
import { consultarProgramacao } from './sgm_programacao_adapter.mjs';
import { montarVisoesProgramacao } from './sgm_visoes_programacao.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const oficina = x => String(x??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

export function conferirMovimento(model, movimento) {
  if (!model || !Array.isArray(model.kanban) || !movimento ||
      !uuid.test(movimento.workOrderId||'') || !uuid.test(movimento.routeId||'') ||
      !Number.isSafeInteger(movimento.expectedRevision) || movimento.expectedRevision<1) {
    throw Error('Movimentacao de OT invalida.');
  }
  const origem = model.kanban.find(r=>r.ot.some(ot=>ot.work_order_id===movimento.workOrderId));
  const item = origem?.ot.find(ot=>ot.work_order_id===movimento.workOrderId);
  const destino = model.kanban.find(r=>r.id===movimento.routeId);
  if (!origem || !item || !destino || origem.id===destino.id) {
    throw Error('Selecione outro roteiro existente para movimentar a OT.');
  }
  if (item.revision!==movimento.expectedRevision) {
    throw Error('A OT foi alterada. Atualize a programacao antes de movimentar.');
  }
  if (origem.revisao==='aprovado' || destino.revisao==='aprovado') {
    throw Error('Nao e permitido mover OT de/para roteiro aprovado nesta fase.');
  }
  if (origem.equipe!==destino.equipe || oficina(origem.oficina)!==oficina(destino.oficina) ||
      item.team!==destino.equipe || oficina(item.office)!==oficina(destino.oficina)) {
    throw Error('Destino deve possuir a mesma equipe e oficina.');
  }
  return { origem, destino, item };
}

export async function gravarMovimentoLocal(client,campaignId,model,movimento,{from,to}) {
  if (!client || typeof client.rpc!=='function' || !uuid.test(campaignId||'') ||
      !/^\d{4}-\d{2}-\d{2}$/.test(from||'') || !/^\d{4}-\d{2}-\d{2}$/.test(to||'') ||
      from>to) throw Error('Configuracao local invalida.');
  const { item, destino }=conferirMovimento(model,movimento);
  const { data, error } = await client.rpc('sgm_posicionar_ot',{
    p_campaign_id:campaignId,
    p_work_order_id:movimento.workOrderId,
    p_route_id:movimento.routeId,
    p_expected_revision:movimento.expectedRevision,
  });
  if (error) {
    if (error.code==='40001') {
      const conflito=Error('Revisao desatualizada. A programacao sera recarregada.');
      conflito.code='SGM_CONFLITO_REVISAO';throw conflito;
    }
    throw Error('Movimentacao nao autorizada ou recusada pelo PostgreSQL local.');
  }
  if (data?.changed!==true || data.work_order_id!==movimento.workOrderId ||
      data.route_id!==destino.id || data.revision!==item.revision+1) {
    throw Error('PostgreSQL respondeu de forma inesperada. Recarregue a programacao.');
  }
  // Leitura apos gravacao: a interface nao faz movimentacao otimista.
  const atualizado=await consultarProgramacao(client,campaignId,from,to);
  const vista=montarVisoesProgramacao(atualizado);
  const novaRota=vista.kanban.find(r=>r.ot.some(o=>o.work_order_id===movimento.workOrderId));
  const novoItem=novaRota?.ot.find(o=>o.work_order_id===movimento.workOrderId);
  if (novaRota?.id!==destino.id || novoItem?.revision!==data.revision) {
    throw Error('Movimentacao gravada, mas a confirmacao da consulta falhou. Atualize a programacao.');
  }
  return {modelo:vista,resultado:data};
}
