import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { situacaoPredio, ordenarPredios, agruparItens, progresso, validarMarca, montarMarca, iniciarRonda, marcarItem } from '../src/sgm_ronda_dados.mjs';
import { emergenciaSugerida, executarRonda, carregarRondas } from '../src/sgm_ronda_gestao.mjs';
import { executarAdmin } from '../src/sgm_admin_nuvem.mjs';
import { validarSolicitacao, validarDecisao, PERFIS_PEDIDO } from '../src/sgm_acesso.mjs';

const ler = c => readFileSync(new URL(c, import.meta.url), 'utf8');
const mig = ler('../supabase/migrations/20261208200000_sgm_v5546_ronda.sql');
const DIA = 86400000, agora = Date.parse('2026-12-08T12:00:00Z');
const C = '11111111-2222-4333-8444-555555555555';

test('migration: 50 itens do Anexo A, temas, perfil técnico e tabelas fechadas', () => {
  const itens = mig.split('INSERT INTO public.sgm_ronda_itens')[1].split(';\n')[0];
  assert.equal((itens.match(/^\s+\(\d+,'/gm) ?? []).length, 50);
  assert.ok(!itens.includes("'Pedreiro'::") && itens.includes("ARRAY['Alvenaria','Pintura/Gesso']::text[]"));
  for (const t of ['sgm_area_tecnicos', 'sgm_ronda_itens', 'sgm_rondas', 'sgm_ronda_marcas', 'sgm_ronda_solicitacoes']) {
    assert.ok(mig.includes(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY`), t);
  }
  assert.ok(!/GRANT (SELECT|INSERT|UPDATE|DELETE)/.test(mig));
  assert.match(mig, /CHECK \(role = ANY \(ARRAY\['gestor','supervisor','encarregado','secretaria_os','colaborador','tecnico'\]\)\)/);
  assert.match(mig, /CREATE UNIQUE INDEX sgm_area_tecnicos_um_ativo ON public\.sgm_area_tecnicos\(area_id\) WHERE fim IS NULL/);
  assert.match(mig, /CREATE UNIQUE INDEX sgm_rondas_uma_em_andamento/);
  assert.ok(!/INSERT INTO public\.sgm_area_tecnicos\s*\(/.test(mig.split('CREATE FUNCTION')[0]), 'nenhum técnico pré-cadastrado');
  assert.match(mig, /v_os := sgm_internal\.register_order\(p_campaign_id/);
  assert.match(mig, /UPDATE public\.sgm_area_tecnicos SET fim = now\(\), encerrado_por = v\s+WHERE user_id = p_user_id AND fim IS NULL/);
});

test('situação do prédio por tema (a Completa vale para todos)', () => {
  const p = { ultimas: { hidraulica: new Date(agora - 2 * DIA).toISOString(), completa: new Date(agora - 50 * DIA).toISOString() } };
  assert.deepEqual(situacaoPredio(p, 'hidraulica', agora).tipo, 'em_dia');
  assert.equal(situacaoPredio(p, 'eletrica', agora).texto, 'Ronda há 50 dias');
  assert.equal(situacaoPredio({ ultimas: {} }, 'civil', agora).tipo, 'nunca');
  assert.equal(situacaoPredio({ ultimas: { civil: new Date(agora).toISOString() } }, 'civil', agora).texto, 'Em dia · hoje');
  const ord = ordenarPredios([{ nome: 'B', ultimas: { civil: new Date(agora - DIA).toISOString() } }, { nome: 'A', ultimas: {} },
    { nome: 'C', ultimas: { civil: new Date(agora - 90 * DIA).toISOString() } }], 'civil', agora);
  assert.deepEqual(ord.map(x => x.nome), ['A', 'C', 'B']);
});

test('checklist: grupos por ambiente, progresso e validação das marcas', () => {
  const itens = [{ id: 1, ambiente: 'Área externa' }, { id: 5, ambiente: 'Área externa', marca: { situacao: 'ok' } }, { id: 17, ambiente: 'Sanitários' }];
  assert.deepEqual(agruparItens(itens).map(g => [g.ambiente, g.lista.length, g.marcados]), [['Área externa', 2, 1], ['Sanitários', 1, 0]]);
  assert.deepEqual(progresso(itens), { total: 3, marcados: 1, faltam: 2, completo: false });
  assert.equal(validarMarca({ situacao: 'ok' }), null);
  assert.match(validarMarca({ situacao: 'x' }), /Marque/);
  assert.match(validarMarca({ situacao: 'abrir_os', descricao: 'Vazando bastante', oficina: 'Hidráulica' }), /local/);
  assert.match(validarMarca({ situacao: 'risco', local: 'Sala 1', descricao: 'curto', oficina: 'Hidráulica' }), /10 caracteres/);
  assert.match(validarMarca({ situacao: 'risco', local: 'Sala 1', descricao: 'Fio exposto na parede', oficina: 'Pedreiro' }), /oficina/);
  assert.deepEqual(montarMarca({ situacao: 'reparado', feito: '  troquei  a lâmpada ', local: 'x' }), { situacao: 'reparado', feito: 'troquei a lâmpada' });
  assert.deepEqual(montarMarca({ situacao: 'ok', feito: 'x' }), { situacao: 'ok' });
});

test('chamadas do técnico vão às RPCs certas; erro do banco sem o prefixo SGM:', async () => {
  const chamadas = [];
  const client = { rpc: async (n, a) => { chamadas.push([n, a]); return n === 'sgm_ronda_marcar' ? { error: { message: 'SGM: esta ronda ja foi encerrada' } } : { data: { id: 'r1' } }; } };
  await iniciarRonda(client, 7, 'hidraulica', '  Térreo ');
  assert.deepEqual(chamadas[0], ['sgm_ronda_iniciar', { p_edificacao: 7, p_tema: 'hidraulica', p_pavimento: 'Térreo' }]);
  await assert.rejects(marcarItem(client, 'r1', 17, { situacao: 'ok' }), e => !/^SGM:/.test(e.message));
});

test('gestão: emergência sugerida e pedidos de Criar OS e Descartar', async () => {
  assert.equal(emergenciaSugerida({ prioridade: 'A avaliar', item: 'Iluminação' }), '');
  assert.equal(emergenciaSugerida({ prioridade: 'Emergencial', item: 'Ralos e cheiro de esgoto', oficina: 'Hidráulica' }), 'Esgoto obstruído / retorno');
  assert.equal(emergenciaSugerida({ prioridade: 'Emergencial', item: 'Iluminação', oficina: 'Elétrica' }), 'Iluminação de circulação');
  assert.equal(emergenciaSugerida({ prioridade: 'Emergencial', item: 'Corrimãos', oficina: 'Serralheria' }), 'Risco à segurança — vistoria imediata');
  const chamadas = [];
  const client = { rpc: async (n, a) => { chamadas.push([n, a]);
    if (n === 'sgm_ronda_decidir_solicitacao') return { data: { os_id: 'SGM-2026-0009', team: 'Equipe 2', hierarchy: 'H3' } };
    if (n === 'sgm_ronda_solicitacoes') return { data: [{ id: 1, prioridade: 'Emergencial', item: 'Iluminação', oficina: 'Elétrica' }] };
    return { data: { areas: [] } }; } };
  let r = await executarRonda(client, C, { acao: 'decidir', id: 1, decisao: 'criar_os', oficina: 'Elétrica', emergencia: '' });
  assert.equal(r.os.os_id, 'SGM-2026-0009'); assert.match(r.mensagem, /SGM-2026-0009/);
  assert.deepEqual(chamadas[0][1].p_decisao, { acao: 'criar_os', oficina: 'Elétrica', emergencia: null });
  assert.equal(r.dados.solicitacoes[0].emergencia_sugerida, 'Iluminação de circulação');
  r = await executarRonda(client, C, { acao: 'decidir', id: 1, decisao: 'descartar', motivo: 'curto' });
  assert.match(r.erro, /mínimo 10/);
  r = await executarRonda(client, C, { acao: 'decidir', id: 1, decisao: 'criar_os', oficina: 'Pedreiro' });
  assert.equal(r.erro, 'Oficina inválida.');
  r = await executarRonda(client, C, { acao: 'apagar' });
  assert.equal(r.erro, 'Pedido inválido.');
  const d = await carregarRondas(client, { tema: 'piscina', dias: 9999 });
  assert.deepEqual(chamadas.at(-1), ['sgm_ronda_painel', { p_tema: null, p_dias: 30 }]);
  assert.ok(Array.isArray(d.motivos));
});

test('Áreas: vincular técnico só com área e usuário válidos', async () => {
  const chamadas = [];
  const client = { rpc: async (n, a) => { chamadas.push([n, a]); return n === 'sgm_ronda_tecnicos_areas' ? { data: { tecnicos: [], vinculos: [], historico: [] } } : { data: { areas: [], edificacoes: [] } }; } };
  let r = await executarAdmin(client, C, { acao: 'vincular', secao: 'areas', area_id: '03', user_id: C });
  assert.match(r.mensagem, /Área 03/);
  assert.deepEqual(chamadas.find(c => c[0] === 'sgm_ronda_vincular_tecnico')[1], { p_area: '03', p_user: C });
  assert.deepEqual(r.dados.tecnicos, { tecnicos: [], vinculos: [], historico: [] });
  r = await executarAdmin(client, C, { acao: 'vincular', secao: 'areas', area_id: '3', user_id: 'x' });
  assert.match(r.erro, /área e o técnico/);
  r = await executarAdmin(client, C, { acao: 'vincular', secao: 'acessos', area_id: '03' });
  assert.equal(r.erro, 'Pedido inválido.');
});

test('pedido de acesso do técnico: e-mail pessoal, sem oficina; aprovação sem escopo', () => {
  assert.ok(PERFIS_PEDIDO.tecnico);
  const d = validarSolicitacao({ nome: 'Carlos Silva', email: 'carlos@gmail.com', senha: 'abc12345', senha2: 'abc12345', perfil: 'tecnico', oficinas: [] });
  assert.equal(d.perfil, 'tecnico');
  assert.throws(() => validarSolicitacao({ nome: 'Carlos Silva', email: 'carlos@gmail.com', senha: 'abc12345', senha2: 'abc12345', perfil: 'encarregado', oficinas: ['Elétrica'] }), /@ufg\.br/);
  assert.deepEqual(validarDecisao({ decisao: 'aprovar', perfil: 'tecnico', escopos: [{ team: 'Equipe 1', office: 'Elétrica' }] }).p_scopes, []);
});

test('telas: /campo/ do técnico, menu Rondas em Execução e técnico por área', () => {
  const campo = ler('../src/sgm_campo.mjs'), html = ler('../campo/index.html'), ponte = ler('../src/sgm_operacao_ponte.mjs'), op = ler('../src/sgm_operacao.mjs');
  assert.match(campo, /if \(s\.role === 'tecnico'\) abrirRonda\(\); else abrir\(\);/);
  assert.ok(html.includes('<section id="ronda" hidden></section>') && html.includes('Técnico de manutenção'));
  assert.ok(!/innerHTML/.test(ler('../src/sgm_ronda_campo.mjs')));
  assert.match(ponte, /const podeRondas = \(\) => \['Gestor', 'Supervisor'\]\.includes\(papelRotulo\);/);
  assert.match(ponte, /render = function \(\.\.\.args\) \{ const r = renderOriginal\.apply/);
  assert.ok(ponte.includes("[['solicitacoes', `Solicitações da ronda") && ponte.includes("['painel', 'Rondas por área']"));
  assert.ok(ponte.includes('data-sgma-tec='));
  assert.match(op, /m\.type === 'SGM_OP_RONDA' && PERFIS_RONDA_GESTAO\.includes\(s\.role\)/);
  assert.match(op, /if \(sessao\?\.baseNova\) \{ void recarregarBase\(\)/);
  const html_linhas = ponte.split('\n').filter(l => l.includes('<') && !l.includes('marcarRonda(') && !l.includes('marcarMsg('));
  assert.ok(!html_linhas.some(l => /\$\{(s|a|p|r|x|v)\.(edificacao|local|item|descricao|tecnico|motivo|nome|quem|oficina|pavimento|os_id)\}/.test(l)), 'texto do banco sempre passa por h()');
});
