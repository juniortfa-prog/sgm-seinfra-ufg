import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ler = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const operacao = ler('src/sgm_operacao.mjs');
const ponte = ler('src/sgm_operacao_ponte.mjs');
const linkWhatsApp = new Function(operacao.match(/function linkWhatsApp[\s\S]*?\n}/)[0] + ';return linkWhatsApp')();

test('V55.36: o iframe não abre o WhatsApp; pede à página principal', () => {
  assert.match(ponte, /u\.hostname === 'wa\.me' \|\| u\.hostname === 'api\.whatsapp\.com'/);
  assert.match(ponte, /enviar\(\{ type: 'SGM_OP_WHATSAPP'/);
  assert.match(operacao, /m\.type === 'SGM_OP_WHATSAPP'\) abrirWhatsApp\(m\.texto\)/);
  assert.match(operacao, /frame\.allow = 'web-share'/);
});

test('link do WhatsApp: só a mensagem, com o roteiro no formato curto', () => {
  const url = linkWhatsApp('Roteiro diário SEINFRA/UFG\n9a8188d3-c43b-4708-8751-898565f197f0 — 03/12/2026');
  assert.ok(url.startsWith('https://wa.me/?text='));
  assert.equal(decodeURIComponent(url.split('text=')[1]), 'Roteiro diário SEINFRA/UFG\nROT-9A8188D3 — 03/12/2026');
  assert.equal(decodeURIComponent(linkWhatsApp('x'.repeat(5000)).split('text=')[1]).length, 4000);
  assert.equal(linkWhatsApp(undefined), 'https://wa.me/?text=');
});
