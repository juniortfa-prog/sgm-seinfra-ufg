import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pessoasParaVerComo, escopoTexto, clienteVerComo, registrarVerComo, MSG_SO_LEITURA, uuidValido } from '../src/sgm_ver_como.mjs';
import { dentroDoEscopo, filtrarProgramacao } from '../src/sgm_operacao_ot.mjs';

const ler = c => readFileSync(new URL(c, import.meta.url), 'utf8');
const mig = ler('../supabase/migrations/20261209120000_sgm_v5548_ver_como.sql');
const op = ler('../src/sgm_operacao.mjs');
const campo = ler('../src/sgm_campo.mjs');
const U = n => `00000000-0000-4000-8000-00000000000${n}`;
const C = '11111111-2222-4333-8444-555555555555';

test('migration: só o gestor, lista fechada de consultas, marca presa à transação e registro', () => {
  assert.match(mig, /CREATE OR REPLACE FUNCTION sgm_internal\.actor_or_fail\(\)/);
  assert.match(mig, /split_part\(m, '\|', 2\) = to_char\(transaction_timestamp\(\), 'YYYYMMDDHH24MISSUS'\)/);
  assert.match(mig, /role = 'gestor' AND active\) THEN\s+RETURN split_part/);
  assert.match(mig, /IF p_acao NOT IN \('meu_acesso','campo_listar','ronda_inicio','ronda_abrir','ronda_minhas'\)/);
  assert.match(mig, /sgm_internal\.gestor_or_fail\(\); r text := sgm_internal\.ver_como_alvo\(p_user\)/);
  assert.match(mig, /PERFORM set_config\('sgm\.ver_como', '', true\);/);
  assert.match(mig, /'ver_como'\)\);/);
  assert.ok(!/ronda_marcar|ronda_iniciar|field_report|register_order/.test(mig.split('CREATE FUNCTION sgm_internal.ver_como(')[1].split('END $$;')[0]),
    'nenhuma gravação dentro do Ver como');
  assert.ok(!/GRANT (SELECT|INSERT|UPDATE|DELETE)/.test(mig));
});

test('lista de pessoas: ativas, sem gestor e sem o próprio gestor, por perfil', () => {
  const l = pessoasParaVerComo([
    { user_id: U(1), full_name: 'Gestor', role: 'gestor', active: true, is_self: true },
    { user_id: U(2), full_name: 'Zé Técnico', role: 'tecnico', active: true },
    { user_id: U(3), full_name: 'Ana Enc', role: 'encarregado', active: true },
    { user_id: U(4), full_name: 'Desligado', role: 'supervisor', active: false },
    { user_id: U(5), full_name: 'Bia Sup', role: 'supervisor', active: true },
    { user_id: 'x', full_name: 'Sem id', role: 'colaborador', active: true },
  ]);
  assert.deepEqual(l.map(u => u.full_name), ['Bia Sup', 'Ana Enc', 'Zé Técnico']);
  assert.equal(escopoTexto({ role: 'tecnico' }), 'Serviços gerais · área em Áreas de manutenção');
  assert.equal(escopoTexto({ role: 'encarregado', scopes: [{ team: 'Equipe 1', office: 'Elétrica', active: true }] }), 'Eq. 1 Elétrica');
});

test('escopo: só os roteiros, OT e alvos do par equipe + oficina da pessoa', () => {
  const ok = dentroDoEscopo([{ team: 'Equipe 1', office: 'Elétrica' }]);
  assert.equal(ok('Equipe 1', 'Elétrica'), true);
  assert.equal(ok('Equipe 2', 'Elétrica'), false);
  const p = filtrarProgramacao({ routes: [
    { team: 'Equipe 1', office: 'Elétrica', items: [{}, {}] },
    { team: 'Equipe 2', office: 'Hidráulica', items: [{}] }], route_count: 2, item_count: 3 }, ok);
  assert.equal(p.route_count, 1); assert.equal(p.item_count, 2);
});

test('cliente do Ver como: consultas vão para sgm_ver_como; gravações são recusadas sem ir ao banco', async () => {
  const chamadas = [];
  const real = { auth: {}, rpc: async (n, a) => { chamadas.push([n, a]); return { data: { ok: true }, error: null }; } };
  const c = clienteVerComo(real, U(2));
  await c.rpc('sgm_ronda_inicio');
  await c.rpc('sgm_campo_listar', { p_campaign_code: 'x', p_from: '2026-12-07', p_to: '2026-12-13' });
  assert.deepEqual(chamadas, [
    ['sgm_ver_como', { p_user: U(2), p_acao: 'ronda_inicio', p_args: {} }],
    ['sgm_ver_como', { p_user: U(2), p_acao: 'campo_listar', p_args: { p_campaign_code: 'x', p_from: '2026-12-07', p_to: '2026-12-13' } }]]);
  for (const n of ['sgm_ronda_marcar', 'sgm_ronda_iniciar', 'sgm_campo_relatar', 'sgm_ronda_finalizar']) {
    const r = await c.rpc(n, {});
    assert.match(r.error.message, /só leitura/);
  }
  assert.equal(chamadas.length, 2);
  assert.throws(() => c.from('sgm_orders'), /só leitura/);
  assert.throws(() => clienteVerComo(real, 'nao-uuid'));
});

test('registrar: valida ids e só aceita perfis da tela de operação', async () => {
  await assert.rejects(registrarVerComo({}, C, 'x'), /Escolha uma pessoa/);
  const cli = role => ({ rpc: async () => ({ data: { role, nome: 'X', scopes: [] }, error: null }) });
  assert.equal((await registrarVerComo(cli('encarregado'), C, U(3))).role, 'encarregado');
  await assert.rejects(registrarVerComo(cli('tecnico'), C, U(2)), /tela de campo/);
  assert.ok(uuidValido(U(1)) && !uuidValido('1'));
});

test('página de operação: toda gravação é recusada no Ver como e a sessão continua a do gestor', () => {
  const tipos = [...op.matchAll(/m\.type === '(SGM_OP_[A-Z_]+)'\) \{\s*void executar\(/g)].map(x => x[1]);
  assert.ok(tipos.length >= 6);
  const bloco = op.split('const GRAVACOES = {')[1].split('};')[0];
  for (const t of tipos) assert.ok(bloco.includes(t), `gravação sem bloqueio: ${t}`);
  assert.match(op, /if \(s\.verComo && GRAVACOES\[m\.type\]\)/);
  assert.match(op, /if \(s\.verComo && m\.type === 'SGM_OP_RONDA' && m\.acao !== 'carregar'\)/);
  assert.match(op, /if \(sessao\.verComo\) \{ avisar\(MSG_SO_LEITURA, true\); return; \}/);
  assert.match(op, /s\.verComo\?\.scopes/);
  assert.ok(!/signInWithPassword[\s\S]*verComo/.test(op.split('async function escolherVerComo')[1].split('\n}\n')[0]), 'Ver como não faz login');
  assert.match(campo, /if \(verAlvo && s\.role === 'gestor'\) \{ await entrarVerComo\(\); return; \}/);
  assert.ok(MSG_SO_LEITURA.includes('Nada foi gravado'));
});
