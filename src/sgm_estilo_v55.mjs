// SGM V55.35 — camada do design system para a interface V55 (dentro do iframe isolado).
// O iframe só aceita fontes embutidas (font-src data:), por isso a Inter vai como data: URI.
// As variáveis antigas da V55 passam a apontar para os valores do design system.
import regular from './fontes/Inter-Regular.woff?inline';
import semibold from './fontes/Inter-SemiBold.woff?inline';
import bold from './fontes/Inter-Bold.woff?inline';
import extrabold from './fontes/Inter-ExtraBold.woff?inline';

const face = (peso, url) => `@font-face{font-family:Inter;font-style:normal;font-weight:${peso};font-display:swap;src:url(${url}) format('woff')}`;

export const VARIAVEIS_V55 = {
  '--navy': '#14324d', '--navy2': '#0067ac', '--teal': '#0067ac', '--bg': '#f3f6f9', '--text': '#1c3042',
  '--muted': '#52677a', '--line': '#d6e1ea', '--white': '#ffffff', '--red': '#b3261e', '--orange': '#9a5208', '--green': '#1f7a4c',
  '--sf-blue': '#0067ac', '--sf-dark': '#0b1f33', '--sf-border': '#d6e1ea', '--sf-focus': '#0067ac',
  '--v52-blue': '#0067ac', '--v52-ink': '#14324d', '--v52-muted': '#52677a', '--v52-line': '#d6e1ea',
};

export function estiloInterfaceV55(fontes = [regular, semibold, bold, extrabold]) {
  const [r, s, b, x] = fontes;
  const vars = Object.entries(VARIAVEIS_V55).map(([k, v]) => `${k}:${v}`).join(';');
  return [face(400, r), face(600, s), face(700, b), face(800, x),
    `:root{${vars}}`,
    'body{font-family:Inter,"Segoe UI",system-ui,-apple-system,Arial,sans-serif}',
    ':focus-visible{outline:2px solid #0067ac!important;outline-offset:2px}'].join('\n');
}
