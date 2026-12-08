// Service worker : commandes ouvertes dans le rayon (toutes les 15 min), compteur sur l'icône, notification Mac/PC.
// Partage la session Supabase des pages (chrome.storage.local).
import './vendor/supabase.js';
import { api, rpc } from './lib/api.js';
import { WEB_URL } from './lib/config.js';

// Même résultat que format.js (langue choisie dans le popup, sinon celle de Chrome).
async function tr(key, ...subs) {
  const { lang } = await chrome.storage.local.get('lang');
  if (!['en', 'de', 'es', 'fr'].includes(lang)) return chrome.i18n.getMessage(key, subs.map(String));
  const e = (await (await fetch(chrome.runtime.getURL(`_locales/${lang}/messages.json`))).json())[key];
  if (!e) return '';
  let m = e.message;
  for (const [name, { content }] of Object.entries(e.placeholders ?? {})) m = m.replaceAll(`$${name.toUpperCase()}$`, content);
  return m.replace(/\$(\d)/g, (_, i) => String(subs[i - 1] ?? ''));
}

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
  await chrome.storage.local.set({ notified: [...new Set([...notified, ...fresh.map(o => o.code)])].slice(-200) });
}

// Organisateur : demandes et ajouts de disques à valider, relus chaque minute (notification une fois par élément).
async function todo() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return;
  const open = (await rpc('my_open_orders').catch(() => [])).filter(o => o.status === 'open');
  const items = [];
  for (const o of open) {
    const v = await rpc('order_view', { p_code: o.code }).catch(() => null);
    for (const m of v?.members ?? []) {
      if (m.is_organiser) continue;
      if (m.status === 'requested') items.push({ key: `${o.code}:${m.id}:req:${m.records.length}`, o, m, n: m.records.length });
      const wait = m.status === 'accepted' ? m.records.filter(r => r.pending) : [];
      if (wait.length) items.push({ key: `${o.code}:${m.id}:add:${wait.map(r => r.listing_id).join(',')}`, o, m, n: wait.length });
    }
  }
  await chrome.storage.local.set({ todo: items.length });
  badge();
  const { todoNotified = [] } = await chrome.storage.local.get('todoNotified');
  for (const it of items.filter(it => !todoNotified.includes(it.key))) {
    chrome.notifications.create('wy-' + it.o.code + '-' + Math.random().toString(36).slice(2, 6), {
      type: 'basic', iconUrl: 'icons/icon-128.png', title: await tr('todoTitle', it.o.seller),
      message: await tr(it.key.includes(':add:') ? 'todoAdd' : 'todoRequest', it.m.username ?? '?', it.n), priority: 2,
    });
  }
  await chrome.storage.local.set({ todoNotified: [...new Set([...todoNotified, ...items.map(it => it.key)])].slice(-300) });
}

// Compteur sur l'icône : à valider (organisateur) + commandes proches jamais vues.
async function badge() {
  const { todo: n = 0, nearby } = await chrome.storage.local.get(['todo', 'nearby']);
  const fresh = (nearby?.list ?? []).filter(o => !o.my_status).length;
  chrome.action.setBadgeText({ text: n + fresh ? String(n + fresh) : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#E8452C' });
}

chrome.notifications.onClicked.addListener(id => {
  if (id.startsWith('wy-')) chrome.tabs.create({ url: `${WEB_URL}/o/${id.slice(3).split('-')[0]}` });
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
  // Lien de connexion de l'e-mail (content/auth.js). Accepté seulement si ce navigateur a demandé un lien
  // dans l'heure : un lien forgé ne peut pas connecter quelqu'un au compte d'un autre.
  if (m?.type === 'session') {
    (async () => {
      const { pendingAt, returnTo } = await chrome.storage.local.get(['pendingAt', 'returnTo']);
      if (!pendingAt || Date.now() - pendingAt > 3600e3) return reply({ ok: false });
      const { error } = await api().auth.setSession({ access_token: m.access_token, refresh_token: m.refresh_token });
      if (error) return reply({ ok: false });
      await chrome.storage.local.remove(['pendingEmail', 'pendingAt', 'returnTo']);
      reply({ ok: true, returnTo });
      refresh();
    })();
    return true; // réponse asynchrone
  }
});
