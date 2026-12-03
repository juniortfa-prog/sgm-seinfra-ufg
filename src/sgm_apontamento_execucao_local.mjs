// SGM V55.7 / 3D.12A. Modulo desacoplado da interface; somente Supabase LOCAL.
// A UI ainda NAO possui formulario de execucao nesta etapa.
const uuid=/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const day=/^\d{4}-\d{2}-\d{2}$/;
const clock=/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
export const RESULTADOS_ATENDIMENTO=Object.freeze([
  'visita','parcial','concluida','nao_executada',
]);
export function validarDadosApontamento(p) {
  if(!p || !uuid.test(p.campaignId??'') || !uuid.test(p.workOrderId??'') ||
     !uuid.test(p.requestId??'') || typeof p.osId!=='string' ||
     !p.osId.trim() || p.osId.length>120 || !day.test(p.workDay??'') ||
     !RESULTADOS_ATENDIMENTO.includes(p.outcome) ||
     !Number.isSafeInteger(p.expectedRevision) || p.expectedRevision<1 ||
     typeof (p.note??'')!=='string' || (p.note??'').length>2000 ||
     (['parcial','nao_executada'].includes(p.outcome) && !(p.note??'').trim()) ||
     (p.startedAt!=null && !clock.test(p.startedAt)) ||
     (p.endedAt!=null && !clock.test(p.endedAt)) ||
     (p.endedAt!=null && p.startedAt==null) ||
     (p.endedAt!=null && p.startedAt >= p.endedAt)) {
    throw Error('SGM: dados de atendimento invalidos. Confira OT, OS, data, resultado, justificativa e revisao.');
  }
  return p;
}
export async function registrarAtendimentoLocal(client, dados) {
  if(!client || typeof client.rpc!=='function') throw Error('SGM: cliente local indisponivel.');
  const p=validarDadosApontamento(dados);
  const {data,error}=await client.rpc('sgm_registrar_atendimento',{
    p_campaign_id:p.campaignId,
    p_work_order_id:p.workOrderId,
    p_os_id:p.osId,
    p_work_day:p.workDay,
    p_outcome:p.outcome,
    p_note:(p.note??'').trim()||null,
    p_started_at:p.startedAt??null,
    p_ended_at:p.endedAt??null,
    p_expected_revision:p.expectedRevision,
    p_request_id:p.requestId,
  });
  if(error) {
    const msg=error.code==='40001'?'A revisao da OT mudou. Atualize e confira novamente.':
      error.code==='42501'?'Perfil ou escopo sem permissao para registrar este atendimento.':
      error.code==='23514'?'Atendimento recusado: roteiro nao aprovado, data fora da janela ou OT encerrada.':
      'PostgreSQL local recusou o apontamento. Confira os dados e consulte a auditoria.';
    const e=new Error(msg);e.code=error.code;throw e;
  }
  if(!data || !Number.isSafeInteger(data.entry_id) || data.entry_id<1 ||
     data.work_order_id!==p.workOrderId || data.os_id!==p.osId ||
     data.outcome!==p.outcome || typeof data.changed!=='boolean' ||
     data.os_closed!==false || !Number.isSafeInteger(data.work_order_revision)) {
    throw Error('SGM: retorno de apontamento inconsistente; consulte o banco antes de repetir.');
  }
  return data;
}
