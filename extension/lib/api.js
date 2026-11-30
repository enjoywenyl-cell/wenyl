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

// Lève Error(code SQL), ex. not_eligible_organiser.
export async function rpc(name, args = {}) {
  const { data, error } = await api().rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

// RLS : own_profile_read ne renvoie que la ligne de l'utilisateur connecté.
export async function getProfile() {
  const { data } = await api().from('profiles').select('*').maybeSingle();
  return data;
}
