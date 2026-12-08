// Commandes ouvertes dans le rayon, sur toutes les pages Discogs : une pastille discrète en bas à droite
// (position fixe, ne décale rien, refermable). Dépliée d'office sur la boutique d'un vendeur concerné.
import { api } from '../lib/api.js';
import { t } from '../lib/format.js';
import { WEB_URL } from '../lib/config.js';
import { readWantCount } from '../lib/discogs-dom.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const WANT_TTL = 6 * 3600e3;

// Disques de la wantlist chez ce vendeur : lus dans Discogs avec la session de l'utilisateur, gardés 6 h, jamais envoyés.
async function wants(seller) {
  const key = 'wants-' + seller;
  const hit = (await chrome.storage.local.get(key))[key];
  if (hit && Date.now() - hit.at < WANT_TTL) return hit.n;
  const res = await fetch(`/seller/${encodeURIComponent(seller)}/mywants`, { credentials: 'include' }).catch(() => null);
  if (!res?.ok) return null;
  const n = readWantCount(new DOMParser().parseFromString(await res.text(), 'text/html'));
  await chrome.storage.local.set({ [key]: { at: Date.now(), n } });
  return n;
}

export async function start() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return;
  const { nearby, nearbyClosed = [] } = await chrome.storage.local.get(['nearby', 'nearbyClosed']);
  if (!nearby || Date.now() - nearby.at > 10 * 60e3) chrome.runtime.sendMessage('nearby').catch(() => {});
  const list = (nearby?.list ?? []).filter(o => !o.my_status);
  if (!list.length) return;
  const here = location.pathname.match(/\/seller\/([^/?#]+)/)?.[1]?.toLowerCase();
  const local = list.find(o => o.seller.toLowerCase() === here);
  // Refermée : ne revient qu'avec une commande nouvelle (ou sur la boutique d'un vendeur concerné).
  if (!local && list.every(o => nearbyClosed.includes(o.code))) return;

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483000;max-width:min(380px,calc(100vw - 32px))';
  const root = host.attachShadow({ mode: 'open' });
  const row = o => `<div class="wy-near-o${o === local ? ' on' : ''}"><div class="wy-row"><b>${esc(o.seller)}</b><span class="wy-muted">${o.km} km</span></div>
    ${o.station ? `<span>Ⓜ ${esc(o.station)}</span>` : ''}
    <span class="wy-muted" data-w="${esc(o.seller)}"></span>
    <a class="wy-btn" href="${WEB_URL}/o/${esc(o.code)}" target="_blank" rel="noopener">${t('nearbyOpen')}</a></div>`;
  root.innerHTML = `<link rel="stylesheet" href="${chrome.runtime.getURL('ui.css')}">
    <button class="wy-pill" type="button" aria-expanded="false"><i></i>${list.length === 1 ? t('nearbyOne') : t('nearbyMany', list.length)}</button>
    <div class="wy wy-near" hidden><div class="wy-h"><b>Wenyl</b><button class="wy-x" type="button" aria-label="${t('nearbyClose')}">×</button></div>
      <div class="wy-b">${(local ? [local, ...list.filter(o => o !== local)] : list).map(row).join('')}</div></div>`;
  const pill = root.querySelector('.wy-pill'), panel = root.querySelector('.wy-near');
  const open = async on => {
    panel.hidden = !on; pill.hidden = on; pill.setAttribute('aria-expanded', on);
    if (!on) return;
    for (const s of root.querySelectorAll('[data-w]')) {
      if (s.textContent) continue;
      const n = await wants(s.dataset.w);
      // Lien vers la page Discogs « wantlist chez ce vendeur », où l'on voit et choisit les annonces.
      s.innerHTML = n ? `<a href="/seller/${encodeURIComponent(s.dataset.w)}/mywants">${n === 1 ? t('nearbyWantOne') : t('nearbyWants', n)}</a>` : n === 0 ? t('nearbyNoWants') : '';
    }
  };
  pill.onclick = () => open(true);
  root.querySelector('.wy-x').onclick = async () => {
    host.remove();
    await chrome.storage.local.set({ nearbyClosed: [...new Set([...nearbyClosed, ...list.map(o => o.code)])].slice(-200) });
  };
  document.body.append(host);
  if (local) open(true);
}
