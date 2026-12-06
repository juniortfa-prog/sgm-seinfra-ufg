import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { redefinirSenha, trocarSenha, precisaTrocarSenha } from '../src/sgm_acesso.mjs';
import { abrirConsulta } from '../src/sgm_auth.mjs';

const U = '11111111-1111-4111-8111-111111111111';

test('gestor redefine pela Edge Function e recebe a senha provisória', async () => {
  const log = [];
  const ok = { functions: { invoke: async (n, o) => { log.push([n, o]); return { data: { senha: 'Ab3kq9Xm2z', email: 'a@b.c' }, error: null }; } } };
  assert.equal((await redefinirSenha(ok, U)).senha, 'Ab3kq9Xm2z');
  assert.deepEqual(log[0], ['sgm-redefinir-senha', { body: { user_id: U } }]);
  const negado = { functions: { invoke: async () => ({ data: null, error: { context: { json: async () => ({ erro: 'somente o gestor administra acessos' }) } } }) } };
  await assert.rejects(redefinirSenha(negado, U), /Somente o gestor/);
  await assert.rejects(redefinirSenha(ok, 'x'), /inválido/);
});

test('troca obrigatória: critério, updateUser e registro no banco', async () => {
  const log = [];
  const c = { auth: { updateUser: async a => { log.push(['update', a.password]); return { error: null }; } },
    rpc: async n => { log.push([n]); return n === 'sgm_meu_acesso' ? { data: { must_change_password: true }, error: null } : { data: { changed: true }, error: null }; } };
  await assert.rejects(trocarSenha(c, 'abcdefgh', 'abcdefgh'), /letra e um número/);
  await assert.rejects(trocarSenha(c, 'Manut2026', 'Manut2027'), /não conferem/);
  await trocarSenha(c, 'Manut2026', 'Manut2026');
  assert.deepEqual(log.map(l => l[0]), ['update', 'sgm_senha_trocada']);
  assert.equal(await precisaTrocarSenha(c), true);
});

test('login da /operacao/ confere a troca antes de baixar a base', async () => {
  let base = false;
  const client = { auth: { signInWithPassword: async () => ({ data: { session: {}, user: { id: 'u' } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: 'encarregado' }, error: null }) }) }) }) };
  await assert.rejects(abrirConsulta(client, 'a@ufg.br', 'x', async () => { base = true; return {}; },
    async () => { throw Object.assign(Error('troca'), { code: 'SGM_TROCAR_SENHA' }); }), e => e.code === 'SGM_TROCAR_SENHA');
  assert.equal(base, false);
});

test('Edge Function: chave de administrador só no servidor; banco autoriza antes de trocar', () => {
  const f = readFileSync(new URL('../supabase/functions/sgm-redefinir-senha/index.ts', import.meta.url), 'utf8');
  assert.ok(f.indexOf("rpc('sgm_preparar_redefinicao_senha'") < f.indexOf('updateUserById'));
  assert.match(f, /auth\.getUser\(token\)/);
  for (const arq of ['../src/sgm_acesso.mjs', '../src/sgm_acesso_ui.mjs', '../src/sgm_operacao.mjs', '../src/sgm_campo.mjs'])
    assert.doesNotMatch(readFileSync(new URL(arq, import.meta.url), 'utf8'), /service_role|SERVICE_ROLE|sb_secret/);
  assert.match(readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8'), /\[functions\.sgm-redefinir-senha\]\s*\nverify_jwt = false/);
});
