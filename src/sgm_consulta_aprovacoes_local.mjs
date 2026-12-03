// HOMOLOGACAO LOCAL. Contrato da RPC de aprovador/hora com filtragem por escopo.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const date=/^\d{4}-\d{2}-\d{2}$/;
export function validarAprovacoesLocais(dados, modelo){
  if(!Array.isArray(dados)||dados.length>500||!Array.isArray(modelo?.kanban))
    throw Error('SGM: consulta de aprovacoes invalida.');
  const aprovadas=new Set(modelo.kanban.filter(x=>x.revisao==='aprovado').map(x=>x.id));
  const result=[];const vistos=new Set();
  for(const item of dados){
    if(!item||!uuid.test(item.route_id||'') || !aprovadas.has(item.route_id)||vistos.has(item.route_id)||
       typeof item.approved_by!=='string'||item.approved_by.length>120||
       !/^sgm-(piloto|supervisor|encarregado)@example\.test$/.test(item.approved_by)||
       typeof item.approved_at!=='string'|| !Number.isFinite(Date.parse(item.approved_at)))
      throw Error('SGM: aprovacao ausente, repetida ou fora do escopo.');
    vistos.add(item.route_id);
    result.push({route_id:item.route_id,approved_by:item.approved_by,approved_at:item.approved_at});
  }
  if(vistos.size!==aprovadas.size)throw Error('SGM: metadados de aprovacao incompletos.');
  return result;
}
export async function consultarAprovacoesLocais(client,campanha,inicio,fim,modelo){
  if(!client?.rpc||!uuid.test(campanha||'')||!date.test(inicio||'')||!date.test(fim||'')||
     inicio>fim)throw Error('SGM: parametros de consulta de aprovacao invalidos.');
  const {data,error}=await client.rpc('sgm_consultar_aprovacoes',{
    p_campaign_id:campanha,p_from:inicio,p_to:fim
  });
  if(error)throw Error('SGM: consulta autenticada de aprovacao indisponivel.');
  return validarAprovacoesLocais(data,modelo);
}
