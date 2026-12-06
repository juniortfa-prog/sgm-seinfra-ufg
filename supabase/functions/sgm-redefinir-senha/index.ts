// SGM V55.28 — Edge Function: o GESTOR redefine a senha de um usuário.
// A chave de administrador (service role) existe só aqui, no servidor do Supabase; o
// navegador nunca a recebe. Passos: 1) confere a sessão de quem chamou; 2) o banco
// autoriza (só gestor ativo, nunca a própria conta), marca a troca obrigatória e audita;
// 3) troca a senha no Auth por uma provisória; 4) devolve a provisória ao gestor.
import { createClient } from 'npm:@supabase/supabase-js@2';

const ORIGENS = ['https://sgm-seinfra-ufg.vercel.app', 'http://localhost:5173', 'http://127.0.0.1:5173'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cors(req: Request) {
  const o = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ORIGENS.includes(o) ? o : ORIGENS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

// 10 caracteres sem letras/números que se confundem (0/O, 1/l/I), sempre com letra e número.
function senhaProvisoria(): string {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', nums = '23456789', todos = letras + nums;
  const r = new Uint32Array(10); crypto.getRandomValues(r);
  const s = [...r].map((n, i) => (i === 0 ? letras : i === 1 ? nums : todos)[n % (i === 0 ? letras.length : i === 1 ? nums.length : todos.length)]);
  const t = new Uint32Array(10); crypto.getRandomValues(t);
  for (let i = s.length - 1; i > 0; i--) { const j = t[i] % (i + 1); [s[i], s[j]] = [s[j], s[i]]; }
  return s.join('');
}

function chaveAdmin(): string {
  const legado = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legado) return legado;
  try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default ?? ''; } catch { return ''; }
}

Deno.serve(async (req) => {
  const h = { ...cors(req), 'Content-Type': 'application/json' };
  const resp = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: h });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return resp(405, { erro: 'Método não permitido.' });

  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const publica = Deno.env.get('SUPABASE_ANON_KEY') ?? req.headers.get('apikey') ?? '';
  const admin = chaveAdmin();
  if (!token || !url || !publica || !admin) return resp(500, { erro: 'Função sem configuração.' });

  let alvo = '';
  try { alvo = String((await req.json())?.user_id ?? ''); } catch { /* corpo inválido */ }
  if (!UUID.test(alvo)) return resp(400, { erro: 'Usuário inválido.' });

  // Sessão de quem chamou (o banco confere se é gestor).
  const comoGestor = createClient(url, publica, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: quem, error: semSessao } = await comoGestor.auth.getUser(token);
  if (semSessao || !quem?.user) return resp(401, { erro: 'Sessão expirada. Entre de novo.' });

  const prep = await comoGestor.rpc('sgm_preparar_redefinicao_senha', { p_user_id: alvo });
  if (prep.error) {
    const msg = /^SGM: /.test(prep.error.message) ? prep.error.message.replace(/^SGM: /, '') : 'Redefinição não autorizada.';
    return resp(prep.error.code === '42501' ? 403 : 400, { erro: msg });
  }

  const senha = senhaProvisoria();
  const adm = createClient(url, admin, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: falhou } = await adm.auth.admin.updateUserById(alvo, { password: senha });
  if (falhou) return resp(500, { erro: 'Não foi possível trocar a senha no Auth. Tente de novo.' });

  return resp(200, { senha, email: prep.data?.email ?? null });
});
