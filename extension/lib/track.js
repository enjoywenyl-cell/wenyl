// Suivi de mes commandes pour le service worker (spec parcours §4-5) : une notification par changement d'étape,
// les demandes et ajouts à valider de l'organisateur (une par élément), la relance des commandes à deux.
// Sans import de format.js (qui ne se charge pas dans le service worker) : traducteur à part, même résultat.
import { journey, stepLine, stepTitle, TITLES } from '../shared/journey.js';
import { perHead } from '../shared/split.js';

const LOCALES = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' };

export async function translator() {
  const { lang } = await chrome.storage.local.get('lang');
  const dict = LOCALES[lang] ? await (await fetch(chrome.runtime.getURL(`_locales/${lang}/messages.json`))).json() : null;
  const t = (key, ...subs) => {
    if (!dict) return chrome.i18n.getMessage(key, subs.map(String));
    const e = dict[key];
    if (!e) return '';
    let m = e.message;
    for (const [name, { content }] of Object.entries(e.placeholders ?? {})) m = m.replaceAll(`$${name.toUpperCase()}$`, content);
    return m.replace(/\$(\d)/g, (_, i) => String(subs[i - 1] ?? ''));
  };
  const loc = LOCALES[lang] ?? LOCALES[chrome.i18n.getUILanguage().slice(0, 2)] ?? 'en-GB';
  return {
    t,
    money: (c, cur) => new Intl.NumberFormat(loc, { style: 'currency', currency: cur, maximumFractionDigits: c % 100 ? 2 : 0 }).format(c / 100),
    when: d => new Date(d).toLocaleString(loc, { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    closes: d => t('closesOn', new Date(d).toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short' })),
  };
}

export const notify = (code, title, message, priority = 1, buttons) => {
  const id = 'wy-' + code + '-' + Math.random().toString(36).slice(2, 6);
  chrome.notifications.create(id, { type: 'basic', iconUrl: 'icons/icon-128.png', title, message, priority, ...(buttons ? { buttons } : {}) });
  return id;
};

// Accepter une demande (req) ou les disques en attente d'un membre déjà accepté (add) : bandeau Discogs et notification.
export const acceptTodo = (rpc, it) => it.kind === 'add'
  ? Promise.all(it.listings.map(l => rpc('decide_record', { p_participation: it.pid, p_listing_id: l, p_accept: true })))
  : rpc('set_participation_status', { p_id: it.pid, p_status: 'accepted' });

// Toutes mes commandes en cours. Premier passage (installation, mise à jour) : on mémorise sans notifier.
// unread : commandes dont l'étape a avancé depuis la dernière ouverture (pastille rouge) ; vidé par la popup et le panneau.
// myOrders : résumé pour la liste « Mes commandes » de la popup.
// ponytail: un order_view par commande ; passer à un RPC groupé si un compte en suit beaucoup.
export async function track(rpc) {
  const codes = await rpc('my_orders').catch(() => null);
  if (!codes) return;
  const f = await translator();
  const { stepSeen, todoNotified = [] } = await chrome.storage.local.get(['stepSeen', 'todoNotified']);
  const first = !stepSeen, seen = {}, items = [], mine = [], news = new Set();
  for (const code of codes) {
    const v = await rpc('order_view', { p_code: code }).catch(() => null);
    // Lecture ratée : on garde l'étape connue, sinon elle reviendrait comme « nouvelle » au passage suivant.
    if (!v) {
      for (const k of [code, code + ':boost']) if (stepSeen?.[k]) seen[k] = stepSeen[k];
      continue;
    }
    const j = journey(v);
    seen[code] = j.key;
    mine.push({ code, seller: v.seller, step: j.ended || j.index > 4 ? stepLine(j, v, f) : `${j.index + 1}/5 · ${f.t(TITLES[j.role][j.index])}` });
    if (!first && stepSeen[code] !== j.key) {
      news.add(code);
      // « À valider » a ses propres notifications, une par demande (ci-dessous).
      if (j.key !== 'review') notify(code, stepTitle(j, v, f.t), stepLine(j, v, f), 2);
    }
    const bk = code + ':boost';
    if (stepSeen?.[bk] || v.boosted_at) seen[bk] = 1;
    if (!first && v.boosted_at && !stepSeen[bk] && v.open_ship_cents != null && ['waitAccept', 'waitClose', 'gather'].includes(j.key)) {
      notify(code, f.t('jOrderTitle', v.seller), f.t('jBoostMember', f.money(perHead(v.open_ship_cents, 4), v.currency)));
    }
    if (!v.is_organiser || v.status !== 'open') continue;
    for (const m of v.members ?? []) {
      if (m.is_organiser) continue;
      if (m.status === 'requested') items.push({ key: `${code}:${m.id}:req:${m.records.length}`, v, m, n: m.records.length, kind: 'req', listings: [] });
      const wait = m.status === 'accepted' ? m.records.filter(r => r.pending) : [];
      if (wait.length) items.push({ key: `${code}:${m.id}:add:${wait.map(r => r.listing_id).join(',')}`, v, m, n: wait.length, kind: 'add', listings: wait.map(r => String(r.listing_id)) });
    }
  }
  // todos : demandes en attente, affichées en tête des pages Discogs avec « Accepter » (content/nearby.js).
  const todos = items.map(it => ({ key: it.key, code: it.v.code, seller: it.v.seller, pid: it.m.id, username: it.m.username ?? '?',
    n: it.n, kind: it.kind, listings: it.listings }));
  const { notifActions = {} } = await chrome.storage.local.get('notifActions');
  for (const it of todos.filter(it => !todoNotified.includes(it.key))) {
    news.add(it.code);
    const id = notify(it.code, f.t('todoTitle', it.seller), f.t(it.kind === 'add' ? 'todoAdd' : 'todoRequest', it.username, it.n), 2,
      [{ title: f.t('accept') }, { title: f.t('nearbyOpen') }]);
    notifActions[id] = it;
  }
  // Relu juste avant d'écrire : la popup ou le panneau ont pu vider « unread » pendant ce passage.
  const { unread: now = [] } = await chrome.storage.local.get('unread');
  await chrome.storage.local.set({
    stepSeen: seen, myOrders: mine, todos,
    notifActions: Object.fromEntries(Object.entries(notifActions).slice(-50)),
    unread: [...new Set([...now, ...news])].filter(c => c in seen),
    todoNotified: [...new Set([...todoNotified, ...items.map(it => it.key)])].slice(-300),
  });
}
