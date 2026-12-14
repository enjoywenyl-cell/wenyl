import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import { ART } from '../art.js';
import { linePills } from '../shared/lines.js';
import { closesLabel, payDeadline } from '../shared/deadline.js';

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
// QR de remise : ?h=<participation>.<code à 4 chiffres>, scanné par l'appareil photo de l'organisateur.
// Il ne contient que le code déjà affiché au participant ; seul l'organisateur de la commande peut le confirmer.
const hm = new URLSearchParams(location.search).get('h')?.match(/^([0-9a-f-]{36})\.(\d{4})$/);
let scanned = hm ? { pid: hm[1], code: hm[2] } : null;
const qr = async text => (await import('https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm')).toDataURL(text, { width: 440, margin: 1 });
const feedbackCard = () => `<div class="card"><b>${t('feedbackTitle')}</b><span class="muted">${t('feedbackHint')}</span>
  <textarea id="fb" rows="3" maxlength="2000"></textarea><button id="fbsend">${t('feedbackSend')}</button></div>`;
const app = document.getElementById('app');
const msg = document.getElementById('msg');
document.getElementById('foot').textContent = t('notAffiliated');
document.body.insertAdjacentHTML('afterbegin', `<header class="topbar"><a href="/" class="mark">WENYL</a><span class="cat">CAT. WNL-001</span></header>`);
document.documentElement.lang = lang;

let currency = 'EUR';
const money = c => c == null ? '—' : new Intl.NumberFormat(LANGS[lang], { style: 'currency', currency, maximumFractionDigits: c % 100 ? 2 : 0 }).format(c / 100);
const sumCents = recs => recs.reduce((s, r) => s + r.price_cents, 0);
const STEPS = ['open', 'closed', 'ordered', 'arrived', 'done'];
const STEP_KEYS = ['tabOpen', 'tabPay', 'tabOrdered', 'tabArrived', 'tabDone'];

const hasProfile = !!profile;
const ERRORS = { already_added: 'alreadyAdded', over_cap: 'overCap', account_too_new: 'accountTooNew', own_order: 'ownOrder', not_allowed: 'notAllowed',
  order_not_open: 'orderNotOpen', not_signed_in: 'installExtension', too_many: 'feedbackTooMany' };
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
    const { error } = await sb.auth.signInWithOtp({ email: $('email').value.trim(), options: { emailRedirectTo: location.origin + location.pathname + location.search, data: { lang } } });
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

// Limite de paiement : 6 h après les montants (dues_at).
const deadline = duesAt => payDeadline(duesAt).toLocaleString(LANGS[lang], { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const closesText = at => { if (!at) return ''; const l = closesLabel(at, { locale: LANGS[lang] }); return l.hours != null ? t('closesIn', { n: l.hours }) : t('closesOn', { date: l.date }); };

const mapsUrl = q => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
function placeCard(v) {
  if (!v.station) return v.handover_details ? `<div class="card">${esc(v.handover_details)}</div>` : '';
  return `<div class="card"><span class="muted">${t('handoverAt')}</span><b>Ⓜ ${esc(v.station)} ${linePills(v.lines)}</b>
    ${v.slots ? `<span>${esc(v.slots)}</span>` : ''}${v.status === 'open' && v.closes_at ? `<span class="good">${closesText(v.closes_at)}</span>` : ''}${v.handover_details ? `<span>${esc(v.handover_details)}</span>` : ''}
    <a href="${mapsUrl(v.station)}" target="_blank" rel="noopener">${t('directions')}</a></div>`;
}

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
  // Même lien que « Inviter un voisin » : avec l'extension, il ouvre directement Discogs pour rejoindre.
  const url = `${location.origin}${location.pathname}?join=${encodeURIComponent(v.seller)}`;
  return `<div class="card"><b>${t('shareTitle')}</b><span class="muted">${t('pitch')}</span><div class="row">
    <button data-copy="${esc(url)}">${t('copyLink')}</button></div></div>`;
}

// Choix des disques dans Discogs (bouton « ＋ Commande groupée » posé par l'extension). ?wenyl= : l'extension
// reconnaît la commande même hors du rayon de l'acheteur.
const discogs = (v, path) => `https://www.discogs.com/seller/${encodeURIComponent(v.seller)}${path}?wenyl=${encodeURIComponent(v.code)}`;
const pickCard = v => `<div class="card"><b>${t('pickTitle')}</b><span class="muted">${t('pickHint')}</span>
  <a class="btn" href="${discogs(v, '/mywants')}" target="_blank" rel="noopener">${t('pickWants')}</a>
  <a class="btn sec" href="${discogs(v, '')}" target="_blank" rel="noopener">${t('pickShop')}</a></div>`;
// Mes disques, ajouts en attente marqués ; retrait permis tant que la demande n'est pas acceptée, ou pour un ajout en attente.
const myRecords = me => `<div class="card"><b>${t('myRecords')}</b>${me.records.map(r => `<div class="kv"><span>${esc(r.title)}${r.pending ? ` <span class="chip">${t('waiting')}</span>` : ''}</span>
  <span>${r.price_cents ? money(r.price_cents) : ''}${me.status === 'requested' || r.pending ? ` <button class="sec" data-unrec="${esc(r.listing_id)}">${t('removeRecord')}</button>` : ''}</span></div>`).join('')}
  <span class="muted">${t('pricesFromCart')}</span><span class="muted">${t('splitAtClose')}</span></div>`;

function joinForm(v) {
  if (v.status !== 'open') return `<div class="card"><span>${t('orderNotOpen')}</span></div>`;
  // L'adhésion passe par l'extension, qui lit l'ancienneté du compte Discogs et crée le profil.
  if (!hasProfile) return `<div class="card"><span>${t('installExtension')}</span></div>`;
  return `${pickCard(v)}<details class="card"><summary class="muted">${t('addByLink')}</summary>
      <label class="muted" for="links">${t('pasteListing')}</label>
      <textarea id="links" rows="3" placeholder="https://www.discogs.com/sell/item/…"></textarea>
      <button id="join">${t('join')}</button><span class="muted">${t('zeroNow')}</span></details>`;
}

function payCard(v) {
  const methods = v.organiser.payment_methods ?? [];
  const rows = methods.map(m => `<div class="kv"><span class="muted">${esc(m.type)}${m.preferred ? ' ★' : ''}</span>
    <span>${esc(m.handle)} <button class="sec" data-copy="${esc(m.handle)}">${t('copy')}</button></span></div>`).join('');
  const phone = v.organiser.phone ? `<div class="kv"><span class="muted">${t('phone')}</span>
    <span><a href="tel:${esc(v.organiser.phone)}">${esc(v.organiser.phone)}</a></span></div>` : '';
  return `<div class="card em"><span class="muted">${t('payBefore', { name: esc(v.organiser.username), time: deadline(v.dues_at) })}</span>
    <span class="big">${money(v.me.due_cents)}</span>
    <div class="row"><button class="sec" data-copy="${(v.me.due_cents / 100).toFixed(2)}">${t('copyAmount')}</button>
    <button class="sec" data-copy="WY-${esc(v.code)}">${t('reference', { ref: 'WY-' + esc(v.code) })}</button></div></div>
    <div class="card">${rows}${phone}</div>`;
}

// Fil de remise : un par participant, entre lui et l'organisateur, en temps réel (table messages, RLS).
const CHAT_OPEN = ['accepted', 'paid'];
const chatOpen = (v, status) => CHAT_OPEN.includes(status) && !['done', 'cancelled'].includes(v.status);
const seenKey = id => 'wy-seen-' + id;
let myId = null, openThread = null, lastIds = {};
const chatCard = (pid, who) => `<div class="card chat" data-thread="${pid}"><b>${t('chatTitle')}${who ? ' · ' + esc(who) : ''}</b>
  <div class="log" aria-live="polite"><span class="muted">${t('chatEmpty')}</span></div>
  <div class="row quick"><button class="sec" data-quick="chatQuick1">${t('chatQuick1')}</button>
    <button class="sec" data-quick="chatQuick2">${t('chatQuick2')}</button><button class="sec" data-quick="chatQuick3">${t('chatQuick3')}</button></div>
  <form class="row say"><input maxlength="500" placeholder="${t('chatPlaceholder')}" aria-label="${t('chatPlaceholder')}"><button>${t('send')}</button></form></div>`;
function bubble(m) {
  const time = new Date(m.created_at).toLocaleTimeString(LANGS[lang], { hour: '2-digit', minute: '2-digit' });
  return `<p class="${m.author === myId ? 'me' : ''}">${esc(m.body)}<small>${time}</small></p>`;
}
async function mountChat(box) {
  const pid = box.dataset.thread, log = box.querySelector('.log'), input = box.querySelector('input');
  openThread = pid;
  const { data } = await sb.from('messages').select('*').eq('participation_id', pid).order('id');
  if (data?.length) { log.innerHTML = data.map(bubble).join(''); seen(pid, data.at(-1).id); }
  log.scrollTop = log.scrollHeight;
  const post = async body => {
    if (!body.trim()) return;
    const { error } = await sb.from('messages').insert({ participation_id: pid, body: body.trim() });
    if (error) return say('genericError');
    input.value = '';
  };
  box.querySelector('form').onsubmit = e => { e.preventDefault(); post(input.value); };
  // « Je suis là » se complète (sortie, quai) ; les deux autres partent tout de suite.
  box.querySelectorAll('[data-quick]').forEach(b => {
    b.onclick = () => b.dataset.quick === 'chatQuick2' ? (input.value = t('chatQuick2') + ' — ', input.focus()) : post(t(b.dataset.quick));
  });
}
function seen(pid, id) { localStorage.setItem(seenKey(pid), id); document.querySelector(`[data-chat="${pid}"]`)?.classList.remove('new'); }
const unread = pid => (lastIds[pid] ?? 0) > +(localStorage.getItem(seenKey(pid)) ?? 0);
function onMessage(m) {
  lastIds[m.participation_id] = m.id;
  const box = document.querySelector(`.chat[data-thread="${m.participation_id}"]`);
  if (!box) return document.querySelector(`[data-chat="${m.participation_id}"]`)?.classList.add('new');
  const log = box.querySelector('.log');
  if (!log.querySelector('p')) log.innerHTML = '';
  log.insertAdjacentHTML('beforeend', bubble(m));
  log.scrollTop = log.scrollHeight;
  seen(m.participation_id, m.id);
}
let channel = null;
async function listen(v) {
  myId ??= (await sb.auth.getUser()).data.user?.id;
  if (v.is_organiser) {
    const ids = v.members.filter(m => chatOpen(v, m.status)).map(m => m.id);
    if (ids.length) {
      const { data } = await sb.from('messages').select('participation_id, id').in('participation_id', ids).order('id');
      (data ?? []).forEach(m => { lastIds[m.participation_id] = m.id; });
      ids.forEach(id => document.querySelector(`[data-chat="${id}"]`)?.classList.toggle('new', unread(id)));
    }
  }
  // La RLS de Realtime ne transmet que les fils dont on est partie.
  channel ??= sb.channel('chat').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, p => onMessage(p.new)).subscribe();
}

// Port seul (estimé à la clôture) contre ma part : l'économie réelle, dans la devise de la commande.
const savedLine = me => me.solo_ship_cents == null || me.solo_ship_cents <= (me.ship_cents ?? 0) ? '' :
  `<div class="kv"><span class="muted">${t('soloShip')}</span><span class="muted"><s>${money(me.solo_ship_cents)}</s></span></div>
  <span class="good">${t('saved', { amount: money(me.solo_ship_cents - me.ship_cents) })}</span>`;

function memberView(v) {
  const me = v.me;
  let body = '';
  if (!me) {
    body = joinForm(v);
  } else if (v.status === 'open' && ['withdrawn', 'removed'].includes(me.status)) {
    body = `<div class="card"><span>${t(me.status)}</span></div>${joinForm(v)}`;
  } else if (v.status === 'open') {
    body = `${myRecords(me)}${pickCard(v)}<div class="card"><span>${t(me.status)}</span>
      <button class="sec" id="withdraw">${t('withdraw')}</button></div>`;
  } else if (v.status === 'closed' && me.status === 'accepted' && !v.dues_at) {
    body = `<div class="card"><span>${t('duesPending')}</span></div>`;
  } else if (v.status === 'closed' && me.status === 'accepted') {
    body = `<div class="card"><div class="kv"><span>${t('records')}</span><span>${money(sumCents(me.records))}</span></div>
      <div class="kv"><span>${t('shipping')}</span><span>${money(me.ship_cents)}</span></div>
      ${me.tax_cents ? `<div class="kv"><span>${t('tax')}</span><span>${money(me.tax_cents)}</span></div>` : ''}${savedLine(me)}</div>${payCard(v)}`;
  } else if (['arrived'].includes(v.status) && me.status === 'paid') {
    body = `<div class="card em"><span class="muted">${t('showQr')}</span><img id="hqr" alt="" width="220" height="220" style="align-self:center">
      <span class="muted">${t('yourCode')}</span><span class="code">${esc(me.code)}</span>
      ${me.code_locked ? `<span class="muted">${t('codeLocked')}</span><button class="sec" id="newcode">${t('newCode')}</button>` : ''}</div>`;
  } else {
    body = `<div class="card"><span>${t(me.status === 'handed' ? 'handedOver' : me.status === 'paid' ? 'paid' : me.status)}</span>
      ${v.discogs_order_id ? `<span class="muted">${t('orderNumber', { id: esc(v.discogs_order_id) })}</span>` : ''}${savedLine(me)}</div>`;
  }
  if (me && chatOpen(v, me.status)) body += chatCard(me.id, v.organiser.username);
  if (me?.status === 'handed' || v.status === 'done') body += feedbackCard();
  return body;
}

function organiserView(v) {
  const list = v.members.filter(m => !m.is_organiser).map(m => {
    let act = '';
    if (v.status === 'open' && m.status === 'requested') act = `<button data-accept="${m.id}">${t('accept')}</button><button class="sec" data-remove="${m.id}">${t('decline')}</button>`;
    if (v.status === 'open' && m.status === 'accepted') act = `<button class="sec" data-remove="${m.id}">${t('remove')}</button>`;
    const waiting = v.status === 'open' && m.status === 'accepted' ? m.records.filter(r => r.pending) : [];
    const adds = waiting.map(r => `<div class="kv"><span>${t('wantsToAdd')} <b>${esc(r.title)}</b>${r.price_cents ? ' · ' + money(r.price_cents) : ''}</span>
      <span><button data-okrec="${m.id}|${esc(r.listing_id)}">${t('accept')}</button><button class="sec" data-norec="${m.id}|${esc(r.listing_id)}">${t('decline')}</button></span></div>`).join('');
    if (v.status === 'closed' && v.dues_at && m.status === 'accepted') act = `<button data-paid="${m.id}">${t('markPaid')}</button>`;
    if (v.status === 'arrived' && m.status === 'paid') act = `<input data-code-for="${m.id}" inputmode="numeric" maxlength="4" placeholder="${t('enterCode')}" style="width:90px"><button data-handover="${m.id}">${t('confirmHandover')}</button>`;
    if (chatOpen(v, m.status)) act += `<button class="sec dot" data-chat="${m.id}">${t('chatTitle')}</button>`;
    const n = m.records.filter(r => !r.pending).length;
    return `<div class="card"><div class="kv"><b>${esc(m.username)}</b><span>${t(n === 1 ? 'recordsOne' : 'recordsCount', { n })}${m.due_cents != null ? ' · ' + money(m.due_cents) : ''}</span></div>
      <span class="muted">${t(m.status === 'handed' ? 'handedOver' : m.status)}</span>${adds}<div class="row">${act}</div></div>
      ${openThread === m.id ? chatCard(m.id, m.username) : ''}`;
  }).join('');
  let step = '';
  // « Commandé » seulement quand le serveur l'accepte : 6 h après la clôture, ou plus personne à attendre.
  const canOrder = !!v.dues_at && (Date.now() >= payDeadline(v.dues_at).getTime() || !v.members.some(m => m.status === 'accepted'));
  if (v.status === 'closed') step = !v.dues_at
    ? `<div class="card"><span>${t('computeSharesInCart')}</span><a class="btn" href="https://www.discogs.com/sell/cart/#wenyl=${esc(v.code)}" target="_blank" rel="noopener">Discogs</a></div>`
    : canOrder
      ? `<div class="card"><label class="muted" for="oid">${t('orderId')}</label><input id="oid"><button id="ordered">${t('saveOrderId')}</button></div>`
      : `<div class="card"><span class="muted">${t('orderAfter', { time: deadline(v.dues_at) })}</span></div>`;
  if (v.status === 'ordered') step = `<button id="arrived">${t('markArrived')}</button>`;
  if (v.status === 'arrived') step = `<div class="card"><span class="muted">${t('scanQrHint')}</span></div>`;
  if (v.status === 'done') step = feedbackCard();
  const sh = v.status === 'open' ? share(v) : '';
  const who = scanned && v.status === 'arrived' && v.members.find(m => m.id === scanned.pid && m.status === 'paid');
  if (who) step = `<div class="card em"><b>${t('confirmHandoverTo', { name: esc(who.username) })}</b>
    <button data-scan="${who.id}">${t('confirmHandover')}</button></div>`;
  const empty = v.status === 'open' && !list ? `<div class="card"><span class="muted">${t('noMembersYet')}</span></div>` : '';
  return (who ? step : '') + sh + empty + list + (who ? '' : step);
}

function bind(v) {
  // Une erreur est déjà affichée par call() ; on rafraîchit quand même pour montrer l'état réel.
  const on = (sel, fn) => app.querySelectorAll(sel).forEach(b => { b.onclick = () => { say(); fn(b).then(() => { ping(); render(); }, render); }; });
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
  on('[data-unrec]', b => call('remove_record', { p_code: code, p_listing_id: b.dataset.unrec }));
  const decide = ok => b => { const [p, l] = (ok ? b.dataset.okrec : b.dataset.norec).split('|'); return call('decide_record', { p_participation: p, p_listing_id: l, p_accept: ok }); };
  on('[data-okrec]', decide(true));
  on('[data-norec]', decide(false));
  on('[data-accept]', b => call('set_participation_status', { p_id: b.dataset.accept, p_status: 'accepted' }));
  on('[data-remove]', b => call('set_participation_status', { p_id: b.dataset.remove, p_status: 'removed' }));
  on('[data-paid]', b => call('set_participation_status', { p_id: b.dataset.paid, p_status: 'paid' }));
  on('#ordered', () => call('set_order_status', { p_order: v.id, p_status: 'ordered', p_discogs_order_id: document.getElementById('oid').value.trim() }));
  on('#arrived', () => call('set_order_status', { p_order: v.id, p_status: 'arrived' }));
  on('#cancel', async () => { if (confirm(t('cancelOrder') + ' ?')) await call('set_order_status', { p_order: v.id, p_status: 'cancelled' }); });
  const ph = document.getElementById('phone');
  if (ph) ph.onclick = async () => {
    // QR = adresse de cette commande ; sur le téléphone, connexion par lien magique (pas de jeton dans le QR).
    const box = document.getElementById('qr');
    box.innerHTML = `<img alt="" width="200" height="200" style="align-self:center" src="${await qr(location.href)}"><span class="muted">${t('scanHint')}</span>`;
    box.hidden = false;
  };
  app.querySelectorAll('[data-chat]').forEach(b => { b.onclick = () => { openThread = openThread === b.dataset.chat ? null : b.dataset.chat; render(); }; });
  app.querySelectorAll('.chat[data-thread]').forEach(mountChat);
  listen(v);
  on('#newcode', () => call('regenerate_handover_code', { p_participation: v.me.id }));
  const hqr = document.getElementById('hqr');
  if (hqr) qr(`${location.origin}${location.pathname}?h=${v.me.id}.${v.me.code}`).then(src => { hqr.src = src; });
  on('[data-scan]', async b => {
    const ok = await call('confirm_handover', { p_participation: b.dataset.scan, p_code: scanned.code });
    scanned = null;
    history.replaceState(null, '', location.pathname);
    say(ok ? 'handoverConfirmed' : 'wrongCode');
  });
  on('#fbsend', async () => {
    const body = document.getElementById('fb').value.trim();
    if (!body) return;
    await call('send_feedback', { p_body: body, p_context: { where: 'order', code, role: v.is_organiser ? 'organiser' : 'member' } });
    say('feedbackThanks');
  });
  on('[data-handover]', async b => {
    const ok = await call('confirm_handover', { p_participation: b.dataset.handover, p_code: app.querySelector(`[data-code-for="${b.dataset.handover}"]`).value.trim() });
    if (!ok) say('wrongCode');
  });
}

// Temps réel : chaque action envoie « changed » sur order:<code> ; l'extension (panier de l'organisateur, marqueurs)
// et les autres pages ouvertes relisent aussitôt. Pas de redessin pendant une saisie : il attend qu'on quitte le champ.
const live = sb.channel(`order:${code}`);
const ping = () => live.send({ type: 'broadcast', event: 'changed', payload: {} }).catch(() => {});
const typing = () => app.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName);
live.on('broadcast', { event: 'changed' }, () => typing()
  ? document.activeElement.addEventListener('blur', () => render(), { once: true }) : render()).subscribe();

async function render() {
  const { data: { session } } = await sb.auth.getSession();
  // order_view est publique : on présente la commande avant même la connexion.
  const v = await call('order_view', { p_code: code });
  if (!v) { app.innerHTML = `<p class="muted">${t('notFound')}</p>`; return; }
  currency = v.currency;
  const n = v.counts.members;
  const head = `<header class="hero"><span class="kicker">${t('groupOrder')}</span><h1>${esc(v.seller)}</h1>
    <span class="muted">${n === 1 ? t('membersOne') : t('membersCount', { n })} · ${t(v.counts.records === 1 ? 'recordsOne' : 'recordsCount', { n: v.counts.records })}</span></header>`;
  if (v.status === 'cancelled') { app.innerHTML = `${head}<div class="card"><span>${t('cancelled')}</span></div>`; return; }
  const inside = v.is_organiser || ['requested', 'accepted', 'paid', 'handed', 'not_collected'].includes(v.me?.status);
  const pitch = v.status === 'open' && !inside ? `<p class="pitch">${t('pitch')}</p>` : '';
  const intro = v.status === 'open' && !inside ? how() : '';
  if (!session) {
    app.innerHTML = `${head}<div class="cols"><div class="col">${pitch}${placeCard(v)}${trust(v)}</div><div class="col">${intro}${signInCard()}</div></div>`;
    return bindSignIn();
  }
  const cancel = v.is_organiser && ['open', 'closed'].includes(v.status) ? `<button class="link" id="cancel">${t('cancelOrder')}</button>` : '';
  app.innerHTML = `${head}${inside ? tabs(v.status) : ''}<div class="cols">
    <div class="col">${pitch}${placeCard(v)}${v.is_organiser ? '' : trust(v)}${v.status === 'open' ? gauge(v) : ''}
      ${matchMedia('(pointer: fine)').matches ? `<button class="sec" id="phone">${t('continueOnPhone')}</button><div id="qr" class="card" hidden></div>` : ''}</div>
    <div class="col">${intro}${v.is_organiser ? organiserView(v) : memberView(v)}${cancel}</div></div>`;
  bind(v);
}

render();
