// SGM V55.24 — Botão "olho" nos campos de senha: mostra/oculta o que foi digitado.
export function instalarOlhoSenha(raiz = document) {
  for (const campo of raiz.querySelectorAll('input[type="password"]')) {
    if (campo.dataset.olho) continue;
    campo.dataset.olho = '1';
    const caixa = document.createElement('div');
    caixa.className = 'senha-caixa';
    campo.replaceWith(caixa);
    const bt = document.createElement('button');
    bt.type = 'button';
    bt.className = 'senha-olho';
    bt.setAttribute('aria-label', 'Mostrar senha');
    bt.setAttribute('aria-pressed', 'false');
    bt.title = 'Mostrar senha';
    bt.textContent = '👁';
    bt.addEventListener('click', () => {
      const mostrar = campo.type === 'password';
      campo.type = mostrar ? 'text' : 'password';
      bt.setAttribute('aria-pressed', String(mostrar));
      bt.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha');
      bt.title = mostrar ? 'Ocultar senha' : 'Mostrar senha';
      bt.classList.toggle('ativo', mostrar);
      campo.focus();
    });
    // Ao enviar o formulário, volta a ocultar (evita senha visível na tela depois).
    campo.form?.addEventListener('submit', () => { campo.type = 'password'; bt.classList.remove('ativo'); bt.setAttribute('aria-pressed', 'false'); }, true);
    caixa.append(campo, bt);
  }
}
