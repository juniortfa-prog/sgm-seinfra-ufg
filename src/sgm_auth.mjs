import { carregarBaseSgm } from './sgm_data_adapter.mjs';

const PROJECT_URL = 'https://whjvmlcdomtmmgdzdheu.supabase.co';

// persistir=true só na tela de campo (celular): mantém o login entre aberturas.
export function configurarSupabase(createClient, url, key, persistir = false, chaveSessao = 'sgm-campo') {
  if (![PROJECT_URL, PROJECT_URL + '/'].includes(url) ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key ?? '')) {
    throw Error('Configure a URL do projeto sgm-seinfra-ufg e sua chave publicável.');
  }
  return createClient(PROJECT_URL, key, {
    auth: persistir
      ? { persistSession: true, storageKey: chaveSessao, detectSessionInUrl: false }
      : { persistSession: false, detectSessionInUrl: false },
  });
}

// antesDaBase (opcional): conferência feita logo após o perfil e antes de baixar a base
// (V55.28: troca de senha obrigatória depois da redefinição pelo gestor).
export async function abrirConsulta(client, email, password, loadBase = carregarBaseSgm, antesDaBase = null) {
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data?.session || !data.user || data.user.is_anonymous) {
    throw Error('Não foi possível entrar. Confira as credenciais e tente novamente.');
  }

  const profile = await client.from('sgm_profiles')
    .select('role').eq('user_id', data.user.id).maybeSingle();
  if (profile.error || !profile.data) {
    throw Error('O acesso ao SGM depende de um perfil institucional ativo.');
  }
  if (profile.data.role === 'colaborador') {
    throw Error('Seu perfil é Colaborador: as OS do dia ficam na tela de campo, no endereço /campo/.');
  }
  if (profile.data.role === 'acompanhamento') {
    throw Error('Seu perfil é Acompanhamento: os números das OS ficam no Painel de Resultados, no endereço /painel/.');
  }
  if (profile.data.role === 'tecnico') {
    throw Error('Seu perfil é Técnico de manutenção: as rondas ficam na tela de campo, no endereço /campo/.');
  }
  if (antesDaBase) await antesDaBase(client, profile.data.role);
  return { role: profile.data.role, ...(await loadBase(client)) };
}
