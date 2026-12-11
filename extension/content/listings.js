// Commandes ouvertes sur tout le parcours Discogs : un marqueur et un bouton « ＋ Commande groupée » sur chaque annonce
// d'un vendeur concerné (boutique, wantlist, recherche, annonces d'un disque, page annonce), un bandeau sur les pages
// du vendeur. Aucune requête par ligne : comparaison avec la liste en cache (service worker, toutes les 15 min).
import { api, rpc, onOrder, ping } from '../lib/api.js';
import { t, closesText } from '../lib/format.js';
import { linePills } from '../shared/lines.js';
import { readListings, readItemPage } from '../lib/discogs-dom.js';
import { hint } from '../lib/hint.js';

let hinted = false; // un seul repère « Ajouter » par page
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const css = () => `<link rel="stylesheet" href="${chrome.runtime.getURL('ui.css')}">`;
const PIN_TTL = 7 * 864e5;
const ERR = { account_too_new: 'accountTooNewShort', order_not_open: 'orderNotOpenShort', over_cap: 'overCapShort' };

// Commandes par vendeur (en minuscules) : la plus proche, plus celles ouvertes par un lien Wenyl (?wenyl=CODE).
async function orders() {
  const { nearby, pinned = [] } = await chrome.storage.local.get(['nearby', 'pinned']);
  const code = new URLSearchParams(location.search).get('wenyl');
  let pins = pinned.filter(p => Date.now() - p.at < PIN_TTL);
  if (code && !pins.some(p => p.code === code.toUpperCase())) {
    const v = await rpc('order_view', { p_code: code }).catch(() => null);
    if (v?.status === 'open' && !v.is_organiser) {
      pins = [...pins, { at: Date.now(), code: v.code, seller: v.seller, station: v.station, km: null, lines: v.lines, closes_at: v.closes_at,
        my_records: v.me?.records ?? [], my_status: v.me?.status ?? null, can_join: true }];
    }
  }
  await chrome.storage.local.set({ pinned: pins });
  const by = new Map();
  for (const o of [...(nearby?.list ?? []), ...pins]) {
    const k = o.seller.toLowerCase();
    if (!by.has(k)) by.set(k, o);
  }
  return by;
}

const where = o => [o.station && `Ⓜ ${esc(o.station)} ${linePills(o.lines)}`, o.km != null && `${o.km} km`, o.closes_at && closesText(o.closes_at)]
  .filter(Boolean).join(' · ');
const mine = (o, id) => (o.my_records ?? []).find(r => String(r.listing_id) === String(id));

function markHtml(o, l) {
  const r = mine(o, l.listingId);
  let btn = '';
  if (r && !r.pending && o.my_status === 'accepted') btn = `<span class="wy-mark-ok">${t('inOrder')}</span>`;
  else if (r) btn = `<button class="wy-add on" type="button" data-rm>${t('inRequest')}</button>`;
  else if (o.can_join !== false) btn = `<button class="wy-add" type="button" data-add>${t('addToGroup')}</button>`;
  return `${css()}<span class="wy-mark"><a class="wy-mark-t" href="#wenyl=${esc(o.code)}">${t('groupOrder')}</a>
    <small>${where(o)}</small>${btn}<small class="wy-mark-err" hidden></small></span>`;
}

// Ajout ou retrait d'un disque, puis mise à jour du cache local (et relecture complète par le service worker).
async function toggle(o, l, add) {
  const res = add
    ? await rpc('add_record', { p_code: o.code, p_record: { listing_id: l.listingId, title: l.title, price_cents: l.priceCents } })
    : await rpc('remove_record', { p_code: o.code, p_listing_id: String(l.listingId) });
  ping(o.code);
  o.my_records = res.records;
  o.my_status = res.status;
  const { nearby, pinned = [] } = await chrome.storage.local.get(['nearby', 'pinned']);
  for (const x of [...(nearby?.list ?? []), ...pinned]) if (x.code === o.code) Object.assign(x, { my_records: res.records, my_status: res.status });
  await chrome.storage.local.set({ nearby, pinned });
  chrome.runtime.sendMessage('nearby').catch(() => {});
}

function mount(o, l, refresh) {
  if (l.anchor.querySelector(':scope > .wy-mark-host')) return;
  const host = document.createElement('span');
  host.className = 'wy-mark-host';
  host.style.cssText = 'display:block;margin-top:6px';
  const root = host.attachShadow({ mode: 'open' });
  const draw = () => {
    root.innerHTML = markHtml(o, l);
    const b = root.querySelector('[data-add],[data-rm]');
    if (!b) return;
    b.onclick = async e => {
      e.preventDefault(); e.stopPropagation();
      b.disabled = true;
      try { await toggle(o, l, b.hasAttribute('data-add')); refresh(); }
      catch (err) {
        b.disabled = false;
        const m = root.querySelector('.wy-mark-err');
        m.textContent = err.message === 'already_added' ? '' : t(ERR[err.message] ?? 'genericError');
        m.hidden = !m.textContent;
      }
    };
    if (!hinted && b.hasAttribute('data-add')) { hinted = true; hint(b, o.code, 'pick', t('hintPick')); }
  };
  host.draw = draw;
  draw();
  l.anchor.append(host);
}

// Bandeau en haut des pages d'un vendeur concerné (boutique, wantlist chez lui, page d'annonce).
function banner(o) {
  const top = document.querySelector('#page_content') ?? document.querySelector('main');
  if (!top) return null;
  let host = document.getElementById('wy-banner');
  if (!host) {
    host = document.createElement('div');
    host.id = 'wy-banner';
    host.attachShadow({ mode: 'open' });
    top.prepend(host);
  }
  const n = (o.my_records ?? []).length;
  host.shadowRoot.innerHTML = `${css()}<div class="wy wy-banner"><div class="wy-h"><b>Wenyl</b><span>${where(o)}</span></div>
    <div class="wy-b"><div class="wy-row"><b>${t('bannerTitle')}</b>
      <a class="wy-btn" href="#wenyl=${esc(o.code)}">${t('nearbyOpen')}</a></div>
    <span class="wy-muted">${o.can_join === false ? t('accountTooNewShort') : n ? (n === 1 ? t('inRequestOne') : t('inRequestMany', n)) : t('bannerHint')}</span></div></div>`;
  return host;
}

export async function start() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return false;
  const by = await orders();
  if (!by.size) return false;
  const here = location.pathname.match(/\/seller\/([^/?#]+)/)?.[1];
  const refresh = () => {
    document.querySelectorAll('.wy-mark-host').forEach(h => h.draw?.());
    const item = readItemPage(document, location.pathname);
    const o = by.get((here ? decodeURIComponent(here) : item?.seller ?? '').toLowerCase());
    if (o) banner(o);
  };
  const apply = () => {
    const item = readItemPage(document, location.pathname);
    for (const l of [...readListings(document), ...(item ? [item] : [])]) {
      const o = by.get(l.seller.toLowerCase());
      if (o) mount(o, l, refresh);
    }
    refresh();
  };
  apply();
  // Acceptation ou refus par l'organisateur : les marqueurs changent en direct.
  for (const o of by.values()) onOrder(o.code, async () => {
    const v = await rpc('order_view', { p_code: o.code }).catch(() => null);
    if (!v?.me) return;
    Object.assign(o, { my_records: v.me.records ?? [], my_status: v.me.status });
    refresh();
  });
  // Listes rendues côté client (wantlist et recherche du marketplace) : on repose les marqueurs à chaque changement.
  let timer;
  // Nos propres ajouts (marqueurs, bandeau) ne relancent pas la recherche : pas de boucle.
  const ours = n => n.nodeType !== 1 || n.classList.contains('wy-mark-host') || n.id === 'wy-banner';
  new MutationObserver(muts => {
    if (muts.every(m => [...m.addedNodes].every(ours) && [...m.removedNodes].every(ours))) return;
    clearTimeout(timer); timer = setTimeout(apply, 300);
  })
    .observe(document.body, { childList: true, subtree: true });
  const item = readItemPage(document, location.pathname);
  return by.has((here ? decodeURIComponent(here) : item?.seller ?? '').toLowerCase());
}
