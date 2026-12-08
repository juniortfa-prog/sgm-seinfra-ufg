import { createClient } from '@supabase/supabase-js';
import { estiloInterfaceV55 } from './sgm_estilo_v55.mjs';
import { abrirConsulta, configurarSupabase } from './sgm_auth.mjs';
import { documentoV55 } from './sgm_v55_boot.mjs';
import { consultarParametros, definirInicioServico } from './sgm_parametros.mjs';

const $ = (id) => document.getElementById(id);
const form = $('entrar');
const logout = $('sair');
const workspace = $('workspace');
const status = $('status');
let generation = 0;
// Sessão aberta: usada somente para a gravação da data de início (gestor).
let ativa = null;
let gravandoInicio = false;

function clearConsulta(message) {
  generation++;
  ativa = null;
  workspace.replaceChildren();
  logout.hidden = true;
  form.hidden = false;
  document.body.classList.remove('autenticado');
  status.textContent = message;
}

// A interface (iframe isolado) só PEDE a gravação; quem grava é esta página,
// com a sessão do usuário. O servidor confere se é gestor ativo.
async function receberInicio(event) {
  const sessao = ativa;
  if (!sessao || event.source !== sessao.frame.contentWindow || event.origin !== 'null') return;
  const responder = (tipo, extra) => {
    if (ativa === sessao) sessao.frame.contentWindow.postMessage({ type: tipo, ...extra }, '*');
  };
  if (sessao.role !== 'gestor') {
    responder('SGM_INICIO_ERRO_V5514', { mensagem: 'Somente o gestor pode alterar a data de início.' });
    return;
  }
  if (gravandoInicio) {
    responder('SGM_INICIO_ERRO_V5514', { mensagem: 'Aguarde a gravação anterior.' });
    return;
  }
  gravandoInicio = true;
  try {
    const { data, confirmado, revisao } = event.data;
    const inicio = await definirInicioServico(sessao.client, sessao.campaignId, { data, confirmado, revisao });
    responder('SGM_INICIO_ATUALIZADO_V5514', { inicio });
    if (ativa === sessao) status.textContent = `Data de início gravada no banco: ${data.split('-').reverse().join('/')}${confirmado ? ' (confirmada)' : ' (prevista)'}.`;
  } catch (error) {
    let inicio;
    if (error.code === 'SGM_CONFLITO_REVISAO') {
      try { inicio = await consultarParametros(sessao.client, sessao.campaignId); } catch { /* mantém o aviso */ }
    }
    responder('SGM_INICIO_ERRO_V5514', {
      mensagem: error.code === 'SGM_CONFLITO_REVISAO'
        ? 'Outra pessoa alterou a data enquanto você editava. A data atual foi recarregada; confira e tente de novo.'
        : error.message,
      ...(inicio ? { inicio } : {}),
    });
  } finally {
    gravandoInicio = false;
  }
}

function initialize(client) {
  window.addEventListener('message', (event) => {
    if (event.data?.type === 'SGM_INICIO_SOLICITAR_V5514') void receberInicio(event);
  });
  client.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') clearConsulta('Sessão encerrada.');
  });
  logout.addEventListener('click', async () => {
    clearConsulta('Encerrando sessão…');
    form.hidden = true;
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      status.textContent = 'Sessão encerrada.';
      form.hidden = false;
    } catch {
      status.textContent = 'Falha ao revogar a sessão. Recarregue a página para voltar ao login.';
    }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const attempt = ++generation;
    const fields = form.querySelector('fieldset');
    const password = $('senha').value;
    $('senha').value = '';
    fields.disabled = true;
    status.textContent = 'Validando acesso e carregando a campanha…';
    try {
      const opened = await abrirConsulta(client, $('email').value.trim(), password);
      if (attempt !== generation) return;
      const inicio = await consultarParametros(client, opened.campaign.id);
      if (attempt !== generation) return;
      const { default: templateV55 } = await import('../referencia/SGM_V55_14_interface_sem_dados.html?raw');
      if (attempt !== generation) return;

      const frame = document.createElement('iframe');
      frame.title = 'SGM V55.14 - consulta da base institucional';
      frame.setAttribute('sandbox', 'allow-scripts allow-modals');
      frame.srcdoc = documentoV55(templateV55, opened.base, opened.role, { inicio, estilo: estiloInterfaceV55() });
      workspace.replaceChildren(frame);
      ativa = { client, frame, campaignId: opened.campaign.id, role: opened.role, attempt };
      document.body.classList.add('autenticado');
      status.textContent = 'Consulta antiga (somente leitura). A programação oficial está em /operacao/. A data de início é gravada no banco (somente o gestor altera).';
      form.hidden = true;
      logout.hidden = false;
    } catch (error) {
      if (attempt !== generation) return;
      try {
        await client.auth.signOut({ scope: 'local' });
      } catch {
        // Nenhum módulo recebeu a base após a falha.
      } finally {
        clearConsulta(error.message);
      }
    } finally {
      fields.disabled = false;
    }
  });
  clearConsulta('Entre com sua conta institucional habilitada.');
}

try {
  initialize(configurarSupabase(
    createClient,
    import.meta.env.VITE_SGM_SUPABASE_URL,
    import.meta.env.VITE_SGM_SUPABASE_PUBLISHABLE_KEY,
  ));
} catch (error) {
  status.textContent = error.message;
}
