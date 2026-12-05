import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emailUfg, validarSolicitacao, solicitarAcesso, situacaoAcesso, validarDecisao, decidirAcesso, alterarUsuarioAtivo } from '../src/sgm_acesso.mjs';

const base = { nome: 'Ana Teste', email: 'Ana@UFG.br', senha: 'SenhaForte#2026', senha2: 'SenhaForte#2026', perfil: 'encarregado', equipe: 'Equipe 1', oficinas: ['Alvenaria'] };
const UUID = '11111111-1111-4111-8111-111111111111';

function fake({ signUp, signIn, rpc } = {}) {
  const log = [];
  return { log, auth: {
    signUp: async a => { log.push(['signUp', a.email]); return signUp ? signUp(a) : { data: { user: {}, session: {} }, error: null }; },
    signInWithPassword: async a => { log.push(['signIn', a.email]); return signIn ? signIn(a) : { data: { session: {} }, error: null }; },
    signOut: async () => { log.push(['signOut']); },
  }, rpc: async (n, a) => { log.push([n, a]); return rpc ? rpc(n, a) : { data: { status: 'pendente' }, error: null }; } };
}

test('só aceita e-mail @ufg.br e confere os campos', () => {
  assert.ok(emailUfg('x@ufg.br')); assert.ok(!emailUfg('x@gmail.com')); assert.ok(!emailUfg('x@ufg.br.com'));
  assert.equal(validarSolicitacao(base).email, 'ana@ufg.br');
  assert.throws(() => validarSolicitacao({ ...base, email: 'ana@gmail.com' }), /@ufg\.br/);
  assert.throws(() => validarSolicitacao({ ...base, senha2: 'outra' }), /não conferem/);
  assert.throws(() => validarSolicitacao({ ...base, senha: 'curta12', senha2: 'curta12' }), /8 caracteres/);
  assert.throws(() => validarSolicitacao({ ...base, perfil: 'gestor' }), /perfil/);
  assert.throws(() => validarSolicitacao({ ...base, oficinas: [] }), /oficina/);
  assert.equal(validarSolicitacao({ ...base, perfil: 'secretaria_os', oficinas: [] }).oficinas.length, 0);
});

test('cria a conta, registra o pedido e sempre encerra a sessão', async () => {
  const c = fake();
  await solicitarAcesso(c, base);
  assert.deepEqual(c.log.map(l => l[0]), ['signUp', 'sgm_solicitar_acesso', 'signOut']);
  assert.deepEqual(c.log[1][1], { p_full_name: 'Ana Teste', p_role: 'encarregado', p_team: 'Equipe 1', p_offices: ['Alvenaria'], p_note: null });
  const e = fake({ rpc: () => ({ data: null, error: { message: 'SGM: o acesso ao SGM e restrito a e-mails @ufg.br' } }) });
  await assert.rejects(solicitarAcesso(e, base), /restrito/);
  assert.equal(e.log.at(-1)[0], 'signOut');
});

test('conta já existente entra com a mesma senha e reenvia; senha errada explica', async () => {
  const c = fake({ signUp: () => ({ data: {}, error: { message: 'User already registered' } }) });
  await solicitarAcesso(c, base);
  assert.deepEqual(c.log.map(l => l[0]), ['signUp', 'signIn', 'sgm_solicitar_acesso', 'signOut']);
  const d = fake({ signUp: () => ({ data: {}, error: { message: 'User already registered' } }), signIn: () => ({ data: {}, error: { message: 'Invalid' } }) });
  await assert.rejects(solicitarAcesso(d, base), /mesma senha/);
});

test('situação de acesso para a tela de login', async () => {
  const r = s => fake({ rpc: () => ({ data: s, error: null }) });
  assert.match(await situacaoAcesso(r({ request_status: 'pendente' })), /aguardando/);
  assert.match(await situacaoAcesso(r({ request_status: 'recusado', decision_note: 'Fora da equipe' })), /recusada: Fora da equipe/);
  assert.match(await situacaoAcesso(r({ role: 'encarregado', profile_active: false })), /desativado/);
  assert.match(await situacaoAcesso(r({})), /Solicitar acesso/);
});

test('decisão do gestor: escopos obrigatórios, recusa com motivo', async () => {
  assert.throws(() => validarDecisao({ decisao: 'aprovar', perfil: 'encarregado', escopos: [] }), /equipe/);
  assert.equal(validarDecisao({ decisao: 'aprovar', perfil: 'gestor' }).p_scopes.length, 0);
  assert.throws(() => validarDecisao({ decisao: 'recusar', obs: '' }), /motivo/);
  const v = validarDecisao({ decisao: 'aprovar', perfil: 'supervisor', escopos: [{ team: 'Equipe 2', office: 'Hidráulica' }, { team: 'Equipe 2', office: 'Hidráulica' }] });
  assert.equal(v.p_scopes.length, 1);
  const c = fake({ rpc: () => ({ data: { status: 'aprovado' }, error: null }) });
  await decidirAcesso(c, UUID, UUID, { decisao: 'aprovar', perfil: 'supervisor', escopos: [{ team: 'Equipe 2', office: 'Hidráulica' }] });
  assert.equal(c.log[0][0], 'sgm_decidir_acesso');
  await alterarUsuarioAtivo(c, UUID, false, '');
  assert.equal(c.log.at(-1)[1].p_note, null);
});

test('telas: textos de terceiros só por textContent; botão e diálogo presentes', () => {
  const ui = readFileSync(new URL('../src/sgm_acesso_ui.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(ui, /innerHTML|insertAdjacentHTML|outerHTML/);
  const html = readFileSync(new URL('../operacao/index.html', import.meta.url), 'utf8');
  for (const id of ['btSolicitar', 'solicitar', 'sEmail', 'sOficinas', 'acessos', 'painelAcessos', 'listaPendentes', 'listaUsuarios']) assert.match(html, new RegExp(`id="${id}"`));
  const mig = readFileSync(new URL('../supabase/migrations/20261205120000_sgm_v5519_solicitacao_acesso.sql', import.meta.url), 'utf8');
  assert.ok(mig.includes("@ufg\\.br$"));
  assert.doesNotMatch(mig, /GRANT\s+(SELECT|INSERT|UPDATE|DELETE|ALL)\s+ON\s+(TABLE\s+)?public\.sgm_access/i);
});

test('V55.26: senha com 8+ caracteres, letra e número; ajuda e critérios na tela', async () => {
  const { regrasSenha } = await import('../src/sgm_acesso.mjs');
  assert.deepEqual(regrasSenha('Manut2026', 'Manut2026'), { tamanho: true, letra: true, numero: true, igual: true });
  assert.equal(regrasSenha('12345678', '').letra, false);
  assert.equal(regrasSenha('abcdefgh', '').numero, false);
  assert.throws(() => validarSolicitacao({ ...base, senha: '12345678', senha2: '12345678' }), /letra e um número/);
  assert.throws(() => validarSolicitacao({ ...base, senha: 'abcdefghi', senha2: 'abcdefghi' }), /letra e um número/);
  const html = readFileSync(new URL('../operacao/index.html', import.meta.url), 'utf8');
  for (const id of ['sAjuda', 'sAjudaTexto', 'sRegras', 'sRegras2']) assert.match(html, new RegExp(`id="${id}"`));
  const home = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(home, /\/marca\/seinfra\.png/); assert.match(home, /\/marca\/ufg\.png/); assert.match(home, /\/operacao\/#solicitar/);
});
