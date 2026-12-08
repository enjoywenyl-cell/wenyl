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
  chrome.action.setBadgeText({ text: fresh.length ? String(fresh.length) : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#E8452C' });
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

chrome.notifications.onClicked.addListener(id => {
  if (id.startsWith('wy-')) chrome.tabs.create({ url: `${WEB_URL}/o/${id.slice(3)}` });
  chrome.notifications.clear(id);
});
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'nearby') refresh(); });
chrome.runtime.onInstalled.addListener(() => { chrome.alarms.create('nearby', { periodInMinutes: 15 }); refresh(); });
chrome.runtime.onStartup.addListener(refresh);
// Pages Discogs (liste de plus de 10 min) et popup (après connexion ou changement de rayon) demandent une relecture.
chrome.runtime.onMessage.addListener(m => { if (m === 'nearby') refresh(); });
