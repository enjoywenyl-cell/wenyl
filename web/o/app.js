import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const LANGS = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' };
// Langue du profil si connecté avec un profil, sinon celle du navigateur.
const { data: { session: firstSession } } = await sb.auth.getSession();
const profile = firstSession ? (await sb.from('profiles').select('lang').maybeSingle()).data : null;
const navLang = navigator.language.slice(0, 2);
const lang = LANGS[profile?.lang] ? profile.lang : LANGS[navLang] ? navLang : 'en';
const dict = await (await fetch(`/i18n/${lang}.json`)).json();
const t = (k, vars = {}) => (dict[k] ?? k).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? '');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const code = location.pathname.split('/').pop();
const app = document.getElementById('app');
const msg = document.getElementById('msg');
document.getElementById('foot').textContent = t('notAffiliated');
document.documentElement.lang = lang;

let currency = 'EUR';
const money = c => c == null ? '—' : new Intl.NumberFormat(LANGS[lang], { style: 'currency', currency, maximumFractionDigits: c % 100 ? 2 : 0 }).format(c / 100);
const sumCents = recs => recs.reduce((s, r) => s + r.price_cents, 0);
const STEPS = ['open', 'closed', 'ordered', 'arrived', 'done'];
const STEP_KEYS = ['tabOpen', 'tabPay', 'tabOrdered', 'tabArrived', 'tabDone'];

const hasProfile = !!profile;
const ERRORS = { over_cap: 'overCap', account_too_new: 'accountTooNew', own_order: 'ownOrder', not_allowed: 'notAllowed',
  order_not_open: 'orderNotOpen', not_signed_in: 'installExtension' };
const errKey = m => (!hasProfile && ['not_signed_in', 'account_too_new'].includes(m)) ? 'installExtension' : ERRORS[m] ?? 'genericError';
// Messages hors de #app : un nouveau rendu ne les efface pas.
const say = key => { msg.textContent = key ? t(key) : ''; };

async function call(name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) { say(errKey(error.message)); throw error; }
  return data;
}

const signInCard = () => `<div class="card em"><b>${t('signInToJoin')}</b>
    <input id="email" type="email" placeholder="${t('email')}" autocomplete="email">
    <button id="send">${t('sendCode')}</button>
    <input id="otp" inputmode="numeric" autocomplete="one-time-code" placeholder="${t('code')}" hidden>
    <button id="verify" hidden>${t('verify')}</button></div>`;
function bindSignIn() {
  const $ = id => document.getElementById(id);
  $('send').onclick = async () => {
    // Lien magique : l'email ramène directement sur cette commande, déjà connecté. Le code reste en secours (autre appareil).
    const { error } = await sb.auth.signInWithOtp({ email: $('email').value.trim(), options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) return say('genericError');
    $('otp').hidden = $('verify').hidden = false;
    say('checkEmail');
  };
  $('verify').onclick = async () => {
    const { error } = await sb.auth.verifyOtp({ email: $('email').value.trim(), token: $('otp').value.trim(), type: 'email' });
    if (error) return say('genericError');
    location.reload(); // relit la langue et le profil
  };
}

function tabs(status) {
  const i = Math.max(0, STEPS.indexOf(status));
  return `<div class="tabs">${STEP_KEYS.map((k, j) => `<span class="${j === i ? 'on' : j < i ? 'done' : ''}">${t(k)}</span>`).join('')}</div>`;
}

function gauge(v) {
  if (v.free_shipping_threshold_cents == null) return '';
  const left = Math.max(0, v.free_shipping_threshold_cents - v.counts.goods_cents);
  const pct = Math.min(100, (v.counts.goods_cents / v.free_shipping_threshold_cents) * 100);
  return `<div class="card"><div class="kv"><span>${money(v.counts.goods_cents)} / ${money(v.free_shipping_threshold_cents)}</span></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <span class="good">${left > 0 ? t('freeShippingLeft', { amount: money(left) }) : t('freeShippingReached')}</span></div>`;
}

const deadline = closedAt => new Date(new Date(closedAt).getTime() + 6 * 3600e3)
  .toLocaleString(LANGS[lang], { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const groupLink = v => v.group_link?.startsWith('https://')
  ? `<a href="${esc(v.group_link)}" target="_blank" rel="noopener">${t('groupChat')}</a>` : '';

const mapsUrl = q => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
function placeCard(v) {
  if (!v.station) return v.handover_details ? `<div class="card">${esc(v.handover_details)}</div>` : '';
  return `<div class="card"><span class="muted">${t('handoverAt')}</span><b>Ⓜ ${esc(v.station)}</b>
    ${v.slots ? `<span>${esc(v.slots)}</span>` : ''}${v.handover_details ? `<span>${esc(v.handover_details)}</span>` : ''}
    <a href="${mapsUrl(v.station)}" target="_blank" rel="noopener">${t('directions')}</a></div>`;
}

// Illustrations inline (SVG) : pas d'assets à charger, suivent le thème clair/sombre.
const C = ['var(--accent)', 'var(--good)', '#E8913A', '#D9578B'];
const rec = (x, y, r, c) => `<g><circle cx="${x}" cy="${y}" r="${r}" fill="#23272E" stroke="var(--line)"/>
  <circle cx="${x}" cy="${y}" r="${r * .72}" fill="none" stroke="#3A404A"/><circle cx="${x}" cy="${y}" r="${r * .52}" fill="none" stroke="#3A404A"/>
  <circle cx="${x}" cy="${y}" r="${r * .3}" fill="${c}"/><circle cx="${x}" cy="${y}" r="${r * .07}" fill="#fff"/></g>`;
const who = (x, y, c) => `<g fill="${c}"><circle cx="${x}" cy="${y - 13}" r="9"/><path d="M${x - 15} ${y + 13}a15 15 0 0 1 30 0z"/></g>`;
const box = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#C99A62"/>
  <rect x="${x + w / 2 - 6}" y="${y}" width="12" height="${h}" fill="#E5C597"/>`;
const ART = {
  hero: `<svg class="hero-art" viewBox="0 0 320 130" role="img" aria-label="">
    ${[[42, 38], [42, 98], [278, 38], [278, 98]].map(([x, y], i) => `<path d="M${x + (x < 160 ? 20 : -20)} ${y}Q160 ${y < 60 ? 20 : 120} ${x < 160 ? 118 : 202} 82" fill="none" stroke="${C[i]}" stroke-width="2" stroke-dasharray="4 5"/>`).join('')}
    ${rec(140, 58, 26, C[0])}${rec(180, 58, 26, C[2])}${rec(160, 50, 26, C[1])}${box(118, 66, 84, 56)}
    ${[[42, 38], [42, 98], [278, 38], [278, 98]].map(([x, y], i) => who(x, y, C[i])).join('')}</svg>`,
  s1: `<svg viewBox="0 0 96 64" aria-hidden="true">${rec(40, 32, 26, C[0])}
    <rect x="58" y="6" width="34" height="20" rx="10" fill="var(--good)"/><text x="75" y="20.5" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">0 €</text></svg>`,
  s2: `<svg viewBox="0 0 96 64" aria-hidden="true">
    <path d="M48 32L48 8A24 24 0 0 1 68.8 44Z" fill="${C[0]}"/><path d="M48 32L68.8 44A24 24 0 0 1 27.2 44Z" fill="${C[1]}"/><path d="M48 32L27.2 44A24 24 0 0 1 48 8Z" fill="${C[2]}"/>
    <circle cx="48" cy="32" r="10" fill="var(--surface)"/><text x="48" y="36" text-anchor="middle" font-size="11" font-weight="700" fill="var(--fg)">€</text></svg>`,
  s3: `<svg viewBox="0 0 96 64" aria-hidden="true"><circle cx="28" cy="32" r="20" fill="var(--accent)"/>
    <text x="28" y="39.5" text-anchor="middle" font-size="22" font-weight="800" fill="#fff">M</text>${rec(70, 32, 20, C[1])}</svg>`,
};

// Ce qui donne envie et rassure : qui organise, comment ça marche, ce qu'on risque (rien).
function trust(v) {
  const o = v.organiser, bits = [];
  if (o.since) bits.push(t('trustSince', { year: new Date(o.since).getFullYear() }));
  if (o.rating != null) bits.push(t('trustRating', { pct: o.rating, n: o.rating_count ?? 0 }));
  if (o.handovers) bits.push(t(o.handovers === 1 ? 'trustHandoversOne' : 'trustHandovers', { n: o.handovers }));
  if (!bits.length) return '';
  return `<div class="card"><span class="muted">${t('organiser')}${o.username ? ' · <b>' + esc(o.username) + '</b>' : ''}</span>
    <div class="chips">${bits.map(b => `<span class="chip">${b}</span>`).join('')}</div></div>`;
}
const how = () => `<div class="card"><b>${t('howTitle')}</b><div class="steps">${[1, 2, 3].map(i => `<div class="step">${ART['s' + i]}<span><b>${i}.</b> ${t('how' + i)}</span></div>`).join('')}</div>
  <ul class="safe">${[1, 2, 3].map(i => `<li>${t('safe' + i)}</li>`).join('')}</ul></div>`;
function share(v) {
  const url = location.origin + location.pathname;
  const text = t('shareText', { seller: v.seller }) + ' ' + url;
  return `<div class="card"><b>${t('shareTitle')}</b><span class="muted">${t('pitch')}</span><div class="row">
    <button data-copy="${esc(url)}">${t('copyLink')}</button>
    <a class="btn sec" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">${t('whatsapp')}</a></div></div>`;
}

function joinForm(v) {
  if (v.status !== 'open') return `<div class="card"><span>${t('orderNotOpen')}</span></div>`;
  // L'adhésion passe par l'extension, qui lit l'ancienneté du compte Discogs et crée le profil.
  if (!hasProfile) return `<div class="card"><span>${t('installExtension')}</span></div>`;
  return `<div class="card"><label class="muted" for="links">${t('pasteListing')}</label>
      <textarea id="links" rows="3" placeholder="https://www.discogs.com/sell/item/…"></textarea>
      <button id="join">${t('join')}</button><span class="muted">${t('zeroNow')}</span>
      <span class="muted">${t('pricesFromCart')}</span></div>`;
}

function payCard(v) {
  const methods = v.organiser.payment_methods ?? [];
  const rows = methods.map(m => `<div class="kv"><span class="muted">${esc(m.type)}${m.preferred ? ' ★' : ''}</span>
    <span>${esc(m.handle)} <button class="sec" data-copy="${esc(m.handle)}">${t('copy')}</button></span></div>`).join('');
  const phone = v.organiser.phone ? `<div class="kv"><span class="muted">${t('phone')}</span>
    <span><a href="tel:${esc(v.organiser.phone)}">${esc(v.organiser.phone)}</a></span></div>` : '';
  return `<div class="card em"><span class="muted">${t('payBefore', { name: esc(v.organiser.username), time: deadline(v.closed_at) })}</span>
    <span class="big">${money(v.me.due_cents)}</span>
    <div class="row"><button class="sec" data-copy="${(v.me.due_cents / 100).toFixed(2)}">${t('copyAmount')}</button>
    <button class="sec" data-copy="WY-${esc(v.code)}">${t('reference', { ref: 'WY-' + esc(v.code) })}</button></div></div>
    <div class="card">${rows}${phone}</div>`;
}

function memberView(v) {
  const me = v.me;
  let body = '';
  if (!me) {
    body = joinForm(v);
  } else if (v.status === 'open' && ['withdrawn', 'removed'].includes(me.status)) {
    body = `<div class="card"><span>${t(me.status)}</span></div>${joinForm(v)}`;
  } else if (v.status === 'open') {
    const goods = sumCents(me.records);
    body = `<div class="card"><div class="kv"><span>${t('records')}</span><span>${me.records.length}${goods ? ' · ' + money(goods) : ''}</span></div>
      <span class="muted">${t('pricesFromCart')}</span><span class="muted">${t('splitAtClose')}</span></div>
      <div class="card"><span>${t(me.status)}</span>${groupLink(v)}
      <button class="sec" id="withdraw">${t('withdraw')}</button></div>`;
  } else if (v.status === 'closed' && me.status === 'accepted') {
    body = `<div class="card"><div class="kv"><span>${t('records')}</span><span>${money(sumCents(me.records))}</span></div>
      <div class="kv"><span>${t('shipping')}</span><span>${money(me.ship_cents)}</span></div>
      ${me.tax_cents ? `<div class="kv"><span>${t('tax')}</span><span>${money(me.tax_cents)}</span></div>` : ''}</div>${payCard(v)}`;
  } else if (['arrived'].includes(v.status) && me.status === 'paid') {
    body = `<div class="card em"><span class="muted">${t('yourCode')}</span><span class="code">${esc(me.code)}</span>
      ${me.code_locked ? `<span class="muted">${t('codeLocked')}</span><button class="sec" id="newcode">${t('newCode')}</button>` : ''}</div>`;
  } else {
    body = `<div class="card"><span>${t(me.status === 'handed' ? 'handedOver' : me.status === 'paid' ? 'paid' : me.status)}</span>
      ${v.discogs_order_id ? `<span class="muted">${t('orderNumber', { id: esc(v.discogs_order_id) })}</span>` : ''}</div>`;
  }
  return body;
}

function organiserView(v) {
  const list = v.members.filter(m => !m.is_organiser).map(m => {
    let act = '';
    if (v.status === 'open' && m.status === 'requested') act = `<button data-accept="${m.id}">${t('accept')}</button><button class="sec" data-remove="${m.id}">${t('decline')}</button>`;
    if (v.status === 'open' && m.status === 'accepted') act = `<button class="sec" data-remove="${m.id}">${t('remove')}</button>`;
    if (v.status === 'closed' && m.status === 'accepted') act = `<button data-paid="${m.id}">${t('markPaid')}</button>`;
    if (v.status === 'arrived' && m.status === 'paid') act = `<input data-code-for="${m.id}" inputmode="numeric" maxlength="4" placeholder="${t('enterCode')}" style="width:90px"><button data-handover="${m.id}">${t('confirmHandover')}</button>`;
    return `<div class="card"><div class="kv"><b>${esc(m.username)}</b><span>${m.records.length} · ${money(m.due_cents)}</span></div>
      <span class="muted">${t(m.status === 'handed' ? 'handedOver' : m.status)}</span><div class="row">${act}</div></div>`;
  }).join('');
  let step = '';
  // « Commandé » seulement quand le serveur l'accepte : 6 h après la clôture, ou plus personne à attendre.
  const canOrder = Date.now() >= new Date(v.closed_at).getTime() + 6 * 3600e3 || !v.members.some(m => m.status === 'accepted');
  if (v.status === 'closed') step = canOrder
    ? `<div class="card"><label class="muted" for="oid">${t('orderId')}</label><input id="oid"><button id="ordered">${t('saveOrderId')}</button></div>`
    : `<div class="card"><span class="muted">${t('orderAfter', { time: deadline(v.closed_at) })}</span></div>`;
  if (v.status === 'ordered') step = `<button id="arrived">${t('markArrived')}</button>`;
  const sh = v.status === 'open' ? share(v) : '';
  const empty = v.status === 'open' && !list ? `<div class="card"><span class="muted">${t('noMembersYet')}</span></div>` : '';
  return sh + empty + list + step;
}

function bind(v) {
  // Une erreur est déjà affichée par call() ; on rafraîchit quand même pour montrer l'état réel.
  const on = (sel, fn) => app.querySelectorAll(sel).forEach(b => { b.onclick = () => { say(); fn(b).then(render, render); }; });
  app.querySelectorAll('[data-copy]').forEach(b => {
    b.onclick = async () => { await navigator.clipboard.writeText(b.dataset.copy).catch(() => {}); b.textContent = t('copied'); };
  });
  on('#join', async () => {
    const ids = [...new Set([...document.getElementById('links').value.matchAll(/sell\/item\/(\d+)/g)].map(m => m[1]))];
    if (!ids.length) return say('noLinks');
    // Prix à 0 ici : seuls comptent ceux du panier de l'organisateur, enregistrés par son extension (mark_cart_added).
    await call('request_join', { p_code: code, p_records: ids.map(id => ({ listing_id: id, title: id, price_cents: 0 })) });
  });
  on('#withdraw', () => call('set_participation_status', { p_id: v.me.id, p_status: 'withdrawn' }));
  on('[data-accept]', b => call('set_participation_status', { p_id: b.dataset.accept, p_status: 'accepted' }));
  on('[data-remove]', b => call('set_participation_status', { p_id: b.dataset.remove, p_status: 'removed' }));
  on('[data-paid]', b => call('set_participation_status', { p_id: b.dataset.paid, p_status: 'paid' }));
  on('#ordered', () => call('set_order_status', { p_order: v.id, p_status: 'ordered', p_discogs_order_id: document.getElementById('oid').value.trim() }));
  on('#arrived', () => call('set_order_status', { p_order: v.id, p_status: 'arrived' }));
  on('#cancel', async () => { if (confirm(t('cancelOrder') + ' ?')) await call('set_order_status', { p_order: v.id, p_status: 'cancelled' }); });
  const ph = document.getElementById('phone');
  if (ph) ph.onclick = async () => {
    // QR = adresse de cette commande ; sur le téléphone, connexion par lien magique (pas de jeton dans le QR).
    const { toDataURL } = await import('https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm');
    const box = document.getElementById('qr');
    box.innerHTML = `<img alt="" width="200" height="200" style="align-self:center" src="${await toDataURL(location.href, { width: 400, margin: 1 })}"><span class="muted">${t('scanHint')}</span>`;
    box.hidden = false;
  };
  on('#newcode', () => call('regenerate_handover_code', { p_participation: v.me.id }));
  on('[data-handover]', async b => {
    const ok = await call('confirm_handover', { p_participation: b.dataset.handover, p_code: app.querySelector(`[data-code-for="${b.dataset.handover}"]`).value.trim() });
    if (!ok) say('wrongCode');
  });
}

async function render() {
  const { data: { session } } = await sb.auth.getSession();
  // order_view est publique : on présente la commande avant même la connexion.
  const v = await call('order_view', { p_code: code });
  if (!v) { app.innerHTML = `<p class="muted">${t('notFound')}</p>`; return; }
  currency = v.currency;
  const n = v.counts.members;
  const head = `<header class="hero"><span class="brand"><img src="/store/icon.png" alt="">Wenyl</span>
    ${v.status === 'open' ? ART.hero : ''}<span class="kicker">${t('groupOrder')}</span><h1>${esc(v.seller)}</h1>
    <span class="muted">${n === 1 ? t('membersOne') : t('membersCount', { n })} · ${t(v.counts.records === 1 ? 'recordsOne' : 'recordsCount', { n: v.counts.records })}</span></header>`;
  if (v.status === 'cancelled') { app.innerHTML = `${head}<div class="card"><span>${t('cancelled')}</span></div>`; return; }
  const inside = v.is_organiser || ['requested', 'accepted', 'paid', 'handed', 'not_collected'].includes(v.me?.status);
  const pitch = v.status === 'open' && !inside ? `<p class="pitch">${t('pitch')}</p>` : '';
  const intro = v.status === 'open' && !inside ? how() : '';
  if (!session) {
    app.innerHTML = `${head}${pitch}${placeCard(v)}${trust(v)}${intro}${signInCard()}`;
    return bindSignIn();
  }
  const cancel = v.is_organiser && ['open', 'closed'].includes(v.status) ? `<button class="link" id="cancel">${t('cancelOrder')}</button>` : '';
  app.innerHTML = `${head}${pitch}${inside ? tabs(v.status) : ''}${placeCard(v)}${v.is_organiser ? '' : trust(v)}
    ${v.status === 'open' ? gauge(v) : ''}${intro}${v.is_organiser ? organiserView(v) : memberView(v)}
    ${matchMedia('(pointer: fine)').matches ? `<button class="sec" id="phone">${t('continueOnPhone')}</button><div id="qr" class="card" hidden></div>` : ''}${cancel}`;
  bind(v);
}

render();
