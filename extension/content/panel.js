// Panneau Wenyl dans Discogs (spec 2026-12-11 §1) : voir, rejoindre et suivre une commande sans quitter Discogs.
// S'ouvre sur #wenyl=<code> (liens de l'extension, popup, notifications). Le site garde le code de remise et la messagerie.
import { rpc, onOrder, ping } from '../lib/api.js';
import { money, t, uiLang, closesText } from '../lib/format.js';
import { WEB_URL } from '../lib/config.js';
import { linePills } from '../shared/lines.js';
import { journey, stepLine, TITLES, saving } from '../shared/journey.js';
import { perHead } from '../shared/split.js';
import { crew } from '../lib/crew.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LOCALES = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' };
const ERR = { order_not_open: 'orderNotOpenShort', not_allowed: 'genericError' };
const codeFromHash = () => location.hash.match(/^#wenyl=([A-Z0-9]+)$/i)?.[1]?.toUpperCase() ?? null;
const when = d => new Date(d).toLocaleString(LOCALES[uiLang()], { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const shop = (v, path) => `https://www.discogs.com/seller/${encodeURIComponent(v.seller)}${path}?wenyl=${v.code}#wenyl=${v.code}`;
const n = (one, many, k) => k === 1 ? t(one) : t(many, k);
const F = { t, money, when, closes: closesText };
const lastIndex = new Map(); // code → étape affichée, pour animer l'étape franchie

let host = null;
const listening = new Set();

function frame() {
  if (host) return host;
  host = document.createElement('div');
  host.id = 'wy-panel';
  host.style.cssText = 'position:fixed;top:0;right:0;bottom:0;width:min(400px,100vw);z-index:2147483001';
  host.attachShadow({ mode: 'open' });
  document.body.append(host);
  return host;
}

function close() {
  if (host) host.hidden = true;
  history.replaceState(null, '', location.pathname + location.search);
}

const place = v => `<div class="wy-place">
  <span>Ⓜ <b>${esc(v.station)}</b> ${linePills(v.lines)}</span>
  ${v.slots ? `<span class="wy-muted">${esc(v.slots)}</span>` : ''}
  ${v.status === 'open' ? `<span class="wy-hot">${closesText(v.closes_at)}${v.postponed ? ' · ' + t('postponedOnce') : ''}</span>` : ''}
  <span class="wy-muted">${n('participantsOne', 'participantsMany', v.counts.members)} · ${n('recordsOne', 'recordsMany', v.counts.records)}</span></div>`;

// Jauge vers 4 participants : port de l'ouverture partagé à n, puis à 4 (spec parcours §5).
function gauge(v) {
  if (v.status !== 'open' || v.open_ship_cents == null) return '';
  if (v.free_shipping_threshold_cents != null && v.counts.goods_cents >= v.free_shipping_threshold_cents) return '';
  const k = Math.max(1, v.counts.members), m = c => money(c, v.currency);
  return `<div class="wy-gauge"><i style="width:${Math.min(k, 4) * 25}%"></i></div>
    <span class="wy-muted">${t('jGauge', k, m(perHead(v.open_ship_cents, k)), m(perHead(v.open_ship_cents, 4)))}</span>`;
}

// Demandes à valider, en cartes avec « Accepter » dans l'étape en cours (plus besoin d'ouvrir les détails).
function requests(v) {
  return (v.members ?? []).filter(m => !m.is_organiser).flatMap(m => {
    if (m.status === 'requested') return [`<div class="wy-req"><p>${t('todoRequest', esc(m.username), m.records.length)}</p>
      <small class="wy-muted">${m.records.map(r => esc(r.title)).join(' · ')}</small>
      <div class="wy-row"><button class="wy-btn" type="button" data-accept="${m.id}">${t('accept')}</button>
      <button class="wy-btn sec" type="button" data-decline="${m.id}">${t('decline')}</button></div></div>`];
    if (m.status !== 'accepted') return [];
    return m.records.filter(r => r.pending).map(r => `<div class="wy-req"><p>${t('wantsToAdd', esc(m.username))} <b>${esc(r.title)}</b></p>
      <div class="wy-row"><button class="wy-btn" type="button" data-okrec="${m.id}|${esc(r.listing_id)}">${t('accept')}</button>
      <button class="wy-btn sec" type="button" data-norec="${m.id}|${esc(r.listing_id)}">${t('decline')}</button></div></div>`);
  }).join('');
}

// Bouton principal (ou rien : la phrase dit qui on attend) de l'étape en cours.
function action(j, v) {
  switch (j.key) {
    case 'pick': return `<a class="wy-btn" href="${shop(v, '/mywants')}">${t('pickWants')}</a>
      <a class="wy-btn sec" href="${shop(v, '/profile')}">${t('pickShop')}</a>${gauge(v)}`;
    case 'waitAccept': return gauge(v);
    case 'waitClose': return gauge(v);
    case 'review': return requests(v);
    case 'gather': return gauge(v) + `<a class="wy-btn sec" href="/sell/cart/">${t('closeInCart')}</a>`;
    case 'pay': return amounts(v);
    case 'pickup': return `<a class="wy-btn" href="${WEB_URL}/o/${v.code}" target="_blank" rel="noopener">${t('myHandoverCode')}</a>`;
    case 'shares': return `<a class="wy-btn" href="/sell/cart/">${t('computeShares')}</a>`;
    case 'order': return `<label class="wy-muted">${t('orderId')}<input type="text" data-oid></label>
      <button class="wy-btn" type="button" data-ordered>${t('saveOrderId')}</button>`;
    case 'arrive': return `<button class="wy-btn" type="button" data-arrived>${t('markArrived')}</button>`;
    case 'handover': return `<a class="wy-btn" href="${WEB_URL}/o/${v.code}" target="_blank" rel="noopener">${t('handoverOnPhone')}</a>`;
    default: return '';
  }
}

// Économie de port : dès que les parts sont connues, en grand une fois la commande terminée.
function saved(v, j) {
  const s = saving(v);
  if (!s || j.ended || (v.is_organiser ? j.index < 2 : j.index < 2 || j.key === 'waitShares')) return '';
  const m = c => money(c, v.currency);
  return `<div class="wy-saved${j.index > 4 ? ' big' : ''}"><span>${t('jSaved', m(s))}</span>
    <small>${t('jSavedDetail', m(v.me.solo_ship_cents), m(v.me.ship_cents))}</small></div>`;
}

function checklist(v, j) {
  if (j.ended) return `<p class="wy-ended">${stepLine(j, v, F)}</p>`;
  const jumped = (lastIndex.get(v.code) ?? j.index) < j.index;
  lastIndex.set(v.code, j.index);
  const items = TITLES[j.role].map((k, i) => {
    if (i < j.index) return `<li class="done${jumped && i === j.index - 1 ? ' just' : ''}">${t(k)}</li>`;
    if (i > j.index) return `<li>${t(k)}</li>`;
    return `<li class="on"><b>${t(k)}</b><p>${stepLine(j, v, F)}</p>${action(j, v)}</li>`;
  }).join('');
  return `<div class="wy-prog" role="progressbar" aria-valuemin="0" aria-valuemax="5" aria-valuenow="${j.index}">
      <i style="width:${j.index * 20}%"></i></div>
    <ol class="wy-check">${items}</ol>${j.index > 4 ? `<p class="wy-good">${stepLine(j, v, F)}</p>` : ''}${saved(v, j)}`;
}

function amounts(v) {
  const me = v.me, goods = (me.records ?? []).reduce((s, r) => s + (r.price_cents ?? 0), 0);
  const m = c => money(c ?? 0, v.currency);
  const methods = (v.organiser.payment_methods ?? []).map(p => `<div><span>${esc(p.type)}${p.preferred ? ' ★' : ''}</span>
    <span>${esc(p.handle)} <button class="wy-btn sec wy-sm" type="button" data-copy="${esc(p.handle)}">${t('copy')}</button></span></div>`).join('');
  return `<div class="wy-list">
      <div><span>${t('records')}</span><span>${m(goods)}</span></div>
      <div><span>${t('shipping')}</span><span>${m(me.ship_cents)}</span></div>
      ${me.tax_cents ? `<div><span>${t('tax')}</span><span>${m(me.tax_cents)}</span></div>` : ''}</div>
    <p class="wy-big">${m(me.due_cents)}</p>
    <div class="wy-list">${methods}${v.organiser.phone ? `<div><span>${t('phone')}</span><span>${esc(v.organiser.phone)}</span></div>` : ''}</div>`;
}

function member(v) {
  const me = v.me;
  if (!me || !(me.records ?? []).length) return '';
  const open = v.status === 'open' && ['requested', 'accepted'].includes(me.status);
  const recs = me.records.map(r => `<div><span>${esc(r.title)}${r.pending ? ` <i class="wy-chip wait">${t('waiting')}</i>` : ''}</span>
    <span>${r.price_cents ? money(r.price_cents, v.currency) : ''}${open && (me.status === 'requested' || r.pending)
      ? ` <button class="wy-btn sec wy-sm" type="button" data-unrec="${esc(r.listing_id)}">${t('removeRecord')}</button>` : ''}</span></div>`).join('');
  return `<b>${t('myRecords')}</b><div class="wy-list">${recs}</div>
    ${open ? `<button class="wy-btn sec" type="button" data-withdraw>${t('withdraw')}</button>` : ''}`;
}

function organiser(v) {
  const others = (v.members ?? []).filter(m => !m.is_organiser && ['requested', 'accepted', 'paid', 'handed'].includes(m.status));
  const rows = others.map(m => {
    let act = '';
    if (v.status === 'closed' && v.dues_at && m.status === 'accepted') act = `<button class="wy-btn wy-sm" data-paid="${m.id}">${t('markPaid')}</button>`;
    const k = m.records.filter(r => !r.pending).length;
    return `<div><span>${esc(m.username)}</span><span>${n('recordsOne', 'recordsMany', k)}${m.due_cents != null ? ' · ' + money(m.due_cents, v.currency) : ''} · ${t(m.status === 'handed' ? 'handedOver' : m.status)} ${act}</span></div>`;
  }).join('');
  return `<div class="wy-list">${rows}</div>`;
}

async function draw(code) {
  const root = frame().shadowRoot;
  frame().hidden = false;
  const v = await rpc('order_view', { p_code: code }).catch(() => null);
  const j = v ? journey(v) : null;
  if (j) {
    // Commande vue : sa pastille « étape avancée » disparaît.
    const { unread = [] } = await chrome.storage.local.get('unread');
    await chrome.storage.local.set({ activeOrder: { code: v.code, key: j.key }, unread: unread.filter(c => c !== v.code) });
  }
  const open = j?.key === 'collect' ? ' open' : '';
  const team = v?.is_organiser ? await crew(v.code, v.members) : '';
  const detail = v ? (v.is_organiser ? organiser(v) : member(v)) : '';
  root.innerHTML = `<link rel="stylesheet" href="${chrome.runtime.getURL('ui.css')}">
    <aside class="wy wy-panel"><div class="wy-h"><b>Wenyl</b><button class="wy-x" type="button" aria-label="${t('nearbyClose')}">×</button></div>
    ${v ? `<div class="wy-seller"><small>${t('groupOrderAt')}</small><b>${esc(v.seller)}</b></div>` : ''}
    <div class="wy-b">${!v ? `<p>${t('genericError')}</p>` : `${place(v)}${team}${checklist(v, j)}
      ${detail ? `<details class="wy-details"${open}><summary>${t('jDetails')}</summary>${detail}</details>` : ''}
      <a class="wy-muted" href="${WEB_URL}/o/${v.code}" target="_blank" rel="noopener">${t('openOnWenyl')}</a>`}
      <span class="wy-mark-err" data-err hidden></span></div></aside>`;
  root.querySelector('.wy-x').onclick = close;
  if (v) bind(root, v);
}

function bind(root, v) {
  const err = root.querySelector('[data-err]');
  const on = (sel, fn) => root.querySelectorAll(sel).forEach(b => {
    b.onclick = async () => {
      b.disabled = true;
      try { await fn(b); ping(v.code); await draw(v.code); }
      catch (e) { b.disabled = false; err.textContent = t(ERR[e.message] ?? 'genericError'); err.hidden = false; }
    };
  });
  root.querySelectorAll('[data-copy]').forEach(b => {
    b.onclick = async () => { await navigator.clipboard.writeText(b.dataset.copy).catch(() => {}); b.textContent = t('copied'); };
  });
  on('[data-unrec]', b => rpc('remove_record', { p_code: v.code, p_listing_id: b.dataset.unrec }));
  on('[data-withdraw]', () => rpc('set_participation_status', { p_id: v.me.id, p_status: 'withdrawn' }));
  on('[data-accept]', b => rpc('set_participation_status', { p_id: b.dataset.accept, p_status: 'accepted' }));
  on('[data-decline]', b => rpc('set_participation_status', { p_id: b.dataset.decline, p_status: 'removed' }));
  on('[data-paid]', b => rpc('set_participation_status', { p_id: b.dataset.paid, p_status: 'paid' }));
  const decide = ok => b => { const [p, l] = (ok ? b.dataset.okrec : b.dataset.norec).split('|'); return rpc('decide_record', { p_participation: p, p_listing_id: l, p_accept: ok }); };
  on('[data-okrec]', decide(true));
  on('[data-norec]', decide(false));
  on('[data-ordered]', () => rpc('set_order_status', { p_order: v.id, p_status: 'ordered', p_discogs_order_id: root.querySelector('[data-oid]').value.trim() }));
  on('[data-arrived]', () => rpc('set_order_status', { p_order: v.id, p_status: 'arrived' }));
}

async function openFromHash() {
  const code = codeFromHash();
  if (!code) return;
  if (!listening.has(code)) {
    listening.add(code);
    // Mise à jour en direct si le panneau montre toujours cette commande.
    onOrder(code, () => { if (host && !host.hidden && codeFromHash() === code) draw(code).catch(() => {}); });
  }
  await draw(code);
}

export function start() {
  openFromHash().catch(e => console.warn('[wenyl] panel', e.message));
  addEventListener('hashchange', () => openFromHash().catch(e => console.warn('[wenyl] panel', e.message)));
}
