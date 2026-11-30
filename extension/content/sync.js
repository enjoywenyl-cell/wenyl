import { api, rpc, getProfile } from '../lib/api.js';
import { readMe, readProfile, readCart } from '../lib/discogs-dom.js';
import { inCart } from '../shared/split.js';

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

async function cartRecords() {
  const html = await (await fetch('/sell/cart/', { credentials: 'include' })).text();
  return readCart(new DOMParser().parseFromString(html, 'text/html')).flatMap(c => c.records);
}

// Ajoute au panier les disques des participants acceptés. Tourne sur toute page Discogs
// ouverte par l'organisateur (le lot 0 a vérifié que /sell/cart/?add=<id> fonctionne).
// Un verrou évite que deux onglets ajoutent les mêmes disques en même temps.
async function syncCart() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return;
  await navigator.locks.request('wenyl-cart', async () => {
    const pending = await rpc('pending_cart_adds');
    if (!pending.length) return;
    const already = new Set((await cartRecords()).map(r => String(r.listingId)));
    for (const p of pending) {
      for (const r of p.records) {
        if (already.has(String(r.listing_id))) continue;
        await fetch(`/sell/cart/?add=${encodeURIComponent(r.listing_id)}`, { credentials: 'include' });
      }
    }
    // Un disque compte comme ajouté seulement s'il est dans le panier ; ses prix sont ceux du panier.
    const cart = await cartRecords();
    let marked = 0;
    for (const p of pending) {
      const recs = inCart(p.records, cart);
      if (!recs) continue;
      await rpc('mark_cart_added', { p_id: p.participation_id,
        p_records: recs.map(r => ({ listing_id: r.listingId, title: r.title, price_cents: r.priceCents })) });
      marked++;
    }
    if (marked && location.pathname.startsWith('/sell/cart')) location.reload();
  });
}

export async function start() {
  await syncProfile().catch(e => console.warn('[wenyl] profile', e.message));
  await syncCart().catch(e => console.warn('[wenyl] cart', e.message));
}
