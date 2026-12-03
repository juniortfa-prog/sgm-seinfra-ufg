const UUID=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const ACOES=new Set(['conferir_ot','desfazer_conferencia_ot','finalizar_ot','desfazer_finalizacao_ot']);

export async function transicionarOTLocal(client,campaignId,p) {
  const exigeNome=['conferir_ot','finalizar_ot'].includes(p?.action);
  if(typeof client?.rpc!=='function'||!UUID.test(campaignId??'')||
     !UUID.test(p?.workOrderId??'')||!UUID.test(p?.requestId??'')||
     !ACOES.has(p?.action)||!Number.isSafeInteger(p.revision)||p.revision<1||
     typeof p.label!=='string'||p.label.length>150||Boolean(p.label.trim())!==exigeNome||
     typeof p.reference!=='string'||p.reference.length>120||
     Boolean(p.reference.trim())!==(p.action==='finalizar_ot')) {
    throw Error('Confira a OT, o responsável e a referência de baixa da UFG.');
  }
  const {data,error}=await client.rpc('sgm_transicionar_ot',{
    p_campaign_id:campaignId,p_work_order_id:p.workOrderId,p_action:p.action,
    p_label:p.label.trim()||null,p_reference:p.reference.trim()||null,
    p_expected_revision:p.revision,p_request_id:p.requestId,
  });
  if(error){
    const mensagens={
      '40001':'A OT mudou de revisão. Confira o estado atualizado antes de tentar novamente.',
      '42501':'Perfil ou escopo sem permissão para esta etapa.',
      '23514':'Confira se todas as OS estão concluídas e se a conferência ou finalização está na etapa correta.',
      '23505':'A solicitação já foi usada com outros dados.',
    };
    throw Object.assign(Error(mensagens[error.code]??'Falha no registro. Confira o estado da OT antes de repetir.'),{code:error.code});
  }
  if(typeof data?.changed!=='boolean'||data.work_order_id!==p.workOrderId||
     data.action!==p.action||data.revision!==p.revision+1)
    throw Error('Resposta inconsistente. Confira o estado da OT antes de repetir.');
  return data;
}
