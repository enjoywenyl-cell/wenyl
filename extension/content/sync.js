import { api, rpc, getProfile } from '../lib/api.js';
import { readMe, readProfile } from '../lib/discogs-dom.js';

const DAY = 86400000;

// Met à jour pseudo, ancienneté et avis au plus une fois par jour.
async function syncProfile() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return;
  const me = readMe(document);
  if (!me) return;
  const { lastProfileSync = 0 } = await chrome.storage.local.get('lastProfileSync');
  const profile = await getProfile();
  if (profile?.discogs_username === me && Date.now() - lastProfileSync < DAY) return;
  const html = await (await fetch(`/user/${encodeURIComponent(me)}`, { credentials: 'include' })).text();
  const p = readProfile(new DOMParser().parseFromString(html, 'text/html'));
  // ponytail: valeurs déclarées par l'extension, falsifiables par un utilisateur technique ;
  // le participant les vérifie sur le profil Discogs une fois le pseudo révélé. OAuth Discogs si accord écrit.
  await rpc('upsert_profile', { p: { discogs_username: me, discogs_since: p.since, rating: p.rating, rating_count: p.ratingCount } });
  await chrome.storage.local.set({ lastProfileSync: Date.now() });
}

export async function start() {
  await syncProfile().catch(e => console.warn('[wenyl] profile', e.message));
}
