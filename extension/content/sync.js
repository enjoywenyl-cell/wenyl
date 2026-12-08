import { api, rpc, getProfile, onOrder, ping } from '../lib/api.js';
import { readMe, readProfile, readCart, isCartPath } from '../lib/discogs-dom.js';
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
  if (profile?.discogs_username === me && profile.discogs_since && Date.now() - lastProfileSync < DAY) return;
  const html = await (await fetch(`/user/${encodeURIComponent(me)}`, { credentials: 'include' })).text();
  const p = readProfile(new DOMParser().parseFromString(html, 'text/html'));
  // ponytail: valeurs déclarées par l'extension, falsifiables par un utilisateur technique ;
  // le participant les vérifie sur le profil Discogs une fois le pseudo révélé. OAuth Discogs si accord écrit.
  await rpc('upsert_profile', { p: { discogs_username: me, discogs_since: p.since, rating: p.rating, rating_count: p.ratingCount } });
  await chrome.storage.local.set({ lastProfileSync: Date.now() });
}

const readCartPage = async () =>
  readCart(new DOMParser().parseFromString(await (await fetch('/sell/cart/', { credentials: 'include' })).text(), 'text/html'));
const ids = blocks => new Set(blocks.flatMap(c => c.records).map(r => String(r.listingId)));

// Synchronise le panier de l'organisateur. Tourne sur toute page Discogs qu'il ouvre (le lot 0 a vérifié
// que /sell/cart/?add=<id> et ?remove=<id> fonctionnent). Un verrou évite que deux onglets agissent en même temps.
// Retraits d'abord (membres partis, exclus ou sans paiement à 6 h), puis ajouts des membres acceptés.
async function syncCart() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return;
  await navigator.locks.request('wenyl-cart', async () => {
    let changed = 0;
    const removals = await rpc('pending_cart_removals');
    if (removals.length) {
      for (const p of removals) for (const r of p.records) {
        await fetch(`/sell/cart/?remove=${encodeURIComponent(r.listing_id)}`, { credentials: 'include' });
      }
      const left = ids(await readCartPage());
      for (const p of removals) {
        if (p.records.some(r => left.has(String(r.listing_id)))) continue;
        await rpc('mark_cart_removed', { p_id: p.participation_id });
        changed++;
      }
    }
    const pending = await rpc('pending_cart_adds');
    if (pending.length) {
      const already = ids(await readCartPage());
      for (const p of pending) for (const r of p.records) {
        if (already.has(String(r.listing_id))) continue;
        await fetch(`/sell/cart/?add=${encodeURIComponent(r.listing_id)}`, { credentials: 'include' });
      }
      // Un disque compte comme ajouté seulement s'il est dans le panier du vendeur de la commande ;
      // ses prix sont ceux du panier.
      const cart = await readCartPage();
      for (const p of pending) {
        const recs = inCart(p.records, cart.find(c => c.seller === p.seller)?.records ?? []);
        if (!recs) continue;
        await rpc('mark_cart_added', { p_id: p.participation_id,
          p_records: recs.map(r => ({ listing_id: r.listingId, title: r.title, price_cents: r.priceCents })) });
        changed++;
      }
    }
    if (!changed) return;
    // Participants et autres onglets voient « au panier » tout de suite.
    await Promise.all((await rpc('my_open_orders')).map(o => ping(o.code)));
    if (isCartPath(location.pathname)) location.reload();
  });
}

export async function start() {
  await syncProfile().catch(e => console.warn('[wenyl] profile', e.message));
  const cart = () => syncCart().catch(e => console.warn('[wenyl] cart', e.message));
  await cart();
  // Acceptation sur la web app, ajout d'un participant : signal temps réel, le disque arrive au panier dans la seconde
  // (le panier se recharge seul s'il a changé) et la notification part aussitôt. Retour sur l'onglet = filet de sécurité.
  const { data: { session } } = await api().auth.getSession();
  if (session) for (const o of await rpc('my_open_orders').catch(() => [])) {
    onOrder(o.code, () => { cart(); chrome.runtime.sendMessage('todo').catch(() => {}); });
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { cart(); chrome.runtime.sendMessage('todo').catch(() => {}); } });
}
