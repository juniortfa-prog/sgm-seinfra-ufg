import { validarProgramacao } from './sgm_programacao_adapter.mjs';

export function montarVisoesProgramacao(payload) {
  const programacao = validarProgramacao(payload);
  const kanban = programacao.routes.map(route => ({
    id: route.id, dia: route.planned_for, equipe: route.team,
    oficina: route.office, revisao: route.review, revisaoRoteiro: route.revision,
    ot: route.items,
  }));
  const agenda = kanban.flatMap(route => route.ot.map(item => ({
    dia: route.dia, equipe: route.equipe, oficina: route.oficina,
    roteiroId: route.id, ...item,
  })));
  const calendario = [...new Set(kanban.map(route => route.dia))].sort().map(dia => ({
    dia,
    roteiros: kanban.filter(route => route.dia === dia),
    ots: agenda.filter(item => item.dia === dia),
  }));
  return { kanban, agenda, calendario, rotaTotal: programacao.route_count,
    otTotal: programacao.item_count, periodo: [programacao.from, programacao.to] };
}
