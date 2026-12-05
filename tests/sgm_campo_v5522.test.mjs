import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { semanaDe, montarVisao, listarCampo, relatarCampo, conferirRelato } from '../src/sgm_campo_dados.mjs';
import { validarSolicitacao } from '../src/sgm_acesso.mjs';
import { abrirConsulta } from '../src/sgm_auth.mjs';

const W = '11111111-1111-4111-8111-111111111111', C = '22222222-2222-4222-8222-222222222222';
const it = (o) => ({ team: 'Equipe 2', office: 'Hidráulica', work_order_id: W, can_report: true, os_state: 'pendente', ...o });

test('semana exibida: segunda a sexta; fim de semana mostra a próxima', () => {
  assert.deepEqual(semanaDe('2026-12-09'), { from: '2026-12-07', to: '2026-12-11' });
  assert.deepEqual(semanaDe('2026-12-07'), { from: '2026-12-07', to: '2026-12-11' });
  assert.deepEqual(semanaDe('2026-12-05'), { from: '2026-12-07', to: '2026-12-11' });
  assert.deepEqual(semanaDe('2026-12-06'), { from: '2026-12-07', to: '2026-12-11' });
});

test('visão do dia e da semana, mesmo local de hoje, atrasadas e aguardando conferência', () => {
  const items = [
    it({ day: '2026-12-08', location: 'CA D', os_id: 'A', req: '1' }),
    it({ day: '2026-12-08', location: 'CA D', os_id: 'B', req: '2', pending: { kind: 'executada', at: '2026-12-08T13:00:00Z', mine: true } }),
    it({ day: '2026-12-09', location: 'CA D', os_id: 'C', req: '3' }),
    it({ day: '2026-12-09', location: 'Reitoria', os_id: 'D', req: '4' }),
    it({ day: '2026-12-07', location: 'CEU', os_id: 'E', req: '5' }),
    it({ day: '2026-12-08', location: 'CA D', os_id: 'F', office: 'Elétrica' }),
  ];
  const hoje = montarVisao(items, { modo: 'hoje', hoje: '2026-12-08', oficina: 'Hidráulica' });
  assert.equal(hoje.total, 1); assert.equal(hoje.aguardando.length, 1); assert.equal(hoje.dias.length, 1);
  const sem = montarVisao(items, { modo: 'semana', hoje: '2026-12-08', oficina: 'Hidráulica' });
  assert.deepEqual(sem.dias.map(d => d.dia), ['2026-12-07', '2026-12-08', '2026-12-09']);
  assert.equal(sem.dias[0].atrasado, true);
  const qua = sem.dias[2].locais;
  assert.equal(qua.find(l => l.local === 'CA D').mesmoLocalHoje, true);
  assert.equal(qua.find(l => l.local === 'Reitoria').mesmoLocalHoje, false);
});

test('chamadas ao banco: lista, relato com motivo obrigatório, conferência', async () => {
  const log = [];
  const client = { rpc: async (n, a) => { log.push([n, a]); return { data: n === 'sgm_campo_listar' ? { items: [], scopes: [] } : { status: 'ok' }, error: null }; } };
  await listarCampo(client, 'cod', { from: '2026-12-07', to: '2026-12-11' });
  assert.deepEqual(log[0], ['sgm_campo_listar', { p_campaign_code: 'cod', p_from: '2026-12-07', p_to: '2026-12-11' }]);
  await assert.rejects(relatarCampo(client, 'cod', { workOrderId: W, osId: 'A', tipo: 'nao_executada', motivo: '' }), /motivo/);
  await relatarCampo(client, 'cod', { workOrderId: W, osId: 'A', tipo: 'executada' });
  assert.equal(log.at(-1)[1].p_note, null);
  await assert.rejects(conferirRelato(client, C, W, 'devolver', 'x'), /motivo/);
  await conferirRelato(client, C, W, 'confirmar', '');
  assert.equal(log.at(-1)[0], 'sgm_conferir_relato');
});

test('Colaborador pode usar e-mail pessoal; demais perfis só @ufg.br', () => {
  const b = { nome: 'João Encanador', email: 'joao@gmail.com', senha: 'Senha#2026', senha2: 'Senha#2026', perfil: 'colaborador', oficinas: ['Hidráulica'] };
  assert.equal(validarSolicitacao(b).email, 'joao@gmail.com');
  assert.throws(() => validarSolicitacao({ ...b, perfil: 'encarregado' }), /@ufg\.br/);
  assert.throws(() => validarSolicitacao({ ...b, email: 'joao' }), /e-mail válido/);
});

test('Colaborador não abre a /operacao/ (nem baixa a base)', async () => {
  let base = false;
  const client = { auth: { signInWithPassword: async () => ({ data: { session: {}, user: { id: 'u' } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: 'colaborador' }, error: null }) }) }) }) };
  await assert.rejects(abrirConsulta(client, 'a@b.c', 'x', async () => { base = true; return {}; }), /\/campo\//);
  assert.equal(base, false);
});

test('telas: textos só por textContent; elementos presentes; vite publica /campo/', () => {
  for (const f of ['../src/sgm_campo.mjs', '../src/sgm_conferencia_ui.mjs']) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /innerHTML|insertAdjacentHTML/);
  const campo = readFileSync(new URL('../campo/index.html', import.meta.url), 'utf8');
  for (const id of ['entrar', 'fEquipe', 'fOficina', 'abaHoje', 'abaSemana', 'lista', 'caixaAguardando']) assert.match(campo, new RegExp(`id="${id}"`));
  const op = readFileSync(new URL('../operacao/index.html', import.meta.url), 'utf8');
  for (const id of ['conferencia', 'painelCampo', 'listaCampo']) assert.match(op, new RegExp(`id="${id}"`));
  assert.match(op, /value="colaborador"/);
  assert.match(readFileSync(new URL('../vite.config.mjs', import.meta.url), 'utf8'), /campo\/index\.html/);
});

test('olho de senha instalado nas duas telas (login, cadastro e campo)', () => {
  for (const f of ['../src/sgm_operacao.mjs', '../src/sgm_campo.mjs']) assert.match(readFileSync(new URL(f, import.meta.url), 'utf8'), /instalarOlhoSenha\(\)/);
  const olho = readFileSync(new URL('../src/sgm_olho_senha.mjs', import.meta.url), 'utf8');
  assert.match(olho, /input\[type="password"\]/);
  assert.match(olho, /addEventListener\('submit'/);
});

test('V55.25: prioridade legível, resumo da semana e número da OT', async () => {
  const { textoPrioridade, rotuloOT } = await import('../src/sgm_campo_dados.mjs');
  assert.equal(textoPrioridade({ priority: 'Sem nota', gut: null }), 'Prioridade a definir');
  assert.equal(textoPrioridade({ priority: 'Alta', gut: 48 }), 'Alta · GUT 48');
  assert.equal(rotuloOT('4da50d26-1111-4111-8111-111111111111'), 'OT-4DA50D26');
  const items = [it({ day: '2026-12-11', location: 'EECA', os_id: 'A', work_order_id: '4da50d26-1111-4111-8111-111111111111' }),
    it({ day: '2026-12-11', location: 'EECA', os_id: 'B', work_order_id: '4da50d26-1111-4111-8111-111111111111' }),
    it({ day: '2026-12-09', location: 'FF', os_id: 'C', pending: { kind: 'executada', at: 'x' } })];
  const v = montarVisao(items, { modo: 'semana', hoje: '2026-12-09', semana: { from: '2026-12-07', to: '2026-12-11' } });
  assert.deepEqual(v.resumo.map(d => `${d.sigla} ${d.n}`), ['Seg 0', 'Ter 0', 'Qua 0', 'Qui 0', 'Sex 2']);
  assert.equal(v.resumo[2].hoje, true);
  assert.deepEqual(v.dias[0].locais[0].ots, ['OT-4DA50D26']);
});
