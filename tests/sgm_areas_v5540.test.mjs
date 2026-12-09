import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  rotuloArea, contarPorArea, filtrarPredios, validarPredio, montarPredio, mudou, listarAreas, salvarPredio,
} from '../src/sgm_areas.mjs';
import { edificacoesPorLocal, filtrarEdificacoes, listarEdificacoesNovas } from '../src/sgm_os_nova.mjs';

const ler = c => readFileSync(new URL(c, import.meta.url), 'utf8');
const mig = ler('../supabase/migrations/20261208120000_sgm_v5540_areas_manutencao.sql');
const areas = [{ id: '01', campus: 'Câmpus Samambaia', quadras: 'Quadras K, B, C e parte da A' }, { id: '09', campus: 'Câmpus Colemar', quadras: 'Quadras 62 e 68' }];
const predios = [
  { id: 1, area_id: '01', catalog_building_id: '90', nome: 'Reitoria', na_ronda: true, localizacao_a_confirmar: false, motivo_fora_ronda: null, revisao: 1 },
  { id: 2, area_id: '09', catalog_building_id: null, nome: 'Guarita – 235', na_ronda: true, localizacao_a_confirmar: false, motivo_fora_ronda: null, revisao: 1 },
  { id: 3, area_id: '01', catalog_building_id: '82', nome: 'Caixa Econômica Federal', na_ronda: false, localizacao_a_confirmar: true, motivo_fora_ronda: 'Agência', revisao: 2 },
  { id: 4, area_id: null, catalog_building_id: '198', nome: 'Edificação não identificada', na_ronda: true, localizacao_a_confirmar: false, motivo_fora_ronda: null, revisao: 1 },
];

test('pré-cadastro: 10 áreas, 241 prédios, 204 ligados ao catálogo, sem técnico', () => {
  const linhas = mig.split('\n').filter(l => /^\s+\('\d{2}',('[^']*'|NULL),'.*,(true|false),\d+\)[,;]?$/.test(l));
  assert.equal(linhas.length, 241);
  assert.equal(linhas.filter(l => /^\s+\('\d{2}',NULL,/.test(l)).length, 37);
  const ids = linhas.map(l => l.match(/^\s+\('\d{2}','([^']*)'/)?.[1]).filter(Boolean);
  assert.equal(new Set(ids).size, 204);
  assert.ok(mig.includes("('07','154','Administração'") && mig.includes("('08','190','Administração'"));
  assert.ok(!/t[eé]cnico_id|technician/i.test(mig.split('INSERT INTO public.sgm_area_edificacoes')[1]));
  assert.equal((mig.match(/\('\d{2}','Câmpus (Samambaia|Colemar)'/g) ?? []).length, 10);
  assert.ok(!mig.includes('Ǫ'));
});

test('tabelas fechadas e funções liberadas só para authenticated', () => {
  for (const t of ['sgm_areas_manutencao', 'sgm_area_edificacoes', 'sgm_ronda_eventos']) assert.ok(mig.includes(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY`), t);
  assert.ok(/REVOKE ALL ON public\.sgm_areas_manutencao, public\.sgm_area_edificacoes, public\.sgm_ronda_eventos\s+FROM PUBLIC, anon, authenticated/.test(mig));
  assert.ok(!/GRANT (SELECT|INSERT|UPDATE|DELETE)/.test(mig));
  assert.ok(!/\beval\b/.test(ler('../src/sgm_admin_nuvem.mjs')));
});

test('resumo por área, filtros e busca sem acento', () => {
  const c = contarPorArea(areas, predios);
  assert.deepEqual(c.get('01'), { total: 2, fora: 1 });
  assert.deepEqual(c.get(''), { total: 1, fora: 0 });
  assert.deepEqual(filtrarPredios(predios, { filtro: '01' }).map(p => p.id), [1, 3]);
  assert.deepEqual(filtrarPredios(predios, { filtro: 'novos' }).map(p => p.id), [2]);
  assert.deepEqual(filtrarPredios(predios, { filtro: 'fora' }).map(p => p.id), [3]);
  assert.deepEqual(filtrarPredios(predios, { filtro: 'sem-area' }).map(p => p.id), [4]);
  assert.deepEqual(filtrarPredios(predios, { filtro: 'confirmar' }).map(p => p.id), [3]);
  assert.deepEqual(filtrarPredios(predios, { busca: 'economica caixa' }).map(p => p.id), [3]);
  assert.equal(rotuloArea(areas[1]), 'Área 09 · Colemar · Quadras 62 e 68');
  assert.equal(rotuloArea(areas[1], { curto: true }), 'Área 09 · Colemar');
  assert.equal(rotuloArea(null), 'Sem área');
});

test('validação, montagem e detecção de mudança', () => {
  assert.match(validarPredio({ nome: 'X', area_id: '01' }), /nome/);
  assert.match(validarPredio({ nome: 'Galpão', area_id: '' }, { novo: true }), /área/);
  assert.equal(validarPredio({ nome: 'Reitoria', area_id: null, catalog_building_id: '90' }), null);
  assert.match(validarPredio({ nome: 'Guarita', area_id: null, catalog_building_id: null }), /área/);
  assert.match(validarPredio({ nome: 'Caixa', area_id: '01', na_ronda: false, motivo_fora_ronda: ' ' }), /motivo/);
  const m = montarPredio({ id: 3, revisao: 2, nome: '  Caixa   Econômica ', area_id: '', na_ronda: true, motivo_fora_ronda: 'x', localizacao_a_confirmar: 1 });
  assert.deepEqual(m, { id: 3, revisao: 2, nome: 'Caixa Econômica', area_id: null, na_ronda: true, motivo_fora_ronda: null, localizacao_a_confirmar: true });
  assert.ok(!('id' in montarPredio({ nome: 'Novo', area_id: '01' })));
  const p = predios[0];
  assert.equal(mudou(p, montarPredio({ ...p })), false);
  assert.equal(mudou(p, montarPredio({ ...p, nome: 'Reitoria ' })), false);
  assert.equal(mudou(p, montarPredio({ ...p, area_id: '09' })), true);
  assert.equal(mudou(p, montarPredio({ ...p, na_ronda: false, motivo_fora_ronda: 'Obra' })), true);
});

test('chamadas ao banco e mensagens sem o prefixo SGM:', async () => {
  const chamadas = [];
  const client = { rpc: async (n, a) => { chamadas.push([n, a]); return n === 'sgm_area_listar' ? { data: { areas, edificacoes: predios } } : { data: { id: 9 } }; } };
  assert.equal((await listarAreas(client)).edificacoes.length, 4);
  await salvarPredio(client, { nome: 'Galpão', area_id: '01' });
  assert.deepEqual(chamadas[1], ['sgm_area_salvar_edificacao', { p_edificacao: { nome: 'Galpão', area_id: '01' } }]);
  const ruim = { rpc: async () => ({ error: { message: 'SGM: já existe um prédio com esse nome nesta área' } }) };
  await assert.rejects(salvarPredio(ruim, {}), /^Error: já existe/);
});

test('Nova OS: prédios novos entram no grupo do câmpus, marcados', async () => {
  const territorio = { localities: [{ id: 'LOC-01', site: 'Campus I - Colemar' }], buildings: [{ id: '2', name: 'Biblioteca Seccional', locality_id: 'LOC-01' }] };
  const g = edificacoesPorLocal(territorio, [{ id: 'AE-7', nome: 'Guarita – 235', site: 'Campus I - Colemar' }, { id: 'x', nome: 'inválido', site: 'S' }]);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].lista.map(b => [b.id, b.nome]), [['2', 'Biblioteca Seccional'], ['AE-7', 'Guarita – 235 (prédio novo)']]);
  assert.deepEqual(filtrarEdificacoes(g, 'guarita').flatMap(x => x.lista.map(b => b.id)), ['AE-7']);
  assert.deepEqual(edificacoesPorLocal(territorio), edificacoesPorLocal(territorio, []));
  const client = { rpc: async n => (n === 'sgm_edificacoes_novas_os' ? { data: [{ id: 'AE-7' }] } : { error: { message: 'x' } }) };
  assert.deepEqual(await listarEdificacoesNovas(client), [{ id: 'AE-7' }]);
});

test('V55.44: Acessos e Áreas são páginas da aba Administração (sem janela e sem Painel administrativo)', () => {
  const html = ler('../operacao/index.html'), op = ler('../src/sgm_operacao.mjs');
  const ponte = ler('../src/sgm_operacao_ponte.mjs'), acesso = ler('../src/sgm_acesso_ui.mjs');
  assert.ok(!html.includes('id="areas"') && !html.includes('id="painelAreas"'), 'sem botão e sem janela de Áreas');
  assert.ok(!op.includes('sgm_areas_ui'), 'janela de Áreas não é mais usada');
  // Interface: menu da aba troca "Painel administrativo" por Acessos e Áreas; tudo escapado.
  assert.match(ponte, /menu\.querySelectorAll\('\[data-tab="19"\]'\)\.forEach\(b => b\.remove\(\)\)/);
  assert.ok(ponte.includes("[['acessos', 'Acessos'], ['areas', 'Áreas de manutenção']]"));
  assert.match(ponte, /if \(!ehGestor\(\)\) return adminOriginal\(\.\.\.args\);/);
  assert.match(ponte, /return adm\.secao === 'areas' \? viewAreas\(\) : viewAcessos\(\);/);
  assert.ok(ponte.includes("const h = v => String(v ?? '').replace(/[&<>\"']/g"));
  const html_linhas = ponte.split('\n').filter(l => l.includes('<') && !l.includes('marcarMsg('));
  assert.ok(!html_linhas.some(l => /\$\{(p|u|e)\.(full_name|email|nome|note|nome_origem)\}/.test(l)), 'texto do banco sempre passa por h() no HTML');
  // Página principal: pedidos só do gestor; botão Acessos (pendências) leva à página.
  assert.match(op, /m\.type === 'SGM_OP_ADMIN' && s\.role === 'gestor'/);
  assert.ok(op.includes("aoAbrir: () => postar({ type: 'SGM_OP_IR_ADMIN', secao: 'acessos' })"));
  assert.match(acesso, /bt\.addEventListener\('click', \(\) => \(aoAbrir \? aoAbrir\(\) : abrir\(\)\)\)/);
  assert.match(acesso, /bt\.hidden = !pendentes\.length;/);
});

test('V55.44: pedidos da Administração viram RPC na página principal', async () => {
  const { executarAdmin, prepararAcessos } = await import('../src/sgm_admin_nuvem.mjs');
  const C = '11111111-2222-4333-8444-555555555555', R = '11111111-2222-4333-8444-555555555556';
  const chamadas = [];
  const dadosBanco = { pending: [{ request_id: R, email: 'x@gmail.com', full_name: 'Ana', requested_role: 'supervisor' }], users: [{ user_id: 'u1', full_name: 'Zé', email: 'ze@ufg.br' }] };
  const client = {
    rpc: async (n, a) => { chamadas.push([n, a]);
      if (n === 'sgm_listar_acessos') return { data: dadosBanco };
      if (n === 'sgm_area_listar') return { data: { areas, edificacoes: predios } };
      if (n === 'sgm_area_salvar_edificacao') return { data: { id: 77, nome: a.p_edificacao.nome, area_id: a.p_edificacao.area_id, na_ronda: true } };
      return { data: {} }; },
  };
  const p = prepararAcessos({ pendentes: dadosBanco.pending, usuarios: [] });
  assert.deepEqual(p.pendentes[0].perfis_permitidos, ['colaborador', 'tecnico', 'supervisor']);
  assert.equal(p.pendentes[0].perfil_sugerido, 'supervisor');
  let r = await executarAdmin(client, C, { acao: 'carregar', secao: 'acessos' });
  assert.equal(r.dados.pendentes.length, 1); assert.equal(r.erro, undefined);
  r = await executarAdmin(client, C, { acao: 'decidir', secao: 'acessos', request_id: R, decisao: 'recusar', obs: 'curto' });
  assert.equal(r.mensagem, 'Solicitação recusada.');
  assert.equal(chamadas.find(c => c[0] === 'sgm_decidir_acesso')[1].p_decision, 'recusar');
  r = await executarAdmin(client, C, { acao: 'decidir', secao: 'acessos', request_id: R, decisao: 'recusar', obs: 'x' });
  assert.match(r.erro, /motivo/);
  r = await executarAdmin(client, C, { acao: 'salvar_predio', secao: 'areas', predio: { nome: 'Galpão QA', area_id: '01' } });
  assert.deepEqual(r.novo, { id: 77, nome: 'Galpão QA', area_id: '01' });
  assert.equal(r.dados.edificacoes.length, 4);
  r = await executarAdmin(client, C, { acao: 'salvar_predio', secao: 'areas', predio: { nome: 'G', area_id: '01' } });
  assert.match(r.erro, /nome/);
  r = await executarAdmin(client, C, { acao: 'senha', secao: 'areas', user_id: 'u1' });
  assert.equal(r.erro, 'Pedido inválido.');
  r = await executarAdmin(client, C, { acao: 'apagar_tudo', secao: 'areas' });
  assert.equal(r.erro, 'Pedido inválido.');
});

test('V55.44: a ponte com a Administração é instalada no documento', async () => {
  const { injetarPonteOperacao } = await import('../src/sgm_operacao_ponte.mjs');
  const doc = '<html><body><div id="content"></div><script id="data">{}</script></body></html>';
  const out = injetarPonteOperacao(doc, 'https://sgm.exemplo.br', '11111111-2222-4333-8444-555555555555', 'gestor');
  assert.ok(out.includes('SGM_OP_ADMIN_DADOS') && out.includes('.sgma-kpi'));
});

test('OS em prédio novo carrega na interface como "local explícito" com o nome gravado', async () => {
  const { indexarTerritorio, projetarLocalizacao } = await import('../src/sgm_territory.mjs');
  const t = indexarTerritorio({
    localities: [{ id: 'LOC-01', name: 'Campus I - Colemar', site: 'Campus I - Colemar', city: 'Goiânia - GO' }],
    blocks: [{ id: 'plano-2026-b01', name: 'Bloco 10', number: 1 }],
    buildings: [{ id: '2', name: 'Biblioteca Seccional', locality_id: 'LOC-01', block_id: 'plano-2026-b01' }],
  });
  const r = projetarLocalizacao({ situacao: 'UNIDADE_IDENTIFICADA', edificio_id_catalogo: null, edificio_area_id: 'AE-7',
    area_manutencao: '09', area_id: null, localidade_id: 'LOC-01', team: 'Equipe 1', building: 'Guarita – 235' }, t);
  assert.equal(r.building, 'Guarita – 235');
  assert.equal(r.site, 'Campus I - Colemar');
  assert.equal(r.team, 'Equipe 1');
  assert.equal(r.blockId, null);
  assert.ok(mig.includes("jsonb_build_object('situacao', 'UNIDADE_IDENTIFICADA'"));
});
