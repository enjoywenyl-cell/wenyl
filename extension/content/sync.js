import { api, rpc } from '../lib/api.js';
import { readMe, readProfile } from '../lib/discogs-dom.js';

const DAY = 86400000;

// Met à jour pseudo, ancienneté et avis au plus une fois par jour.
async function syncProfile() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return;
  const { syncedAt = 0 } = await chrome.storage.local.get('syncedAt');
  if (Date.now() - syncedAt < DAY) return;
  const username = readMe(document);
  if (!username) return;
  // Ancienneté et avis ne sont que sur la page profil : on la lit, quelle que soit la page courante.
  const html = await (await fetch(`/user/${encodeURIComponent(username)}`, { credentials: 'include' })).text();
  const since = readProfile(new DOMParser().parseFromString(html, 'text/html'));
  await rpc('upsert_profile', { p: {
    discogs_username: username,
    ...(since.since ? { discogs_since: since.since } : {}),
    ...(since.rating != null ? { rating: since.rating, rating_count: since.ratingCount } : {}),
  } });
  await chrome.storage.local.set({ syncedAt: Date.now() });
}

export async function start() {
  await syncProfile().catch(e => console.warn('[wenyl] profile', e.message));
}
