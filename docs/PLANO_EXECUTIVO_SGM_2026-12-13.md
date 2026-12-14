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

## Entrega 4 — Consultas e rankings (13/12/2026)
- [x] Menus Consultas: Status de OS/OT, Ranking de encerramento, Localidades OS/OT, Resultados gerais.
- [x] Status: consulta e busca OS/OT, situação aberta/concluída/cancelada, indicadores e ação abrir ficha OS; OT direciona para tela existente de ordens de trabalho.
- [x] Ranking de encerramento: agrupar OS com baixa registrada por equipe, oficina e identificador do responsável, preservando separados os casos sem execução. Sem deduplicação indevida na soma de encerramentos da ficha + execução via OT.
- [x] Localidades: ranking de edifícios por totais e abertos de OS e OT, com busca e ordenação por OS/OT.
- [x] Fonte exclusivamente pacote de operação oficial já disponibilizado ao cliente: D.rows, bancoOS, sdiRecords, encerradas e estados. Não foram criadas tabelas nem alterados registros.
- [ ] Homologar interface no navegador, conferir contagens e permissões antes da publicação.
- [ ] Integrar futuramente a auditoria completa dos eventos do PostgreSQL à identificação nominal no ranking de usuário; ausência de usuário permanece explicitamente indicada.
- [ ] Concluir a reabertura de OT e OS concluídas via OT com RPC transacional e auditoria própria.

## Entrega 5 — Cadastramento e manuais (13/12/2026)
- [x] Menu Cadastramento com Profissionais, Localidades · edifícios e Acessos. As duas últimas entradas abrem as telas administrativas já integradas com RPC e verificações de Gestor, sem depender da antiga barra de subabas da Administração.
- [x] Localidades preserva operações existentes de cadastro, correção e atribuição de áreas. Atualização da tela após retorno da RPC também funciona no novo ID de navegação 31.
- [x] Acessos preserva solicitações, aprovação, perfis e escopos no ID 19. Usuários sem perfil Gestor não recebem acesso às funções administrativas.
- [x] Manuais com Fluxos rápidos: 8 cartões de procedimento e atalhos internos para usuários, Banco de OS, Kanban, Calendário, finalizar OS/OT, colaboradores, PDF e localização. Botão Finalizar OT abre a página específica já existente. O Manual geral legado permanece acessível.
- [x] Orientação curta de instalação na tela inicial do celular sem afirmar que existe aplicativo nativo; aviso explícito de reabertura de OT ainda não implementada.
- [ ] Homologação visual dos cadastros/links, checagem de permissões reais e validação da origem dos cadastros de Profissionais. Não realizar gravações institucionais de teste sem protocolo controlado.

## Entrega 6 — Reabertura administrativa auditada (13/12/2026)
- [x] Migration SQL V55.82 aplicada ao Supabase de produção: RPC `sgm_reabrir_finalizada`. A implantação cria exclusivamente funções; **não executou nenhuma reabertura**.
- [x] Acesso exclusivo para Gestor ativo, usando auth.uid e validação de role real; chamada anônima revogada, authenticated pode chamar, mas somente Gestor executa a alteração.
- [x] Reabertura de OT concluída: libera OT e todas as OS vinculadas para estado programada, com motivo, controle da revisão, audit trail e preservação dos apontamentos de execução.
- [x] Reabertura de OS concluída via OT: devolve OS a programada e reabre OT, controle de concorrência e auditoria.
- [x] OT cancelada com OS vinculadas pode ser reaberta, impedindo alteração de OT sem OS.
- [x] Bloqueios para OT administrativamente conferida/finalizada, inconsistências de OS, pedido repetido e revisão desatualizada; idempotência baseada em request_id.
- [x] Botão Reabrir na consulta Finalizadas OS/OT para Gestor, justificativa obrigatória (5–500 caracteres) e confirmação. Ponte iframe → host → RPC autenticada → recarga da programação.
- [x] Verificação de privilégios: anon EXECUTE=false; authenticated EXECUTE=true (checagem do Gestor no banco).
- [ ] Homologação de reabertura real sob protocolo controlado, validação de UI em navegador e regressão. Não usar em registros institucionais até a homologação.
- [ ] Auditar nome de responsáveis do ranking pela tabela completa de eventos, corrigir os casos sem usuário identificado.

### Ajustes finais do lote 6
- [x] Menus Execução e Consultas restritos à apresentação das três opções aprovadas em cada grupo; rotas antigas permanecem utilizáveis internamente para evitar perda de funcionalidades.
- [x] Corrigida navegação dos três módulos de Consultas para manter o grupo primário correto, sem expor a guia legada técnica.
- [x] Teste de chamada da função SQL sem autenticação: acesso negado (42501). Consulta de privilégios: anon sem EXECUTE, authenticated autorizado, somente Gestor autenticado executa gravação.
- [ ] Comportamento da interface e reabertura real ainda não homologados. Não promover à produção automaticamente.

- [x] Botão Reabrir não é apresentado para OT cancelada sem qualquer OS vinculada. As 8 OT canceladas atualmente no banco não possuem OS; reabrir uma OT vazia sem demanda definida geraria uma ordem inválida. Este caso permanece pendente de fluxo específico de reassociação de OS.

## Entrega 7 — Conferência integrada e ranking oficial (13/12/2026)
- [x] Identificada divergência do ranking original: dependia de pacote temporário de execução (janela de ±30 dias), não cobria histórico integral nem identificava seguramente o autor de cada encerramento.
- [x] Aplicada migração V55.83: `sgm_ranking_encerramentos` consulta os eventos de auditoria persistidos, relaciona encerramento à OS efetivamente concluída e fornece equipe, oficina e nome do responsável registrado; nenhuma escrita em OS/OT.
- [x] A RPC é somente leitura, autenticação obrigatória + perfil ativo, com acesso anônimo revogado; consulta global para todos os perfis autorizados.
- [x] Frontend passou a consultar essa RPC ao atualizar a programação e a exibir erro explícito se o ranking não estiver disponível; não apresenta contagens incompletas como se fossem totais.
- [x] Validação read-only do PostgreSQL: 128 eventos de encerramento, 66 OS concluídas por execução e 62 encerramentos pela ficha, sem eventos V55.82 de reabertura.
- [ ] Homologação funcional browser das páginas e ações, coerência semanal Kanban/Calendário/PDF, vínculo OS→OT e reabertura com usuário Gestor, sem gravações reais não autorizadas.
- [ ] Conferir indicador de não execução após data programada, principalmente quando OS é deslocada para semana nova: reprogramação deve preservar histórico para aferir atraso original, caso o usuário queira métrica cumulativa.

### Conferência integrada adicional — 13/12/2026
- [x] Validação estrutural: as visões do Kanban, Agenda e Calendário derivam da mesma resposta `sgm_consultar_programacao` por `montarVisoesProgramacao`, sem contagem independente.
- [x] Consulta read-only do planejamento 14–18/12/2026: **86 OT únicas** vinculadas a roteiros, distribuídas de segunda a sexta; nenhuma OT cancelada ou concluída no período. A igualdade entre OT vinculadas e OT distintas indica ausência de duplicidade de OT nos roteiros da semana.
- [x] Auditoria de encerramentos: **128 OS distintas** com 128 eventos de encerramento; **66** com fechamento via execução e **62** encerradas pela ficha; não existem OS duplicadas no fechamento auditado atual.
- [x] Nova RPC `sgm_ranking_encerramentos`: `anon` não executa; `authenticated` executa, com validação de usuário ativo na rotina interna.
- [ ] Não foi executado teste ponta a ponta de interface autenticada ou geração real de PDF; build READY e conferência de SQL não substituem esses testes.

## Entrega 8 — Integração Planejamento/Calendário/Semanal OT (13/12/2026)
- [x] Migração V55.84 aplicada: `sgm_internal.read_bank_os` agora traz `planned_for` e `days_late` diretamente do vínculo OT↔roteiro persistido, sem depender da janela visual dos calendários. Mudança apenas na função de leitura; nenhuma OS/OT alterada.
- [x] Banco de OS usa os dados oficiais para exibir a data de atendimento e os dias de atraso, com validação de campos no adaptador. Regex de data corrigida.
- [x] Indicadores de atraso e fila operacional passam a considerar a data persistida mesmo se a programação sair da janela mostrada no Kanban.
- [x] Kanban e Calendário preservados. Contagem em Calendário e Semanal OT ajustada para não contabilizar OT canceladas como programadas.
- [x] Ao abrir Semanal OT e a janela do relatório aos sábados/domingos, a semana padrão é a próxima segunda a sexta (segunda 14/12/2026 no caso atual).
- [x] Criado submenu **Planejamento → Alterar data OS/OT**: pesquisa OS/OT/local, seleciona dia útil, grava via RPC `SGM_OP_MOVER_DIA` autenticada já existente. OS vinculada acompanha a data da OT; sem OT deve primeiro passar pelo Banco de OS. OT em roteiro aprovado exige reabertura do roteiro no Kanban.
- [x] Manual de fluxos atualizado com link direto ao submenu de alteração de data.
- [x] Conferência de integridade read-only: 3238 OS abertas e 408 vínculos OS/OT antes/depois da migração; nenhuma reabertura V55.82 efetuada; função de consulta não é executável por anon.
- [ ] Homologar interface e fluxo de PDF com usuário autenticado; sem gravações operacionais durante esta entrega.
- [ ] Evolução futura: detectar histórico de atendimento perdido após reprogramação por log de eventos e calcular descumprimento original, independentemente da nova data.

## Entrega 9 — Regressão automatizada não destrutiva (13/12/2026)
- [x] Adicionado `tests/sgm_entrega9_fluxo_integrado.mjs`, com 13 cenários de testes unitários e clientes RPC simulados, sem qualquer conexão com PostgreSQL.
- [x] Coberturas: duplicidade de OS na criação e vinculação, dias não úteis, revisão da OT em movimentação, resposta da RPC, justificativa e ID de requisição na reabertura, conflito de revisão, consistência do Banco de OS, data e atraso persistidos, consultas sem escrita e indisponibilidade explícita do ranking.
- [ ] Execução dos testes no runner Node/CI ainda não confirmada. Comando: `npm test` (ou `node --test tests/sgm_entrega9_fluxo_integrado.mjs`).
- [ ] Homologação autenticada no navegador ainda pendente: fluxos OS→OT→Kanban→Calendário→alteração de data→Semanal OT/PDF→Execução→Consultas.
- [ ] Permissões de Gestor, Supervisor, Encarregado e Colaborador; teste controlado de escrita/reabertura com protocolo e conferência de auditoria.
- [ ] Persistência do histórico original de atraso após remanejamento: pendência funcional, não considerar resolvida apenas com o campo `days_late` atual.
- [ ] Publicação da branch em produção BLOQUEADA até homologação operacional; PR 59 permanece draft.
- Nenhuma OS/OT foi alterada nesta entrega. Testes construídos em torno de RPC simuladas, sem comprovar comportamento real do banco.

## Entrega 10 — Pipeline de regressão e barreira de publicação (13/12/2026)
- [x] Criado `.github/workflows/sgm-regressao.yml` na branch de desenvolvimento. Em `push`, `pull_request` ou execução manual, o GitHub Actions deverá instalar dependências por `npm ci`, executar `npm test` e `npm run build`.
- [x] Pipeline sem secrets de PostgreSQL, com `contents: read`, sem comandos de migração ou deploy. Protege dados institucionais.
- [x] Adicionado resumo no GitHub Actions com aviso de que aprovação dos testes não comprova homologação de interface autenticada.
- [ ] Execução real do workflow ainda **não verificada**: na consulta do commit inicial da configuração nenhum workflow run foi retornado. Não registrar como aprovado antes de obter conclusão `success`.
- [ ] Homologar perfil Gestor, Supervisor, Encarregado e Colaborador em navegador, PDF semanal real e escrita/reversão controlada antes de liberar PR.
- [ ] Preservação histórica das datas anteriores de OS/OT reprogramadas continua pendente; o campo atual de atraso não fornece por si só o histórico de reagendamentos.
- [ ] PR 59 continua **draft**; NÃO promover branch à produção.

## Entrega 11 — Robustez da geração OT e Semanal OT (13/12/2026)
- [x] Corrigida a pré-geração de OT: OS duplicada dentro do mesmo trabalho ou entre trabalhos não é enviada mais de uma vez; tamanho do lote possui limite seguro mesmo para valor inválido.
- [x] Ajustado contador de OT do relatório semanal: utiliza IDs únicos por semana e exclui OT canceladas.
- [x] Mantido o fluxo HTML imprimível, com fallback para download se abertura de nova aba estiver bloqueada e revogação do objeto após disponibilização.
- [x] Criados `tests/sgm_entrega11_relatorio.mjs` (5 casos) e `tests/sgm_entrega11_geracao_ot.mjs` (5 casos), ambos sem conexão com dados institucionais.
- [ ] Executar CI e comprovar aprovação: nenhum workflow run foi localizado nas consultas realizadas após a criação da rotina.
- [ ] Teste autenticado de janela de impressão/Salvar como PDF; verificar A4 paisagem, contagens, filtro por equipe/oficina, ausência de OT canceladas.
- [ ] Preservação histórica da primeira programação e registros de atraso ainda requer implementação de dados persistentes; não considerar concluída.
- [ ] Sem merge e sem publicação. Nenhuma OS/OT ou tabela foi alterada por esta entrega.

## Pré-homologação integrada — 13/12/2026

**Classificação: NÃO APTO PARA HOMOLOGAÇÃO.** A regressão técnica local e o
GitHub Actions passaram. Faltam sessões autenticadas com perfis fictícios
no navegador para validar os fluxos e a impressão de ponta a ponta.

### Ambiente e resultados

- Branch `feat/sgm-fluxo-simplificado-etapa1-20261213`. Base recebida
  `c0c5fdc0e676ff70236d7f3795dc787cdb0978ec`. PR #59 aberto em draft.
- `npm ci` instalou 33 pacotes e informou zero vulnerabilidades. A árvore
  instalada foi verificada com `npm ls --all --omit=optional`.
- Baseline `npm test`: 359 testes, 345 aprovados, 14 reprovados. Após os
  ajustes: **361 aprovados, zero reprovados e zero pulados**.
- PostgreSQL 17 descartável: **20 arquivos SQL com rollback aprovados**.
  A fixture estrutural de Auth foi preparada à parte. O banco descartável
  recebeu somente esquema e dados fictícios de teste.
- Importador offline: 5 aprovados e 1 pulado. A pré-verificação preventiva
  dos arquivos candidatos ao commit passou. `npm run build` passou com
  aviso do Vite sobre tamanho de pacote. Verificados 13 vínculos para
  recursos compilados em quatro páginas e compilados 13 scripts inline
  do HTML de referência sem erro de sintaxe.
- GitHub Actions do commit de origem: falharam o job de regressão e as duas
  verificações preventivas. Os logs apontaram falhas na suíte JavaScript.
  No commit técnico `4964f1c`, passaram os jobs de regressão e de
  verificação preventiva em push e pull request. [Regressão](https://github.com/juniortfa-prog/sgm-seinfra-ufg/actions/runs/49176923967) e [verificação preventiva](https://github.com/juniortfa-prog/sgm-seinfra-ufg/actions/runs/49176923973).
- Vercel: a prévia do commit de origem apareceu como `READY`. Nenhuma
  operação de produção, merge ou migração institucional foi executada.
  A [prévia do commit técnico](https://vercel.com/jr-martins/sgm-seinfra-ufg/7PksAdMPyCvXYXNqcQDYmtfKsEog)
  passou. O PR #59 permaneceu em draft.

### Cobertura e pendências funcionais

| Área | Evidência técnica | A validar no navegador com dados fictícios |
| --- | --- | --- |
| Banco de OS | Contrato de abertas, data/atraso persistidos, marcação de novas, exclusão de duplicadas, geração SQL e vinculação com revisão em mock | Busca, filtros, paginação e vínculo a uma OT existente |
| Kanban e Calendário | Modelo compartilhado e testes SQL de mudança de dia, reabertura de roteiro e limites de escopo | Coerência visual de contagens, fila sem data e OT canceladas após mover |
| Semanal OT | Abertura dinâmica, quatro semanas futuras disponíveis, filtro e conteúdo do HTML de impressão, A4 paisagem, contagem por OT única, exclusão de canceladas | Salvar PDF e comparar a paginação e as OS com a tela |
| Execução | Testes SQL de conclusão individual e em lote, impedimento, revisão, idempotência e fluxo institucional; reabertura administrativa coberta por mock de revisão e justificativa | Reabertura de OS/OT, trilha, estado e indicadores de ponta a ponta |
| Consultas e Resultados | Contrato da consulta e erro explícito do ranking; verificações dos indicadores e filtros | Comparar status, rankings por equipe/oficina/responsável e localidades entre sessões com os mesmos filtros |
| Cadastramento e permissões | Testes de RLS, Colaborador, acesso, área e privilégios padrão | Navegação e autorização por operação como Gestor, Supervisor, Encarregado, Colaborador e Secretaria de OS |

### Correções

- O contador semanal rejeitava datas ISO válidas por escapar duas vezes
  a expressão regular. A contagem e o HTML imprimível agora eliminam OTs
  duplicadas e omitem semanas ou grupos compostos só por canceladas.
- O controle da emissão semanal usa somente roteiros com OTs válidas.
  O seletor mostra o horizonte de quatro semanas a partir da semana
  operacional e preserva a consulta a semanas com programação efetiva.
- Os testes de navegação e programação foram alinhados ao fluxo aprovado:
  criação no Banco de OS e programação semanal de OTs existentes no Kanban.
- A migration `20261213230359_sgm_historico_reprogramacao.sql` preserva
  datas anteriores e novas no evento de agenda. O Banco de OS exibe
  primeira data recuperável, data atual, mudanças confirmadas e dias
  decorridos após o prazo anterior no momento da mudança. Eventos legados
  são recuperados quando os roteiros ainda existem. Lacunas são marcadas
  como histórico incompleto e não são contabilizadas como mudanças
  confirmadas. O atraso apresentado por mudança se refere à programação
  da OT e não equivale à comprovação de SLA por OS.
- A migration foi validada só no banco descartável e precisa de revisão
  e autorização antes de qualquer aplicação institucional.

## Homologação tela a tela — Visão Geral / Diagnóstico (13/12/2026)
- [x] Aprovados pelo gestor: Resumo do plano e tela Resultados; manter ambos sem alterações de layout.
- [x] Simplificado Diagnóstico (subaba 1): ocultação da faixa superior de indicadores redundantes e retirada dos cinco cartões iniciais e dos três cartões finais da seção Atenção da gestão.
- [x] Removido o quadro azul “Onde está o demonstrativo completo das OS?” e seu atalho, sem excluir os dados operacionais ou o menu Resultados.
- [x] Análises detalhadas por oficina, prioridade, território, categoria e situação preservadas para não retirar ferramentas de consulta sem validação.
- [ ] Validar visualmente Diagnóstico no preview gerado pelo novo commit, incluindo navegação Resumo do plano → Diagnóstico → Resultados.
- [ ] Divergência de 110 encerradas no resumo estático versus 128 eventos auditados: **pendente de reconciliação da fonte**, sem manipulação artificial de números.
- [ ] Confirmar testes automatizados e READY do novo deployment. PR #59 permanece draft, sem merge e sem publicação em produção.

## Homologação visual — padronização de títulos da Visão Geral (13/12/2026)
- [x] Resumo do Plano aprovado como referência de identidade visual do cabeçalho.
- [x] Diagnóstico e Resultados passam a usar a mesma hierarquia (eyebrow “SEINFRA · CONTROLE DE ATENDIMENTOS”, título destacado e alinhamento das ações à direita).
- [x] Não foram alterados indicadores, filtros, conteúdo dos Resultados ou registros PostgreSQL. Layout responsivo mantido.
- [ ] Conferir renderização real das três subabas na nova prévia antes de aprovar todo o menu.
- [ ] Divergência de 110/128 OS concluídas permanece em apuração, não declarar resolvida.

## Homologação — menu Planejamento: padronização visual de cabeçalhos (13/12/2026)
- [x] Por orientação do Gestor, adotado em todas as oito páginas o padrão de título aprovado na Visão Geral (identificação institucional, título destacado, controles alinhados).
- [x] Abrangência: Mobilização, Banco de OS, Kanban, Calendário, Alterar data OS/OT, Semanal OT, Viagens, Sem localização.
- [x] Mudança somente de apresentação, preservando filtros, menus, dados, indicadores e funções operacionais.
- [ ] Conferir as oito telas na nova prévia antes de aprovar o menu Planejamento.
- [ ] Visão Geral: aparência aprovada pelo Gestor; divergência histórica 110/128 continua em investigação.

## Homologação Planejamento — Mobilização e Banco de OS (13/12/2026)
- [x] Mobilização aprovada pelo Gestor em navegação/visual; posição dentro de Planejamento mantida provisoriamente até aprovação da sequência geral.
- [x] Banco de OS: retirada da faixa de indicadores redundantes (abertas, disponíveis, vinculadas, semanas anteriores, novas e selecionadas). Mantido **somente** cartão de OS atrasadas, clicável para filtrar.
- [x] Retirada a explicação extensa do cabeçalho e o rodapé “exibindo X de Y / disponíveis / vinculadas”, substituído por quantidade simples de OS pendentes neste filtro e paginação.
- [x] Criado filtro por **Equipe** ao lado de Localidade, Edificação, Oficina e Situação.
- [x] Tabela mais compacta: OS, local/equipe, serviço/oficina, prazo e OT, com histórico recolhível e identificação NOVA quando aplicável. OS vinculadas não podem ser vinculadas novamente.
- [x] Botões para gerar OT e adicionar a OT existente preservados; dados do banco não foram modificados.
- [ ] Inspecionar layout no navegador e validar números/reprogramação com o Gestor.
- [ ] Verificar no ambiente de preview o resultado do pipeline npm test/build; não considerar apenas parse JS como homologação.
- [ ] Após homologação do Banco OS, avaliar ordenação operacional (atrasadas antes das demais) e posição definitiva de Mobilização.

## Homologação Planejamento → Kanban — 13/12/2026
- [x] Título do Kanban já incluído na padronização geral do Planejamento.
- [x] Restaurado botão “Gerar programação da semana”: o cálculo contempla propostas de **novas OT provenientes de OS sem vínculo** e **OT existentes**, com contagens reunidas no botão e confirmação explícita antes de qualquer gravação. O host já implementava `SGM_OP_GERAR_SEMANA` para ambos os tipos; a ponte enviava apenas `novas: []` e impedia a criação em lote.
- [x] A criação de novas OT usa somente OS oficiais ainda abertas e sem vínculo na visão Banco de OS; deduplicação da seleção, revisão de OT existente, limitação de 300 por tipo e validação definitiva pelas RPC do PostgreSQL.
- [x] Dragstart autorizado no Kanban interrompe o handler legado, evitando atualização local que não seria persistida. Mensagens de tooltip informam falta de permissão ou necessidade de reabertura do roteiro aprovado.
- [ ] Validar comportamento real do arraste em navegador autenticado; **não** afirmar resolvido sem homologação de arrastar, soltar, recarregar e conferir data no Calendário.
- [ ] Gerar programação semanal fictícia no banco **isolado**, verificando idempotência, falha parcial, filtros, ausência de duplicidade, segunda a sexta e aprovação do roteiro.
- [ ] Preview Vercel ainda não atualizado devido ao limite diário de deploy; alterações apenas no GitHub, PR #59 draft. Produção não alterada.

## Homologação Planejamento → Alterar data OS/OT (14/12/2026)
- [x] Cabeçalho padronizado ao modelo da Visão Geral; tratamento especial porque a subaba 32 usa uma sub-renderização do Calendário e poderia herdar título “Calendário”.
- [x] Número da OT clicável para expandir relação integral das OS associadas, com número e descrição do serviço.
- [x] Filtros de Equipe, Localidade, Oficina, Situação e busca por OT/OS/prédio/serviço.
- [x] Visão padrão contempla **todas as OT carregadas do PostgreSQL**, inclusive concluídas/canceladas somente para consulta. Contagem e paginação de 40 sem truncamento artificial em 100.
- [x] Layout de controles e tabela reorganizado; botão de data preserva regras do backend, revisão do roteiro e prevenção de escrita em OT concluída/cancelada.
- [ ] Conferir se a consulta inicial carrega todo o acervo pretendido: a página não pode exibir OT que o endpoint de origem não retornou; 87 é possível total de OT atualmente carregadas, não prova cobertura histórica integral.
- [ ] Validação funcional autenticada (filtros, detalhamento e alteração em ambiente isolado), CI e preview atualizados ainda pendentes. Limite diário Vercel impediu novo preview.
- [ ] Alterações apenas em PR #59 draft, sem publicação em produção.

## Homologação Planejamento → Semanal OT (14/12/2026)
- [x] Gestor aprovou a apresentação, os indicadores e o PDF semanal; nenhuma mudança intencional no design/estrutura do relatório imprimível.
- [x] Inserido filtro **Campus / localidade**, mantendo filtros Semana/Equipe/Oficina, com valores derivados das OS oficiais (campo `site`) e não do nome da equipe.
- [x] Filtro de localidade aplicado à consulta por dia, às propostas, totais de OT e habilitação de impressão (somente roteiros pertinentes).
- [x] No modal PDF, campo Localidade criado dinamicamente e opção selecionada transportada do Semanal OT; na construção do PDF, OT são selecionadas pelo campus das OS vinculadas.
- [x] CSS responsivo para quatro filtros. Título já estava abrangido pela padronização do Planejamento.
- [x] Acrescentados dois testes de regressão: duas OT da mesma equipe e de campi distintos e comportamento padrão sem filtro.
- [ ] Executar `npm test`, `npm run build` e homologar visualmente filtro e PDF autenticados em preview atualizado.
- [ ] Sem novo deploy enquanto perdurar o bloqueio diário Vercel; código apenas no PR #59 draft, sem merge nem alteração dos registros operacionais.

## Homologação Planejamento → Sem localização (13/12/2026)
- [x] Identificado problema do modelo legado: a página mostrava 334 OS arquivadas, gráficos de motivos de revisão e duplicidades, sem atuar como fila de OS que impedem a geração de OT.
- [x] Substituído o painel por **Regularizar OS pendentes**, derivado das OS abertas da fonte oficial `bancoOS`; exibe somente registros com campus, edifício não confirmado, equipe ou oficina sem definição. Não mistura OS concluídas nem registros apenas historicamente arquivados.
- [x] Pesquisa por OS, local e serviço; filtro pelo campo pendente; tabela simplificada com os elementos faltantes, paginação de 35.
- [x] Ação “Corrigir local” reaproveita a RPC auditada `sgm_corrigir_local_os` e o formulário territorial já existente. A equipe continua vinculada ao campus pela regra atual.
- [x] Ações “Concluir / cancelar” usam `sgm_encerrar_os_ficha`: `executada` para trabalho realizado e `sem_execucao` para encerramento justificado sem execução, com motivo, data e confirmação. Não equivale a excluir registro ou cancelar OT vinculada.
- [x] Papel Gestor/Supervisor exigido para encerrar; RPC confere novamente e recusa fechamento de OS vinculada a OT aberta.
- [ ] **PENDÊNCIA FUNCIONAL:** edição individual de oficina e equipe, além de outros atributos administrativos, requer nova API/RPC protegida e auditada, atualmente inexistente; não anunciar que esses campos já são editáveis. O catálogo e a classificação devem manter o dado original preservado e registrar versões anteriores.
- [ ] Quando a OS for regularizada, confirmar sua saída da fila e sua elegibilidade para gerar OT no Banco de OS.
- [ ] Homologar em banco isolado e validar preview; sem mexer nos dados de produção. A Vercel atingiu o limite diário de preview.

## Homologação Execução → Finalizar OS (13/12/2026)
- [x] Gestor validou pesquisa, filtros por situação/equipe/oficina, abertura de ficha completa e paginação (3.276 OS encontradas no teste relatado; 41 páginas).
- [x] Adicionado filtro **Campus / localidade** a partir do campo `site` real de cada OS, independente da equipe e da oficina.
- [x] Ajustada a sub-renderização que herdava cabeçalho da tela OT: título **Finalizar OS**, identificação `SEINFRA · EXECUÇÃO DA MANUTENÇÃO` e estilo do Resumo do Plano.
- [x] Filtros compactados em cartão responsivo; tabela com coluna de ação curta e botão "Abrir ficha →" próximo aos dados, preservando a ficha e as RPC de baixa existentes.
- [x] Sintaxe JS parseada sem erro; nenhuma gravação executada no PostgreSQL e nenhuma alteração na produção.
- [ ] Homologação visual e funcional com preview atualizado, especialmente cabeçalho, campo Campus e abertura da ficha.
- [ ] Funcionalidades de baixa/encerramento permanecem pendentes de testes em base isolada.

## Homologação Execução → Finalizar OT (13/12/2026)
- [x] Gestor exigiu que a tela mostre **todas as OT**, não apenas aquelas com roteiros liberados e vencidos.
- [x] Removido o filtro restritivo da listagem: agora consulta todas as OT do pacote oficial carregado em `sdiRecords`, incluindo criadas sem programação, planejadas, programadas, encerradas e canceladas.
- [x] Adicionados pesquisa por OT/prédio/serviço, filtro de situação, campus, dia, equipe e oficina e paginação de 40.
- [x] Mantida conclusão de OT apenas para registros elegíveis: roteiro válido, não concluída/cancelada, liberação e data até hoje; caixas de seleção desabilitadas no restante.
- [x] Contagens de todas as OT e aptas à conclusão separadas; título institucional padronizado para Finalizar OT.
- [ ] **Cobertura integral:** conferir se as OT históricas encerradas fora do intervalo consultado por `sgm_consultar_programacao` aparecem; o pacote atual carrega roteiros dentro de janela e OT sem roteiro. Se não, criar consulta institucional read-only de todas as OT, sem usar leitura que contorne RLS. Não alegar "todas as OT do PostgreSQL" antes dessa checagem.
- [ ] Homologar com usuário real somente para leitura; conclusão/reabertura exclusivamente em banco isolado e com auditoria. Testes de integração e novo deployment pendentes.

## Homologação Execução → Finalizadas OS/OT (13/12/2026)
- [x] Gestor aprovou funcionalidades existentes; pediu somente diagramação e padronização do título.
- [x] Mantidos filtros, paginação, consulta, ficha e reabertura auditada; removido título interno duplicado e preservado cabeçalho institucional que já é injetado pela ponte da Execução.
- [x] Reorganizados filtros, espaçamento, tabela e ações para melhor leitura em desktop e telas pequenas, sem mudança de regras de negócio ou dados.
- [ ] Conferir visualmente em preview atualizado antes de dar homologação técnica como concluída.

## Homologação Consultas → três subabas (13/12/2026)
- [x] Gestor optou por **não revisar regras de negócio, filtros nem indicadores** do menu Consultas neste ciclo; somente títulos/diagramação.
- [x] Aplicada identidade visual do Resumo do Plano nas subabas Status de OS/OT, Ranking de encerramento, Localidades OS/OT; identificação institucional SEINFRA · CONSULTAS DA MANUTENÇÃO.
- [x] Títulos internos duplicados removidos da apresentação, espaçamento/tabelas harmonizados e melhor resposta mobile. Sem alterações no PostgreSQL ou regras operacionais.
- [ ] Conferir visualmente em preview atualizado (deploy indisponível no momento); produção segue inalterada.
- [ ] Avançar ao menu Cadastramento: Profissionais, Localidades/Edifícios e Acessos.

## Homologação Cadastramento → Acessos (13/12/2026)
- [x] Solicitado editar usuários já aprovados: trocar perfil entre Supervisor, Encarregado, Colaborador e Secretaria de OS; alterar combinações de Equipe 1/Equipe 2 e Oficina. Também preservado perfil Técnico da Ronda, vinculado por Área.
- [x] Interface: botão “Alterar perfil / equipe / oficina” somente nas contas diferentes da própria e não Gestor; formulário com perfil e matriz multi-equipe/multi-oficina; botão de confirmação de duas etapas.
- [x] Cliente e host: RPC `sgm_alterar_perfil_escopos`; atualiza dados carregados do PostgreSQL após sucesso; não faz edição local fictícia.
- [x] Segurança na migration: só Gestor autenticado pode editar; proibido editar próprio acesso ou contas Gestor e proibido atribuir Gestor; e-mail particular não pode adquirir perfis incompatíveis; escopos obrigatórios/validados; revoga permissões anteriores; audita valores anteriores e novos em `sgm_access_events`.
- [x] Ao sair do perfil Técnico, revoga vínculo de áreas da ronda; ao entrar como Técnico, utiliza vínculo de áreas (sem equipe/oficina).
- [x] Criada migration `20261214002000_sgm_alterar_perfil_escopos.sql` no PR, sem aplicar ao banco operacional.
- [x] Criados testes automatizados em `tests/sgm_edicao_acessos.test.mjs` (validação de perfil, equipe, oficina e chamada RPC).
- [ ] Executar testes e revisão de segurança/SQL em banco isolado, incluindo RLS/perfis reais; migration ainda **não aplicada à produção**.
- [ ] Publicar preview atualizado, testar a matriz, confirmar atualização entre sessões/perfis. Não publicar nem aplicar migration sem homologação.
