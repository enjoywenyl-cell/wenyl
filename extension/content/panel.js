// Panneau Wenyl dans Discogs (spec 2026-12-11 §1) : voir, rejoindre et suivre une commande sans quitter Discogs.
// S'ouvre sur #wenyl=<code> (liens de l'extension, popup, notifications). Le site garde le code de remise et la messagerie.
import { rpc, onOrder, ping } from '../lib/api.js';
import { money, t, uiLang, closesText } from '../lib/format.js';
import { WEB_URL } from '../lib/config.js';
import { linePills } from '../shared/lines.js';
import { payDeadline } from '../shared/deadline.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LOCALES = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' };
const STEPS = ['open', 'closed', 'ordered', 'arrived', 'done'];
const STEP_KEYS = ['stepOpen', 'stepClosed', 'stepOrdered', 'stepArrived', 'stepDone'];
const ERR = { order_not_open: 'orderNotOpenShort', not_allowed: 'genericError' };
const codeFromHash = () => location.hash.match(/^#wenyl=([A-Z0-9]+)$/i)?.[1]?.toUpperCase() ?? null;
const when = d => new Date(d).toLocaleString(LOCALES[uiLang()], { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const shop = (v, path) => `https://www.discogs.com/seller/${encodeURIComponent(v.seller)}${path}?wenyl=${v.code}#wenyl=${v.code}`;
const n = (one, many, k) => k === 1 ? t(one) : t(many, k);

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

const steps = status => `<ol class="wy-steps">${STEP_KEYS.map((k, i) => {
  const at = STEPS.indexOf(status);
  return `<li class="${i === at ? 'on' : i < at ? 'done' : ''}">${t(k)}</li>`;
}).join('')}</ol>`;

const place = v => `<div class="wy-place">
  <span>Ⓜ <b>${esc(v.station)}</b> ${linePills(v.lines)}</span>
  ${v.slots ? `<span class="wy-muted">${esc(v.slots)}</span>` : ''}
  ${v.status === 'open' ? `<span class="wy-hot">${closesText(v.closes_at)}${v.postponed ? ' · ' + t('postponedOnce') : ''}</span>` : ''}
  <span class="wy-muted">${n('participantsOne', 'participantsMany', v.counts.members)} · ${n('recordsOne', 'recordsMany', v.counts.records)}</span></div>`;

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
    <span class="wy-hot">${t('payBefore', esc(v.organiser.username ?? ''), when(payDeadline(v.dues_at)))}</span>
    <div class="wy-list">${methods}${v.organiser.phone ? `<div><span>${t('phone')}</span><span>${esc(v.organiser.phone)}</span></div>` : ''}</div>`;
}

function member(v) {
  const me = v.me;
  const inside = me && ['requested', 'accepted', 'paid', 'handed'].includes(me.status);
  if (v.status === 'open' && !inside) {
    return `<p>${t('panelPickHint')}</p>
      <a class="wy-btn" href="${shop(v, '/mywants')}">${t('pickWants')}</a>
      <a class="wy-btn sec" href="${shop(v, '/profile')}">${t('pickShop')}</a>
      <span class="wy-muted">${t('zeroNow')}</span>`;
  }
  if (v.status === 'open') {
    const recs = (me.records ?? []).map(r => `<div><span>${esc(r.title)}${r.pending ? ` <i class="wy-chip wait">${t('waiting')}</i>` : ''}</span>
      <span>${r.price_cents ? money(r.price_cents, v.currency) : ''}${me.status === 'requested' || r.pending
        ? ` <button class="wy-btn sec wy-sm" type="button" data-unrec="${esc(r.listing_id)}">${t('removeRecord')}</button>` : ''}</span></div>`).join('');
    return `<b>${t('myRecords')}</b><div class="wy-list">${recs}</div>
      <span>${t(me.status)}</span>
      <a class="wy-btn sec" href="${shop(v, '/mywants')}">${t('pickWants')}</a>
      <button class="wy-btn sec" type="button" data-withdraw>${t('withdraw')}</button>
      <span class="wy-muted">${t('zeroNow')}</span>`;
  }
  if (v.status === 'closed' && me?.status === 'accepted') return v.dues_at ? amounts(v) : `<p>${t('duesPending')}</p>`;
  if (v.status === 'arrived' && me?.status === 'paid') return `<a class="wy-btn" href="${WEB_URL}/o/${v.code}" target="_blank" rel="noopener">${t('myHandoverCode')}</a>`;
  return me ? `<p>${t(me.status === 'handed' ? 'handedOver' : me.status)}</p>` : '';
}

function organiser(v) {
  const others = (v.members ?? []).filter(m => !m.is_organiser && ['requested', 'accepted', 'paid', 'handed'].includes(m.status));
  const rows = others.map(m => {
    let act = '';
    if (v.status === 'open' && m.status === 'requested') act = `<button class="wy-btn wy-sm" data-accept="${m.id}">${t('accept')}</button>
      <button class="wy-btn sec wy-sm" data-decline="${m.id}">${t('decline')}</button>`;
    if (v.status === 'closed' && v.dues_at && m.status === 'accepted') act = `<button class="wy-btn wy-sm" data-paid="${m.id}">${t('markPaid')}</button>`;
    const adds = v.status === 'open' && m.status === 'accepted' ? m.records.filter(r => r.pending).map(r =>
      `<div><span>${t('wantsToAdd', esc(m.username))} <b>${esc(r.title)}</b></span><span>
        <button class="wy-btn wy-sm" data-okrec="${m.id}|${esc(r.listing_id)}">${t('accept')}</button>
        <button class="wy-btn sec wy-sm" data-norec="${m.id}|${esc(r.listing_id)}">${t('decline')}</button></span></div>`).join('') : '';
    const k = m.records.filter(r => !r.pending).length;
    return `<div><span>${esc(m.username)}</span><span>${n('recordsOne', 'recordsMany', k)}${m.due_cents != null ? ' · ' + money(m.due_cents, v.currency) : ''} · ${t(m.status === 'handed' ? 'handedOver' : m.status)} ${act}</span></div>${adds}`;
  }).join('');
  let next = '';
  if (v.status === 'open') next = `<a class="wy-btn sec" href="/sell/cart/">${t('closeInCart')}</a>`;
  if (v.status === 'closed' && !v.dues_at) next = `<a class="wy-btn" href="/sell/cart/">${t('computeShares')}</a>`;
  if (v.status === 'closed' && v.dues_at) {
    const canOrder = Date.now() >= payDeadline(v.dues_at).getTime() || !v.members.some(m => m.status === 'accepted');
    next = canOrder ? `<label class="wy-muted">${t('orderId')}<input type="text" data-oid></label><button class="wy-btn" type="button" data-ordered>${t('saveOrderId')}</button>`
      : `<span class="wy-muted">${t('orderAfter', when(payDeadline(v.dues_at)))}</span>`;
  }
  if (v.status === 'ordered') next = `<button class="wy-btn" type="button" data-arrived>${t('markArrived')}</button>`;
  if (v.status === 'arrived') next = `<a class="wy-btn" href="${WEB_URL}/o/${v.code}" target="_blank" rel="noopener">${t('handoverOnPhone')}</a>`;
  return `<div class="wy-list">${rows}</div>${next}`;
}

async function draw(code) {
  const root = frame().shadowRoot;
  frame().hidden = false;
  const v = await rpc('order_view', { p_code: code }).catch(() => null);
  root.innerHTML = `<link rel="stylesheet" href="${chrome.runtime.getURL('ui.css')}">
    <aside class="wy wy-panel"><div class="wy-h"><b>Wenyl</b><button class="wy-x" type="button" aria-label="${t('nearbyClose')}">×</button></div>
    ${v ? `<div class="wy-seller"><small>${t('groupOrderAt')}</small><b>${esc(v.seller)}</b></div>` : ''}
    <div class="wy-b">${!v ? `<p>${t('genericError')}</p>` : `${steps(v.status)}${place(v)}${v.is_organiser ? organiser(v) : member(v)}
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
