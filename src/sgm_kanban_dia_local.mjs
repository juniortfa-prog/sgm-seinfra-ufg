// V55.7 / 3D.20 — Kanban completo com banco (PostgreSQL LOCAL).
// Mover OT para um DIA (o banco usa ou cria o roteiro do dia) e reabrir
// roteiro aprovado com justificativa. A autorizacao definitiva e da RPC.
import { consultarProgramacao } from './sgm_programacao_adapter.mjs';
import { montarVisoesProgramacao } from './sgm_visoes_programacao.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dia = /^\d{4}-\d{2}-\d{2}$/;
const fimDeSemana = iso => { const [y,m,d]=iso.split('-').map(Number); const w=new Date(Date.UTC(y,m-1,d)).getUTCDay(); return w===0||w===6; };

function periodoValido(from,to){
  if(!dia.test(from||'')||!dia.test(to||'')||from>to) throw Error('Configuracao local invalida.');
}

export function conferirMovimentoDia(model, movimento, {from,to}) {
  periodoValido(from,to);
  if (!model || !Array.isArray(model.kanban) || !movimento ||
      !uuid.test(movimento.workOrderId||'') || !dia.test(movimento.date||'') ||
      !Number.isSafeInteger(movimento.expectedRevision) || movimento.expectedRevision<1) {
    throw Error('Movimentacao de OT invalida.');
  }
  if (fimDeSemana(movimento.date)) throw Error('Sabado e domingo nao sao dias de programacao.');
  if (movimento.date<from || movimento.date>to) {
    throw Error('O dia de destino esta fora do periodo consultado. Amplie a data final e entre novamente.');
  }
  const origem = model.kanban.find(r=>r.ot.some(ot=>ot.work_order_id===movimento.workOrderId));
  const item = origem?.ot.find(ot=>ot.work_order_id===movimento.workOrderId);
  if (!origem || !item) throw Error('OT nao encontrada na programacao atual.');
  if (item.revision!==movimento.expectedRevision) {
    throw Error('A OT foi alterada. Atualize a programacao antes de movimentar.');
  }
  if (origem.revisao==='aprovado') {
    throw Error('O roteiro de origem esta aprovado. Reabra-o para ajuste antes de mover a OT.');
  }
  const destino = model.kanban.find(r=>r.dia===movimento.date && r.equipe===origem.equipe &&
    r.oficina===origem.oficina);
  if (destino?.revisao==='aprovado') {
    throw Error('O roteiro deste dia esta aprovado. Reabra-o para ajuste antes de incluir a OT.');
  }
  return { origem, item, destino: destino||null };
}

function erroDoBanco(error, padrao){
  if (error?.code==='40001') {
    const conflito=Error('Revisao desatualizada. A programacao sera recarregada.');
    conflito.code='SGM_CONFLITO_REVISAO'; return conflito;
  }
  const texto=String(error?.message||'');
  // Mensagens SGM do banco sao textos de negocio, sem dados sensiveis.
  if (/^SGM: /.test(texto)) return Error(texto.replace(/^SGM: /,'').replace(/^./,c=>c.toUpperCase())+'.');
  return Error(padrao);
}

export async function gravarMovimentoDia(client,campaignId,model,movimento,{from,to}) {
  if (!client || typeof client.rpc!=='function' || !uuid.test(campaignId||'')) {
    throw Error('Configuracao local invalida.');
  }
  const { item }=conferirMovimentoDia(model,movimento,{from,to});
  const { data, error } = await client.rpc('sgm_mover_ot_para_dia',{
    p_campaign_id:campaignId, p_work_order_id:movimento.workOrderId,
    p_planned_for:movimento.date, p_expected_revision:movimento.expectedRevision,
  });
  if (error) throw erroDoBanco(error,'Movimentacao nao autorizada ou recusada pelo PostgreSQL local.');
  if (data?.work_order_id!==movimento.workOrderId || data?.planned_for!==movimento.date ||
      !uuid.test(data?.route_id||'') ||
      (data.changed===true && data.revision!==item.revision+1)) {
    throw Error('PostgreSQL respondeu de forma inesperada. Recarregue a programacao.');
  }
  // Leitura apos gravacao: nada e movido de forma otimista na tela.
  const vista=montarVisoesProgramacao(await consultarProgramacao(client,campaignId,from,to));
  const rota=vista.kanban.find(r=>r.ot.some(o=>o.work_order_id===movimento.workOrderId));
  if (rota?.id!==data.route_id || rota?.dia!==movimento.date) {
    throw Error('Movimentacao gravada, mas a confirmacao da consulta falhou. Atualize a programacao.');
  }
  return {modelo:vista,resultado:data};
}

export function conferirReabertura(model, pedido) {
  if (!model || !Array.isArray(model.kanban) || !pedido || !uuid.test(pedido.routeId||'') ||
      !Number.isSafeInteger(pedido.expectedRevision) || pedido.expectedRevision<1) {
    throw Error('Pedido de reabertura invalido.');
  }
  const justificativa=String(pedido.reason??'').trim();
  if (justificativa.length<10 || justificativa.length>500) {
    throw Error('Informe a justificativa da reabertura (10 a 500 caracteres).');
  }
  const rota=model.kanban.find(r=>r.id===pedido.routeId);
  if (!rota) throw Error('Roteiro nao encontrado na programacao atual.');
  if (rota.revisao!=='aprovado') throw Error('Somente roteiro aprovado pode ser reaberto.');
  if (rota.revisaoRoteiro!==pedido.expectedRevision) {
    throw Error('O roteiro foi alterado. Atualize a programacao antes de reabrir.');
  }
  return { rota, justificativa };
}

export async function gravarReabertura(client,campaignId,model,pedido,{from,to}) {
  periodoValido(from,to);
  if (!client || typeof client.rpc!=='function' || !uuid.test(campaignId||'')) {
    throw Error('Configuracao local invalida.');
  }
  const { rota, justificativa }=conferirReabertura(model,pedido);
  const { data, error } = await client.rpc('sgm_reabrir_roteiro',{
    p_campaign_id:campaignId, p_route_id:rota.id,
    p_expected_revision:pedido.expectedRevision, p_reason:justificativa,
  });
  if (error) throw erroDoBanco(error,'Reabertura nao autorizada ou recusada pelo PostgreSQL local.');
  if (data?.route_id!==rota.id || data?.review!=='revisar' || data?.revision!==pedido.expectedRevision+1) {
    throw Error('PostgreSQL respondeu de forma inesperada. Recarregue a programacao.');
  }
  const vista=montarVisoesProgramacao(await consultarProgramacao(client,campaignId,from,to));
  const atual=vista.kanban.find(r=>r.id===rota.id);
  if (atual?.revisao!=='revisar') {
    throw Error('Reabertura gravada, mas a confirmacao da consulta falhou. Atualize a programacao.');
  }
  return {modelo:vista,resultado:data};
}
