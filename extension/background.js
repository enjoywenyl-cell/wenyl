// Service worker : commandes ouvertes dans le rayon (toutes les 15 min), compteur sur l'icône, notification Mac/PC.
// Partage la session Supabase des pages (chrome.storage.local).
import './vendor/supabase.js';
import { api, rpc } from './lib/api.js';
import { track as trackOrders, translator, notify } from './lib/track.js';

const tr = async (key, ...subs) => (await translator()).t(key, ...subs);

async function refresh() {
  const { data: { session } } = await api().auth.getSession();
  const list = session ? await rpc('nearby_orders').catch(() => null) : [];
  if (!list) return;
  const fresh = list.filter(o => !o.my_status);
  await chrome.storage.local.set({ nearby: { at: Date.now(), list } });
  badge();
  // Une notification par commande jamais vue.
  const { notified = [] } = await chrome.storage.local.get('notified');
  for (const o of fresh.filter(o => !notified.includes(o.code))) {
    chrome.notifications.create('wy-' + o.code, {
      type: 'basic', iconUrl: 'icons/icon-128.png', title: await tr('notifTitle'),
      message: `${o.seller}${o.station ? ' · Ⓜ ' + o.station : ''} · ${o.km} km`, priority: 1,
    });
  }
  // Relance (spec parcours §5) : une deuxième fois, seulement pour une commande déjà notifiée.
  const boosted = fresh.filter(o => o.boosted_at && notified.includes(o.code) && !notified.includes(o.code + ':boost'));
  const f = boosted.length ? await translator() : null;
  for (const o of boosted) notify(o.code, f.t('jBoostNearby', o.seller, f.closes(o.closes_at)), `${o.station ? 'Ⓜ ' + o.station + ' · ' : ''}${o.km} km`);
  await chrome.storage.local.set({ notified: [...new Set([...notified, ...fresh.map(o => o.code), ...boosted.map(o => o.code + ':boost')])].slice(-300) });
}

// Mes commandes, chaque minute : étapes, demandes à valider, relances (lib/track.js).
async function todo() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return;
  await trackOrders(rpc);
  badge();
}

// Pastille sur l'icône : étapes avancées et commandes proches pas encore vues (vidées à l'ouverture de la popup).
async function badge() {
  const { unread = [], nearby, nearbySeen = [] } = await chrome.storage.local.get(['unread', 'nearby', 'nearbySeen']);
  const fresh = (nearby?.list ?? []).filter(o => !o.my_status && !nearbySeen.includes(o.code)).length;
  const n = unread.length + fresh;
  chrome.action.setBadgeText({ text: n ? String(n) : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#E8452C' });
}
chrome.storage.onChanged.addListener(c => { if (c.unread || c.nearbySeen) badge(); });

chrome.notifications.onClicked.addListener(id => {
  if (id.startsWith('wy-')) chrome.tabs.create({ url: `https://www.discogs.com/#wenyl=${id.slice(3).split('-')[0]}` });
  chrome.notifications.clear(id);
});
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'nearby') refresh(); if (a.name === 'todo') todo(); });
const setup = () => { chrome.alarms.create('nearby', { periodInMinutes: 15 }); chrome.alarms.create('todo', { periodInMinutes: 1 }); refresh(); todo(); };
chrome.runtime.onInstalled.addListener(setup);
chrome.runtime.onStartup.addListener(setup);
// Pages Discogs (liste de plus de 10 min) et popup (après connexion ou changement de rayon) demandent une relecture.
chrome.runtime.onMessage.addListener((m, _, reply) => {
  if (m === 'nearby') refresh();
  if (m === 'todo') todo();
  // Popup ouverte = tout est vu : étapes avancées et commandes proches, y compris celles de la relecture qu'elle déclenche.
  if (m === 'seen') {
    (async () => {
      await chrome.storage.local.set({ unread: [] });
      await refresh();
      const { nearby } = await chrome.storage.local.get('nearby');
      await chrome.storage.local.set({ nearbySeen: (nearby?.list ?? []).map(o => o.code).slice(-300) });
    })();
  }
  // Lien de connexion de l'e-mail (content/auth.js). Accepté seulement si ce navigateur a demandé un lien
  // dans l'heure : un lien forgé ne peut pas connecter quelqu'un au compte d'un autre.
  // Ce navigateur attend-il un lien ? (page wenyl.app/auth, avant d'intercepter le bouton)
  if (m?.type === 'pending') {
    chrome.storage.local.get('pendingAt').then(({ pendingAt }) => reply({ pending: !!pendingAt && Date.now() - pendingAt < 3600e3 }));
    return true;
  }
  if (m?.type === 'session' || m?.type === 'verify') {
    (async () => {
      const { pendingAt, returnTo } = await chrome.storage.local.get(['pendingAt', 'returnTo']);
      if (!pendingAt || Date.now() - pendingAt > 3600e3) return reply({ ok: false });
      // verify : jeton du lien (?th=), vérifié seulement au clic ; session : ancien lien (#access_token=).
      const { error } = m.type === 'verify'
        ? await api().auth.verifyOtp({ token_hash: m.token_hash, type: 'email' })
        : await api().auth.setSession({ access_token: m.access_token, refresh_token: m.refresh_token });
      if (error) return reply({ ok: false });
      await chrome.storage.local.remove(['pendingEmail', 'pendingAt', 'returnTo']);
      reply({ ok: true, returnTo });
      refresh();
    })();
    return true; // réponse asynchrone
  }
});
