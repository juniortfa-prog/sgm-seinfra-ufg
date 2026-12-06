// SGM V55.28 — Formulário "Crie sua nova senha" (troca obrigatória depois da redefinição).
// Monta os campos por DOM dentro de `alvo`, com olho e critérios; resolve quando salvar.
import { regrasSenha, trocarSenha } from './sgm_acesso.mjs';
import { instalarOlhoSenha } from './sgm_olho_senha.mjs';

function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v; else e.setAttribute(k, v); }
  e.append(...filhos.filter(Boolean));
  return e;
}

export function pedirNovaSenha(alvo, client) {
  return new Promise(resolve => {
    const s1 = el('input', { id: 'tSenha', type: 'password', autocomplete: 'new-password', placeholder: 'Nova senha' });
    const s2 = el('input', { id: 'tSenha2', type: 'password', autocomplete: 'new-password', placeholder: 'Repita a nova senha' });
    const regras = [['tamanho', '8 ou mais caracteres'], ['letra', 'Pelo menos uma letra'], ['numero', 'Pelo menos um número'], ['igual', 'As duas senhas são iguais']]
      .map(([k, t]) => el('li', { 'data-regra': k, text: t }));
    const msg = el('p', { class: 'troca-msg', role: 'status' });
    const bt = el('button', { type: 'submit', class: 'principal', text: 'Salvar nova senha' });
    const form = el('form', { class: 'troca-senha', novalidate: '' },
      el('h2', { text: 'Crie sua nova senha' }),
      el('p', { class: 'troca-dica', text: 'Sua senha foi redefinida pela gestão. Antes de continuar, crie uma senha só sua: pelo menos 8 caracteres, com letra e número.' }),
      el('label', { for: 'tSenha', text: 'Nova senha' }), s1,
      el('label', { for: 'tSenha2', text: 'Repita a nova senha' }), s2,
      el('ul', { class: 'regras', 'aria-live': 'polite' }, ...regras), msg, bt);
    const conferir = () => { const r = regrasSenha(s1.value, s2.value); for (const li of regras) li.classList.toggle('ok', !!r[li.dataset.regra]); };
    s1.addEventListener('input', conferir); s2.addEventListener('input', conferir);
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      bt.disabled = true; msg.textContent = 'Salvando…'; msg.dataset.erro = 'false';
      try { await trocarSenha(client, s1.value, s2.value); s1.value = s2.value = ''; form.remove(); resolve(true); }
      catch (e) { msg.textContent = e.message; msg.dataset.erro = 'true'; bt.disabled = false; }
    });
    alvo.replaceChildren(form);
    instalarOlhoSenha(form);
    s1.focus();
  });
}
