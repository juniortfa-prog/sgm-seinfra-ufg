# SGM SEINFRA/UFG — PLANO EXECUTIVO E CONTINUIDADE
Atualização: 13/12/2026. Base: branch de produção fix/sgm-v5578-fila-semanal-relatorio.

## Menu e regras aprovados pelo Gestor
1. Visão geral: manter como está.
2. Planejamento (ordem): Mobilização (manter, avaliar posição); Banco de OS (somente OS sem OT/sem programação e OS não concluídas no dia previsto; indicar tempo em atraso, criar OT, vincular a OT existente, KPI não executadas no dia); Kanban (OT geradas aguardando programação + dias da semana conforme calendário); Calendário (planejamento, ajustar data OS/OT); Semanal OT (gerador PDF para equipes); Viagens (manter); Sem localização (corrigir local ou encerrar OS sem informação).
3. Execução: Finalizar OS (filtros/status aberta/concluída/cancelada); Finalizar OT (idem); Finalizadas OS/OT (reabrir concluídas/canceladas).
4. Consultas: Status de OS/OT com ranking; Ranking de encerramento por equipe/oficina/usuário com auditoria; Localidades OS/OT.
5. Cadastramento: Profissionais; Localidades/edifícios; Acessos (aprovar, perfis, gestão).
6. Manuais: Fluxos (cadastro, encerrar OS, colaboradores, celular, reagendar); Manual geral.
Princípios: interface enxuta, pouca explicação na tela, links funcionais, preservar histórico e dados, indicadores globais e filtros somente na consulta quando aplicável.
Banco de OS inclui OS novas sem programação, explicitamente aprovado pelo Gestor.

## Execução incremental
- [x] Etapa 1A: alteração do filtro inicial do Banco de OS: fila operacional (sem vínculo OT + atendimento programado vencido), mantendo opção de consulta integral em Situação. Commit bb8cd1dc362128564a1c74b6175d1182f46ccc94.
- [ ] Etapa 1B: confirmar prévia na Vercel, filtros e cálculo de atraso, sem escrita no PostgreSQL.
- [ ] Etapa 1C: acrescentar controle auditável de não execução por data e tempo decorrido sem confundir OS antiga com atendimento vencido.
- [ ] Etapa 1D: melhorar destino OT existente e homologar transação em cenário controlado; verificar vínculo de OS programada e compatibilidade.
- [ ] Etapa 2: organizar menus/submenus preservando IDs, permissões, funcionalidades e navegação.
- [ ] Etapa 3: execução OS e OT (concluir, consultar, reabrir).
- [ ] Etapa 4: consultas, rankings e localidades.
- [ ] Etapa 5: cadastramento e manuais.
- [ ] Etapa final: regressão, revisão de permissões, publicação de cada lote estável.
Status: **Em desenvolvimento; nenhuma modificação de dados de OS/OT por esta etapa.**
## Entrega em lote 2 — 13/12/2026
- [x] Reorganização da navegação na interface de referência: 6 menus — Visão geral, Planejamento, Execução, Consultas, Cadastramento e Manuais. Páginas existentes mantêm IDs para preservar links e handlers; nomenclaturas não afirmam funcionalidade ainda inexistente.
- [x] Planejamento: Mobilização, Banco de OS, Kanban, Calendário, Semanal OT (PDF), Viagens e Sem localização.
- [x] Banco de OS abre pela fila operacional: OS sem OT ou atendimentos cuja programação venceu sem conclusão.
- [x] Indicador clicável de OS não executadas na data e informação de dias corridos de atraso por OS, quando houver data programada anterior a hoje.
- [ ] Homologação visual/funcional na Vercel; nenhuma gravação operacional de OS/OT executada neste lote.
- [ ] Implementar especialização das telas Finalizar OS, Finalizar OT, Reabrir e rankings; não confundir renomeação de navegação com funcionalidade implementada.
- [ ] Avaliar e homologar vinculação de OS a OT existente, ainda não testada em produção.

## Entrega 3 — Execução (13/12/2026)
- [x] Aba **Finalizar OS** com pesquisa por OS/serviço/prédio, filtros por situação aberta/concluída/cancelada, equipe e oficina, paginação e abertura de ficha para encerramento via fluxos atuais.
- [x] Aba **Finalizar OT**: fluxo de conclusão de OT existente mantido, renomeado e reposicionado no grupo Execução.
- [x] Aba **Finalizadas OS/OT**: consulta de OS encerradas e OT concluídas/canceladas carregadas no recorte oficial, pesquisa por identificação/local e acesso à ficha da OS.
- [x] Estados de OS baseados no Banco oficial de demandas abertas e registros de execução/encerramento, com índice para performance.
- [ ] Reabertura de OS concluída por execução OT e reabertura administrativa de OT: **ainda não implementadas**. Não disponibilizar gravação sem RPC segura e registro histórico.
- [ ] Verificar fluxos em navegador e homologar RPC de conclusão antes de uso em lote. Sem writes no PostgreSQL nesta entrega.
