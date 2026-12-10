import test from 'node:test';
import assert from 'node:assert/strict';
import { listarOsEncerradas } from '../src/sgm_operacao_ot.mjs';

const campaignId = '00000000-0000-4000-8000-000000000001';

test('V55.59: consulta bem-sucedida retorna encerramentos reais', async () => {
  const registros = [{ os_id: 'OS-1', tipo: 'executada', dia: '2026-12-10' }];
  const client = { rpc: async (nome, args) => {
    assert.equal(nome, 'sgm_listar_os_encerradas');
    assert.equal(args.p_campaign_id, campaignId);
    return { data: registros, error: null };
  } };
  assert.deepEqual(await listarOsEncerradas(client, campaignId), registros);
});

test('V55.59: zero encerramentos somente quando o banco retornou lista vazia', async () => {
  const client = { rpc: async () => ({ data: [], error: null }) };
  assert.deepEqual(await listarOsEncerradas(client, campaignId), []);
});

test('V55.59: erro da RPC nao pode ser confundido com zero encerramentos', async () => {
  const client = { rpc: async () => ({ data: null, error: { message: 'indisponivel', code: '500' } }) };
  await assert.rejects(listarOsEncerradas(client, campaignId), /Não foi possível consultar as OS encerradas pela ficha/);
});

test('V55.59: resposta incompleta da RPC interrompe atualizacao', async () => {
  const client = { rpc: async () => ({ data: null, error: null }) };
  await assert.rejects(listarOsEncerradas(client, campaignId), /resposta inválida/);
});

test('V55.59: falha de rede da RPC e propagada sem zerar indicadores', async () => {
  const client = { rpc: async () => { throw Error('network failed'); } };
  await assert.rejects(listarOsEncerradas(client, campaignId), /network failed/);
});
