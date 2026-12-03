// Etapa 3D.13A: adaptador para a futura interface de baixa (3D.13B).
// Nao altera o HTML original; apenas solicita a RPC do PostgreSQL LOCAL.
const UUID=/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const SITUACOES_LOTE=new Map([['Concluída','concluida'],['Impedida','nao_executada'],
  ['Não localizada','nao_localizada'],['Cancelamento solicitado','cancelamento_solicitado']]);
export function validarBaixaOS(p) {
  if(!p || !UUID.test(p.campaignId??'') || !UUID.test(p.workOrderId??'') ||
     !UUID.test(p.requestId??'') || typeof p.osId!=='string' ||
     !p.osId.trim() || p.osId.length>120 ||
     (p.note!=null && (typeof p.note!=='string' || p.note.length>2000)) ||
     !Number.isSafeInteger(p.expectedOTRevision) || p.expectedOTRevision<1 ||
     !Number.isSafeInteger(p.expectedOSRevision) || p.expectedOSRevision<1) {
    throw Error('SGM: dados da baixa invalidos. Verifique OS, OT, revisoes e observacoes.');
  }
  return {...p,osId:p.osId.trim(),note:p.note?.trim() || null};
}

export async function registrarLoteOSLocal(client,p) {
  const outcome=SITUACOES_LOTE.get(p?.status);
  if(typeof p?.note==='string'&&p.note.length>2000)
    throw Error('Use até 2.000 caracteres nas observações do lote.');
  if(!client?.rpc || !UUID.test(p?.campaignId??'') || !UUID.test(p?.workOrderId??'') ||
     !UUID.test(p?.requestId??'') || !outcome || !/^\d{4}-\d{2}-\d{2}$/.test(p.day??'') ||
     typeof p.note!=='string' || p.note.length>2000 || (outcome!=='concluida'&&!p.note.trim()) ||
     typeof p.responsible!=='string' || p.responsible.length>200 ||
     (p.hours!==null && (!Number.isFinite(p.hours)||p.hours<0||p.hours>100000)) ||
     !Number.isSafeInteger(p.revision) || p.revision<1 || !Array.isArray(p.items) ||
     !p.items.length || p.items.length>500 || new Set(p.items.map(i=>i?.os_id)).size!==p.items.length ||
     p.items.some(i=>typeof i?.os_id!=='string'||!i.os_id.trim()||i.os_id.length>120 ||
       !Number.isSafeInteger(i.os_revision)||i.os_revision<0)) {
    throw Error('Confira a seleção, a data e o motivo dos impedimentos antes de aplicar.');
  }
  const {data,error}=await client.rpc('sgm_registrar_lote_os',{
    p_campaign_id:p.campaignId,p_work_order_id:p.workOrderId,p_items:p.items.map(
      ({os_id,os_revision})=>({os_id,os_revision})),p_work_day:p.day,p_outcome:outcome,
    p_note:p.note.trim()||null,p_hours:p.hours,p_responsible:p.responsible.trim()||null,
    p_expected_ot_revision:p.revision,p_request_id:p.requestId,
  });
  if(error) {
    const messages={
      '40001':'A OT ou uma OS mudou de revisão. Recarregue os dados e confira a seleção.',
      '42501':'Perfil ou equipe sem permissão para atualizar essas OS.',
      '23514':'Lote recusado. Confira o roteiro aprovado, a data e o estado das OS.',
      '23503':'Uma das OS selecionadas não está vinculada a esta OT.',
    };
    throw Object.assign(Error(messages[error.code]??'Falha no lote. Confira o PostgreSQL antes de repetir.'),{code:error.code});
  }
  if(typeof data?.changed!=='boolean'||data.work_order_id!==p.workOrderId||data.outcome!==outcome||
     data.count!==p.items.length||!Number.isSafeInteger(data.ot_revision)) {
    throw Error('Resposta do lote inconsistente. Confira o PostgreSQL antes de repetir.');
  }
  return data;
}
export async function encerrarOSLocal(client,entrada) {
  if(!client || typeof client.rpc!=='function') throw Error('SGM: cliente local indisponivel.');
  const p=validarBaixaOS(entrada);
  const {data,error}=await client.rpc('sgm_encerrar_os',{
    p_campaign_id:p.campaignId, p_work_order_id:p.workOrderId,
    p_os_id:p.osId, p_note:p.note, p_request_id:p.requestId,
    p_expected_ot_revision:p.expectedOTRevision,
    p_expected_os_revision:p.expectedOSRevision,
  });
  if(error){
    const e=new Error(error.code==='40001'
      ? 'A OT ou OS mudou de revisao. Atualize e confira os registros antes da baixa.'
      : error.code==='42501'
      ? 'Perfil ou equipe sem permissao de encerramento.'
      : error.code==='23514'
      ? 'Baixa recusada: roteiro nao aprovado, OT encerrada ou ultimo atendimento nao realizado.'
      : 'PostgreSQL local recusou a baixa. Confira a auditoria antes de repetir.');
    e.code=error.code;throw e;
  }
  if(!data || typeof data.changed!=='boolean' || data.closed!==true ||
     data.os_id!==p.osId || data.work_order_id!==p.workOrderId ||
     !['em_execucao','concluida'].includes(data.ot_state) ||
     !Number.isSafeInteger(data.ot_revision) || !Number.isSafeInteger(data.os_revision) ||
     typeof data.closed_at!=='string') {
    throw Error('SGM: resposta de baixa inconsistente; verificar PostgreSQL antes de repetir.');
  }
  return data;
}
