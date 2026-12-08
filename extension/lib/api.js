import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const storage = {
  getItem: async k => (await chrome.storage.local.get(k))[k] ?? null,
  setItem: (k, v) => chrome.storage.local.set({ [k]: v }),
  removeItem: k => chrome.storage.local.remove(k),
};

let client;
export function api() {
  client ??= globalThis.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  return client;
}

export async function rpc(name, args = {}) {
  const { data, error } = await api().rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

export async function getProfile() {
  const { data } = await api().from('profiles').select('*').maybeSingle();
  return data;
}

// Temps réel : un signal « changed » par commande (canal Broadcast order:<code>, sans contenu). Chaque action
// (ajout, acceptation, mise au panier) le déclenche ; les écrans ouverts relisent aussitôt. Un seul canal par commande et par onglet.
const live = new Map();
function chan(code) {
  if (!live.has(code)) {
    const fns = new Set();
    const ch = api().channel(`order:${code}`).on('broadcast', { event: 'changed' }, () => fns.forEach(f => f())).subscribe();
    live.set(code, { ch, fns });
  }
  return live.get(code);
}
export const onOrder = (code, fn) => chan(code).fns.add(fn);
export const ping = code => chan(code).ch.send({ type: 'broadcast', event: 'changed', payload: {} }).catch(() => {});
