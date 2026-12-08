import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { documentoV55, EMAIL_SUGESTOES } from '../src/sgm_v55_boot.mjs';

const ler = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const tokens = ler('src/sgm_tokens.css');
const nomes = new Set([...tokens.matchAll(/^\s*--([a-z0-9-]+):/gm)].map(m => m[1]));

test('tokens: paleta aprovada e fonte Inter servida pelo próprio SGM', () => {
  for (const [n, v] of [['ufg-azul', '#0067ac'], ['marinho', '#0b1f33'], ['tinta', '#1c3042'], ['tinta-suave', '#52677a'], ['sucesso', '#1f7a4c'], ['atencao', '#9a5208'], ['perigo', '#b3261e']]) {
    assert.match(tokens, new RegExp(`--${n}:${v};`), n);
  }
  for (const f of ['Regular', 'SemiBold', 'Bold', 'ExtraBold']) {
    assert.ok(tokens.includes(`url('./fontes/Inter-${f}.woff')`), f);
    assert.ok(existsSync(new URL(`../src/fontes/Inter-${f}.woff`, import.meta.url)), f);
  }
  assert.ok(existsSync(new URL('../src/fontes/OFL.txt', import.meta.url)));
});

test('páginas: carregam os tokens, sem degradê e sem variável indefinida', () => {
  for (const [p, href] of [['index.html', './src/sgm_tokens.css'], ['operacao/index.html', '../src/sgm_tokens.css'], ['campo/index.html', '../src/sgm_tokens.css']]) {
    const s = ler(p);
    assert.ok(s.includes(`<link rel="stylesheet" href="${href}">`), p);
    const css = [...s.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n');
    assert.ok(!/linear-gradient/.test(css), `${p}: degradê`);
    assert.ok(!/:root\s*\{/.test(css), `${p}: :root próprio`);
    for (const [, v] of css.matchAll(/var\(--([a-z0-9-]+)\)/g)) assert.ok(nomes.has(v) || v === 'ico', `${p}: --${v} indefinida`);
  }
});

test('interface V55: camada do design system entra por último e só aceita estilo seguro', () => {
  const template = '<html><head></head><body><script id="data" type="application/json">{"rows":[]}</script></body></html>';
  const base = { refdate: '2026-11-09', rows: [{ id: 'M-1' }] };
  const doc = documentoV55(template, base, 'gestor', { estilo: ':root{--navy:#14324d}' });
  assert.ok(doc.endsWith('<style id="sgm-design-system">:root{--navy:#14324d}</style></body></html>'));
  assert.ok(!documentoV55(template, base, 'gestor').includes('sgm-design-system'));
  assert.throws(() => documentoV55(template, base, 'gestor', { estilo: 'a{}</style><script>x()</script>' }), /estilo inválido/);
});

test('camada V55: remapeia as variáveis antigas para o design system', () => {
  const src = ler('src/sgm_estilo_v55.mjs');
  for (const [k, v] of [['--sf-focus', '#0067ac'], ['--muted', '#52677a'], ['--sf-dark', '#0b1f33'], ['--teal', '#0067ac']]) {
    assert.ok(src.includes(`'${k}': '${v}'`), k);
  }
  for (const f of ['Regular', 'SemiBold', 'Bold', 'ExtraBold']) assert.ok(src.includes(`./fontes/Inter-${f}.woff?inline`), f);
});

test('V55.38: Sugestões e críticas vão para o e-mail configurado', () => {
  assert.equal(EMAIL_SUGESTOES, 'junior_martins@ufg.br');
  const template = '<html><head></head><body><script>const dest=\'contato-nao-configurado@example.invalid\'</script><p>contato-nao-configurado@example.invalid</p><script id="data" type="application/json">{"rows":[]}</script></body></html>';
  const doc = documentoV55(template, { refdate: '2026-11-09', rows: [{ id: 'M-1' }] }, 'gestor');
  assert.ok(!doc.includes('example.invalid'));
  assert.equal(doc.split('junior_martins@ufg.br').length - 1, 2);
});
