// Somente Supabase LOCAL; usa vinculos oficiais OT->OS conferidos no PostgreSQL.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dia=/^\d{4}-\d{2}-\d{2}$/;
export function validarAlvosExecucao(dados) {
  if(!Array.isArray(dados) || dados.length>5000) throw Error('Consulta de execucao retornou formato inesperado.');
  const identificadores=new Set();
  for(const item of dados){
    if(!uuid.test(item?.route_id??'') || !uuid.test(item?.work_order_id??'') ||
       !Number.isSafeInteger(item?.revision) || item.revision<1 ||
       !dia.test(item?.day??'') || !['Equipe 1','Equipe 2'].includes(item.team) ||
       typeof item.office!=='string' || typeof item.os_id!=='string' ||
       !item.os_id.trim() || item.os_id.length>120 ||
       typeof item.title!=='string' || typeof item.location!=='string' ||
       typeof item.os_state!=='string') throw Error('Alvo de execucao inconsistente.');
    const chave=`${item.work_order_id}|${item.os_id}`;
    if(identificadores.has(chave))throw Error('Vinculo OT/OS duplicado na consulta.');
    identificadores.add(chave);
  }
  return dados;
}
export async function consultarAlvosExecucaoLocal(client,campaignId,from,to) {
  if(!client || typeof client.rpc!=='function' || !uuid.test(campaignId??'') ||
     !dia.test(from??'') || !dia.test(to??'') || from>to)
    throw Error('Parametros da consulta de execucao invalidos.');
  const {data,error}=await client.rpc('sgm_consultar_alvos_execucao',{
    p_campaign_id:campaignId,p_from:from,p_to:to
  });
  if(error){
    const err=new Error(error.code==='42501'?'Perfil sem permissao para consultar execucao.':
      'Falha na consulta de OS vinculadas pelo PostgreSQL LOCAL.');
    err.code=error.code;throw err;
  }
  return validarAlvosExecucao(data);
}
