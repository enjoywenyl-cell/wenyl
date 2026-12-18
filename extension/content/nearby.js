// Bandeau Wenyl en haut des pages Discogs (position fixe, ne décale rien, refermable).
// Organisateur : les demandes à valider, avec « Accepter ». Connecté : les commandes ouvertes dans le rayon.
// Pas encore inscrit : les commandes ouvertes près de chez soi (aperçu anonyme lu par la popup), sinon une invitation à commencer.
// Les pages d'un vendeur concerné ont leur propre bandeau (listings.js) : on n'y répète pas les commandes proches.
import { api, rpc, ping } from '../lib/api.js';
import { t, closesText } from '../lib/format.js';
import { linePills } from '../shared/lines.js';
import { readWantCount } from '../lib/discogs-dom.js';
import { acceptTodo } from '../lib/track.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const WANT_TTL = 6 * 3600e3;
const where = o => [o.station && `Ⓜ ${esc(o.station)} ${linePills(o.lines)}`, o.km != null && `${o.km} km`,
  o.closes_at && `<span class="wy-hot">${closesText(o.closes_at)}</span>`].filter(Boolean).join(' · ');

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

// Ce que montre le bandeau, et la clé qui le fait revenir après fermeture (seulement si quelque chose de nouveau apparaît).
async function content(skipNearby) {
  const { data: { session } } = await api().auth.getSession();
  const s = await chrome.storage.local.get(['nearby', 'todos', 'preview']);
  if (!session) {
    const list = s.preview?.list ?? [];
    if (list.length) return { keys: list.map(o => `p:${o.seller}`), head: list.length === 1 ? t('nearbyOne') : t('nearbyMany', list.length),
      rows: list.slice(0, 3).map(o => `<div class="wy-bar-o"><b>${esc(o.seller)}</b><span>${where(o)}</span></div>`).join(''),
      foot: `<p class="wy-muted">${t('signupWhy')}</p><button class="wy-btn" type="button" data-start>${t('ctaStart')}</button>` };
    return { keys: ['cta'], head: t('ctaLine'), rows: '', foot: `<p class="wy-muted">${t('signupWhy')}</p><button class="wy-btn" type="button" data-start>${t('ctaStart')}</button>` };
  }
  if (!s.nearby || Date.now() - s.nearby.at > 10 * 60e3) chrome.runtime.sendMessage('nearby').catch(() => {});
  const todos = s.todos ?? [];
  const near = skipNearby ? [] : (s.nearby?.list ?? []).filter(o => !o.my_status);
  if (!todos.length && !near.length) return null;
  const req = todos.map(it => `<div class="wy-bar-o wy-req"><span><b>${esc(it.seller)}</b> · ${t(it.kind === 'add' ? 'todoAdd' : 'todoRequest', esc(it.username), it.n)}</span>
    <span class="wy-row"><button class="wy-btn wy-sm" type="button" data-accept="${esc(it.key)}">${t('accept')}</button>
    <a class="wy-btn sec wy-sm" href="#wenyl=${esc(it.code)}">${t('nearbyOpen')}</a></span></div>`).join('');
  const rows = near.slice(0, 3).map(o => `<div class="wy-bar-o"><span><b>${esc(o.seller)}</b> · ${where(o)}
      <span class="wy-muted" data-w="${esc(o.seller)}"></span></span>
    <a class="wy-btn wy-sm" href="#wenyl=${esc(o.code)}">${t('nearbyOpen')}</a></div>`).join('');
  return { keys: [...todos.map(it => it.key), ...near.map(o => o.code)], todos,
    head: todos.length ? t('reqTitle') : near.length === 1 ? t('nearbyOne') : t('nearbyMany', near.length),
    rows: req + (req && rows ? `<b class="wy-bar-sub">${near.length === 1 ? t('nearbyOne') : t('nearbyMany', near.length)}</b>` : '') + rows, foot: '' };
}

export async function start({ skipNearby = false } = {}) {
  const c = await content(skipNearby);
  if (!c) return;
  const { barClosed = [] } = await chrome.storage.local.get('barClosed');
  if (c.keys.every(k => barClosed.includes(k))) return;

  const host = document.createElement('div');
  host.id = 'wy-bar';
  host.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483000;width:min(640px,calc(100vw - 24px))';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<link rel="stylesheet" href="${chrome.runtime.getURL('ui.css')}">
    <div class="wy wy-top"><div class="wy-h"><b>Wenyl · ${c.head}</b><button class="wy-x" type="button" aria-label="${t('nearbyClose')}">×</button></div>
    <div class="wy-b">${c.rows}${c.foot}<span class="wy-mark-err" data-err hidden></span></div></div>`;
  const close = async () => {
    host.remove();
    await chrome.storage.local.set({ barClosed: [...new Set([...barClosed, ...c.keys])].slice(-300) });
  };
  root.querySelector('.wy-x').onclick = close;
  // « Voir la commande » ouvre le panneau (#wenyl=) : le bandeau s'efface.
  root.querySelectorAll('a[href^="#wenyl="]').forEach(a => a.addEventListener('click', () => host.remove()));
  root.querySelector('[data-start]')?.addEventListener('click', () => { chrome.runtime.sendMessage('welcome').catch(() => {}); close(); });
  root.querySelectorAll('[data-accept]').forEach(b => {
    b.onclick = async () => {
      const it = c.todos.find(x => x.key === b.dataset.accept);
      b.disabled = true;
      try {
        await acceptTodo(rpc, it);
        ping(it.code);
        b.closest('.wy-req').remove();
        const { todos = [] } = await chrome.storage.local.get('todos');
        await chrome.storage.local.set({ todos: todos.filter(x => x.key !== it.key) });
        chrome.runtime.sendMessage('todo').catch(() => {});
        if (!root.querySelector('.wy-bar-o')) host.remove();
      } catch {
        b.disabled = false;
        const e = root.querySelector('[data-err]'); e.textContent = t('genericError'); e.hidden = false;
      }
    };
  });
  document.body.append(host);
  for (const s of root.querySelectorAll('[data-w]')) {
    const n = await wants(s.dataset.w);
    // Lien vers la page Discogs « wantlist chez ce vendeur », où l'on voit et choisit les annonces.
    s.innerHTML = n ? ` · <a href="/seller/${encodeURIComponent(s.dataset.w)}/mywants">${n === 1 ? t('nearbyWantOne') : t('nearbyWants', n)}</a>` : '';
  }
}
