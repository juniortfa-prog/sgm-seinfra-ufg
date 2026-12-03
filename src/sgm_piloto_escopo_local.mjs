// Etapa 3D.9B — dados apenas ficticios autorizados pela RPC LOCAL.
// A verificacao de permissao EFETIVA e feita no PostgreSQL (3D.8).
// Aqui reduzimos, por defesa em profundidade, os dados que chegam ao iframe legado.
export const CONTAS_TESTE = Object.freeze({
  'sgm-piloto@example.test':'gestor',
  'sgm-supervisor@example.test':'supervisor',
  'sgm-encarregado@example.test':'encarregado',
  'sgm-secretaria@example.test':'secretaria_os',
});
export const ETIQUETAS_PERFIS = Object.freeze({
  gestor:'Gestor',supervisor:'Supervisor',encarregado:'Encarregado',secretaria_os:'Secretaria de OS',
});
const canon = x => String(x ?? '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();

export function validarContaPiloto(email, papel) {
  const normalizado=String(email||'').trim().toLowerCase();
  if (CONTAS_TESTE[normalizado]!==papel) throw Error('Conta fictícia sem perfil correspondente no banco local.');
  return normalizado;
}
export function restringirBaseFicticia(base, modelo, papel) {
  if (!Object.hasOwn(ETIQUETAS_PERFIS,papel)
      || !base || !Array.isArray(base.rows)
      || !modelo || !Array.isArray(modelo.kanban)) throw Error('Dados de homologação inválidos.');
  if (!modelo.kanban.length) throw Error('Nenhum roteiro autorizado neste período. Ajuste as datas de consulta.');
  const grupos=new Map();
  for (const row of base.rows) {
    const chave=[row.team,canon(row.office),String(row.building)].join('|');
    const arr=grupos.get(chave)||[];arr.push(row);grupos.set(chave,arr);
  }
  const usados=new Set(),retidos=[];
  for (const rota of modelo.kanban) {
    if (['supervisor','encarregado'].includes(papel) &&
        (rota.equipe!=='Equipe 1'||canon(rota.oficina)!=='eletrica')) {
      throw Error('Consulta retornou roteiro incompatível com o perfil fictício.');
    }
    for (const ot of rota.ot) {
      if (ot.team!==rota.equipe||canon(ot.office)!==canon(rota.oficina))
        throw Error('Equipe/oficina da OT divergente do roteiro.');
      const chave=[rota.equipe,canon(rota.oficina),String(ot.location_label)].join('|');
      const encontrados=(grupos.get(chave)||[]).filter(row=>!usados.has(row.id));
      if (!Number.isSafeInteger(ot.os_count)||ot.os_count<1||encontrados.length!==ot.os_count)
        throw Error('Não é possível reconciliar as OS fictícias desta OT com exclusividade.');
      for(const row of encontrados) { usados.add(row.id);retidos.push(row); }
    }
  }
  if (!retidos.length) throw Error('Nenhuma OS fictícia autorizada neste período.');
  const equipes=new Set(retidos.map(row=>row.team));
  const sites=new Set(retidos.map(row=>row.site));
  return {
    ...base,rows:retidos,
    sites:(base.sites||[]).filter(x=>sites.has(x.site)&&equipes.has(x.team)),
    // A RPC nao oferece efetivo de pessoal. Nao exportar cadastros nominais ao iframe.
    staff:[],
    raw:retidos.length,reqoffice:retidos.length,
  };
}
