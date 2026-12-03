// SGM V55.7 | Etapa 3D.14B | Balanço VISÍVEL da homologação local.
// Utiliza somente os alvos autorizados pela RPC de roteiros APROVADOS.
// Não equivale ao passivo histórico integral nem substitui a baixa da OS.
import { consultarAlvosExecucaoLocal } from './sgm_consulta_alvos_execucao_local.mjs';

function inteiro(v, nome) {
  if (!Number.isSafeInteger(v) || v < 0) throw Error(`SGM: indicador inválido (${nome}).`);
  return v;
}

export function calcularBalancoAutorizado(alvos, modelo) {
  if (!Array.isArray(alvos) || !modelo || !Array.isArray(modelo.kanban)) {
    throw Error('SGM: dados operacionais insuficientes para o balanço.');
  }
  const porOs = new Map();
  const ots = new Set();
  let roteirosAprovados = 0;
  let otsConcluidas = 0;
  for (const rota of modelo.kanban) {
    if (rota.revisao !== 'aprovado') continue;
    roteirosAprovados++;
    for (const ot of rota.ot || []) {
      if (ots.has(ot.work_order_id)) throw Error('SGM: OT repetida em roteiros aprovados.');
      ots.add(ot.work_order_id);
      if (ot.state === 'concluida') otsConcluidas++;
    }
  }
  for (const item of alvos) {
    if (!item || typeof item.os_id !== 'string' || !item.os_id.trim() ||
      typeof item.work_order_id !== 'string' || !ots.has(item.work_order_id) ||
      !['pendente', 'concluida', 'em_execucao', 'nao_executada'].includes(item.os_state)) {
      throw Error('SGM: OS ou vínculo fora da programação aprovada.');
    }
    if (porOs.has(item.os_id)) throw Error('SGM: OS repetida na programação autorizada.');
    porOs.set(item.os_id, item);
  }
  let concluidas = 0, abertasComApontamento = 0, aguardandoBaixa = 0;
  for (const os of porOs.values()) {
    if (os.os_state === 'concluida') {
      concluidas++;
    } else if (os.last_outcome) {
      abertasComApontamento++;
      if (os.last_outcome === 'concluida') aguardandoBaixa++;
    }
  }
  const total = inteiro(porOs.size,'os_total');
  return Object.freeze({
    os_total: total,
    os_concluidas: inteiro(concluidas,'os_concluidas'),
    os_pendentes: inteiro(total-concluidas,'os_pendentes'),
    os_abertas_com_apontamento: inteiro(abertasComApontamento,'os_abertas_com_apontamento'),
    os_executadas_aguardando_baixa: inteiro(aguardandoBaixa,'os_executadas_aguardando_baixa'),
    ots_aprovadas: inteiro(ots.size,'ots_aprovadas'),
    ots_concluidas: inteiro(otsConcluidas,'ots_concluidas'),
    roteiros_aprovados: inteiro(roteirosAprovados,'roteiros_aprovados'),
  });
}

export async function consultarBalancoLocal(client, campaignId, from, to, modelo) {
  // As verificações de identidade, escopo e período já ocorrem na RPC autorizada.
  // O cliente nunca possui acesso direto às tabelas operacionais.
  const alvos = await consultarAlvosExecucaoLocal(client,campaignId,from,to);
  return calcularBalancoAutorizado(alvos,modelo);
}

export function preencherBalancoLocal(elemento, dados, periodo) {
  if (!elemento || !dados || !Array.isArray(periodo) || periodo.length !== 2) {
    throw Error('SGM: painel operacional não disponível.');
  }
  const rotulos=[
    ['os_total','OS nos roteiros aprovados'],
    ['os_pendentes','OS ainda abertas'],
    ['os_concluidas','OS concluídas'],
    ['os_abertas_com_apontamento','OS abertas com atendimento'],
    ['ots_concluidas','OT concluídas'],
    ['roteiros_aprovados','Roteiros aprovados'],
  ];
  elemento.replaceChildren();
  const cabecalho=document.createElement('div');cabecalho.className='sgm-balanco-cabecalho';
  const titulo=document.createElement('strong');titulo.textContent='Balanço operacional · PostgreSQL LOCAL';
  const legenda=document.createElement('span');
  legenda.textContent=`${periodo[0]} a ${periodo[1]} · apenas OS vinculadas a roteiros APROVADOS e autorizados`;
  cabecalho.append(titulo,legenda);
  const grade=document.createElement('div');grade.className='sgm-balanco-grade';
  for (const [chave,nome] of rotulos) {
    const box=document.createElement('div');box.className='sgm-balanco-caixa';
    const numero=document.createElement('b');numero.textContent=String(inteiro(dados[chave],chave));
    const texto=document.createElement('span');texto.textContent=nome;
    box.append(numero,texto);grade.append(box);
  }
  const nota=document.createElement('small');nota.className='sgm-balanco-nota';
  nota.textContent='Indicadores da programação aprovada no período, não do histórico total de OS. A execução não conclui uma OS sem baixa autorizada.';
  elemento.append(cabecalho,grade,nota);
}
