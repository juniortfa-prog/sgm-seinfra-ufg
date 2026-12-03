// Etapa 3D.19.2 - acionamento direto da Administracao no documento PAI.
// Evita depender exclusivamente de postMessage do iframe sandbox.
// Nenhuma chave, senha ou token e enviado para o iframe.
export function criarAtalhoAdminLocal({botaoSair,obterContexto,abrir,avisar}) {
  if (!botaoSair || typeof obterContexto!=='function' ||
      typeof abrir!=='function' || typeof avisar!=='function') {
    throw Error('Componentes do atalho administrativo nao disponiveis.');
  }
  const botao=document.createElement('button');
  botao.id='sgmAbrirAdminLocal';
  botao.type='button';
  botao.textContent='Administração operacional';
  botao.hidden=true;
  botao.title='Abrir contas e escopos autenticados do PostgreSQL LOCAL';
  botao.style.cssText='padding:9px 12px;border:1px solid #b5cde4;border-radius:5px;background:#e8f2ff;color:#133e66;cursor:pointer;font:inherit;';
  botaoSair.insertAdjacentElement('beforebegin',botao);
  let emAbertura=false;
  botao.addEventListener('click',async()=>{
    if(emAbertura)return;
    const contexto=obterContexto();
    if(contexto?.role!=='gestor' || !contexto.client ||
       !contexto.campaignId || !contexto.model){
      avisar('Administração disponível apenas para o Gestor autenticado.',true);
      return;
    }
    emAbertura=true;
    botao.disabled=true;
    try {await abrir();}
    catch(erro){avisar(`Não foi possível abrir a Administração: ${erro.message}`,true);}
    finally{botao.disabled=false;emAbertura=false;}
  });
  return {
    mostrar(role){botao.hidden=(role!=='gestor');},
    ocultar(){botao.hidden=true;},
    elemento:botao,
  };
}
