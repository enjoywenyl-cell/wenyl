// Service worker : commandes ouvertes dans le rayon (toutes les 15 min), compteur sur l'icône, notification Mac/PC.
// Partage la session Supabase des pages (chrome.storage.local).
import './vendor/supabase.js';
import { api, rpc } from './lib/api.js';
import { track as trackOrders, translator, notify, acceptTodo } from './lib/track.js';
import { step } from './lib/funnel.js';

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

// Pastille sur l'icône : seulement les commandes dont l'étape a avancé (ou une demande arrivée) depuis la dernière
// ouverture de la popup, qui la vide. Les commandes proches ont leur bandeau Discogs et leur notification, pas de pastille.
async function badge() {
  const { unread = [] } = await chrome.storage.local.get('unread');
  chrome.action.setBadgeText({ text: unread.length ? String(unread.length) : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#E8452C' });
}
chrome.storage.onChanged.addListener(c => { if (c.unread) badge(); });

// Boutons des notifications de demande : 0 = Accepter, 1 = Voir la commande.
chrome.notifications.onButtonClicked.addListener(async (id, i) => {
  const { notifActions = {} } = await chrome.storage.local.get('notifActions');
  const it = notifActions[id];
  chrome.notifications.clear(id);
  if (!it) return;
  if (i === 1) return chrome.tabs.create({ url: `https://www.discogs.com/#wenyl=${it.code}` });
  await acceptTodo(rpc, it).catch(e => console.warn('[wenyl] accept', e.message));
  todo();
});
const welcome = () => chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
chrome.notifications.onClicked.addListener(id => {
  if (id.startsWith('wy-')) chrome.tabs.create({ url: `https://www.discogs.com/#wenyl=${id.slice(3).split('-')[0]}` });
  chrome.notifications.clear(id);
});
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'nearby') refresh(); if (a.name === 'todo') todo(); });
const setup = () => { chrome.alarms.create('nearby', { periodInMinutes: 15 }); chrome.alarms.create('todo', { periodInMinutes: 1 }); refresh(); todo(); };
chrome.runtime.onInstalled.addListener(d => {
  setup();
  // Première installation : page d'accueil (épingler l'icône, commandes proches, inscription).
  // Mise à jour : les installations d'avant l'entonnoir (≤ 0.7.2) sont comptées une fois, sans page d'accueil.
  if (d.reason === 'install' || d.reason === 'update') step('install');
  if (d.reason === 'install') welcome();
});
chrome.runtime.onStartup.addListener(setup);
// Pages Discogs (liste de plus de 10 min) et popup (après connexion ou changement de rayon) demandent une relecture.
chrome.runtime.onMessage.addListener((m, _, reply) => {
  if (m === 'nearby') refresh();
  if (m === 'todo') todo();
  if (m === 'welcome') welcome();
  // Popup ouverte = tout est vu : la pastille se vide, quel que soit l'écran affiché.
  if (m === 'seen') chrome.storage.local.set({ unread: [] }).then(refresh);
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
      step('verified');
      await chrome.storage.local.remove(['pendingEmail', 'pendingAt', 'returnTo']);
      reply({ ok: true, returnTo });
      refresh();
    })();
    return true; // réponse asynchrone
  }
});
