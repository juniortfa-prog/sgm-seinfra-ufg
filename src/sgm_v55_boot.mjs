import { inicioDoPeriodo } from './sgm_data_adapter.mjs';

export const rolesV55 = Object.freeze({
  gestor: 'Gestor',
  supervisor: 'Supervisor',
  encarregado: 'Encarregado',
  secretaria_os: 'Secretaria de OS',
});

function integracaoInicio(inicio) {
  if (inicio == null) return {};
  const ok = inicio && typeof inicio === 'object' &&
    (inicio.serviceStart === null || /^\d{4}-\d{2}-\d{2}$/.test(inicio.serviceStart ?? '')) &&
    typeof inicio.startConfirmed === 'boolean' && typeof inicio.canEdit === 'boolean' &&
    Number.isSafeInteger(inicio.revision) && inicio.revision >= 0;
  if (!ok) throw Error('SGM: data de início inválida para a interface');
  return {
    serviceStart: inicio.serviceStart, startConfirmed: inicio.startConfirmed,
    startRevision: inicio.revision, startEditable: inicio.canEdit,
  };
}

// opcoes.inicio: data de início gravada no banco (V55.14), já validada.
export const EMAIL_SUGESTOES = 'junior_martins@ufg.br';

export function documentoV55(template, base, role, opcoes = {}) {
  const roleLabel = Object.hasOwn(rolesV55, role) && rolesV55[role];
  if (!roleLabel || !base?.rows?.length) throw Error('SGM: base autorizada indisponível');

  const placeholder = /(<script id="data" type="application\/json">)([^<]*)(<\/script>)/g;
  const matches = [...template.matchAll(placeholder)];
  if (matches.length !== 1 || JSON.parse(matches[0][2]).rows?.length !== 0) {
    throw Error('SGM: referência V55.5 inválida');
  }

  const cutoffs = Object.fromEntries(['3', '6', '12', '18', '24', '60', '120', 'all']
    .map(period => [period, inicioDoPeriodo(base.refdate, period)]));
  // Impede que conteúdo da base seja interpretado como marcação do documento.
  const data = JSON.stringify({ ...base, integration: { role: roleLabel, cutoffs, readOnly: true, ...integracaoInicio(opcoes.inicio) } })
    .replaceAll('<', '\\u003c');
  const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
    "img-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'";
  const doc = template
    .replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`)
    .replace(placeholder, (_, start, _empty, end) => start + data + end)
    .replace('Base local · 09/11/2026', 'Fonte: PostgreSQL · 09/11/2026')
    // V55.38 — destinatário de "Sugestões e críticas" (no original, um endereço de exemplo).
    .replaceAll('contato-nao-configurado@example.invalid', EMAIL_SUGESTOES);
  // V55.35 — camada do design system por último, para valer sobre as variáveis antigas da V55.
  const estilo = typeof opcoes.estilo === 'string' ? opcoes.estilo : '';
  if (!estilo) return doc;
  if (/<\/style/i.test(estilo)) throw Error('SGM: estilo inválido');
  const fim = doc.lastIndexOf('</body>');
  return fim < 0 ? doc : `${doc.slice(0, fim)}<style id="sgm-design-system">${estilo}</style>${doc.slice(fim)}`;
}
