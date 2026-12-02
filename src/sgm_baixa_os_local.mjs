// Etapa 3D.13A: adaptador para a futura interface de baixa (3D.13B).
// Nao altera o HTML original; apenas solicita a RPC do PostgreSQL LOCAL.
const UUID=/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
export function validarBaixaOS(p) {
  if(!p || !UUID.test(p.campaignId??'') || !UUID.test(p.workOrderId??'') ||
     !UUID.test(p.requestId??'') || typeof p.osId!=='string' ||
     !p.osId.trim() || p.osId.length>120 ||
     typeof p.note!=='string' || !p.note.trim() || p.note.length>2000 ||
     !Number.isSafeInteger(p.expectedOTRevision) || p.expectedOTRevision<1 ||
     !Number.isSafeInteger(p.expectedOSRevision) || p.expectedOSRevision<1) {
    throw Error('SGM: dados da baixa invalidos. Verifique OS, OT, revisoes e justificativa.');
  }
  return {...p,osId:p.osId.trim(),note:p.note.trim()};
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
