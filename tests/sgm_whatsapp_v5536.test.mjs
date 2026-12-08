import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ler = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const operacao = ler('src/sgm_operacao.mjs');
const ponte = ler('src/sgm_operacao_ponte.mjs');
const linkWhatsApp = new Function(operacao.match(/function linkWhatsApp[\s\S]*?\n}/)[0] + ';return linkWhatsApp')();

const destinoExterno = new Function(operacao.match(/function linkWhatsApp[\s\S]*?\n}/)[0] + operacao.match(/function destinoExterno[\s\S]*?\n}/)[0] + ';return destinoExterno')();

test('V55.36/37: o iframe não abre WhatsApp nem Gmail; pede à página principal', () => {
  assert.match(ponte, /\['wa\.me', 'api\.whatsapp\.com', 'mail\.google\.com'\]\.includes\(u\.hostname\)/);
  assert.match(ponte, /enviar\(\{ type: 'SGM_OP_ABRIR_LINK'/);
  assert.match(operacao, /m\.type === 'SGM_OP_ABRIR_LINK'\) abrirLinkExterno\(m\.url\)/);
  assert.match(operacao, /frame\.allow = 'web-share'/);
});

test('página principal: só abre WhatsApp e Gmail, e reescreve a mensagem do WhatsApp', () => {
  assert.deepEqual(destinoExterno('https://wa.me/?text=oi'), { nome: 'WhatsApp', url: 'https://wa.me/?text=oi' });
  assert.equal(destinoExterno('https://api.whatsapp.com/send?text=a').nome, 'WhatsApp');
  const g = 'https://mail.google.com/mail/?view=cm&fs=1&to=x%40ufg.br&su=Assunto';
  assert.deepEqual(destinoExterno(g), { nome: 'Gmail', url: g });
  for (const ruim of ['https://exemplo.com/', 'http://wa.me/?text=a', 'javascript:alert(1)', 'https://mail.google.com/outra', 'https://wa.me.exemplo.com/', null]) {
    assert.equal(destinoExterno(ruim), null, String(ruim));
  }
});

test('link do WhatsApp: só a mensagem, com o roteiro no formato curto', () => {
  const url = linkWhatsApp('Roteiro diário SEINFRA/UFG\n9a8188d3-c43b-4708-8751-898565f197f0 — 03/12/2026');
  assert.ok(url.startsWith('https://wa.me/?text='));
  assert.equal(decodeURIComponent(url.split('text=')[1]), 'Roteiro diário SEINFRA/UFG\nROT-9A8188D3 — 03/12/2026');
  assert.equal(decodeURIComponent(linkWhatsApp('x'.repeat(5000)).split('text=')[1]).length, 4000);
  assert.equal(linkWhatsApp(undefined), 'https://wa.me/?text=');
});

test('V55.39: supervisor, encarregado e secretaria chegam à tela da OT (Ordens de trabalho)', () => {
  const m = ponte.match(/const MENU = \{([\s\S]*?)\n  \};/)[1];
  for (const papel of ['Supervisor', 'Encarregado', "'Secretaria de OS'"]) {
    const linha = m.split('\n').find(l => l.trim().startsWith(papel));
    assert.ok(linha && /\b15\b/.test(linha), papel);
  }
});
