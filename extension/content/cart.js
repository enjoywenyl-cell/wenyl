import { readCart, readSellerStats } from '../lib/discogs-dom.js';
import { rpc, getProfile, api, onOrder, ping } from '../lib/api.js';
import { money, t, uiLang, closesText } from '../lib/format.js';
import { shares, freeShippingLeft, closeMembers, missingMembers, soloShip, confirmed } from '../shared/split.js';
import { groupPotential } from '../shared/score.js';
import { WEB_URL } from '../lib/config.js';
import { dateBounds } from '../shared/deadline.js';
import { linePills } from '../shared/lines.js';
import { fetchLines } from '../lib/overpass.js';
import { hint } from '../lib/hint.js';
import { crew } from '../lib/crew.js';

const el = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const goods = recs => recs.reduce((s, r) => s + r.priceCents, 0);
// Date (AAAA-MM-JJ) n jours après l'échéance, dans le fuseau de la commande : bornes du report.
const dayAfter = (closesAt, n, tz) => new Date(new Date(closesAt).getTime() + n * 864e5).toLocaleDateString('sv-SE', { timeZone: tz });
const toRecord = r => ({ listing_id: r.listingId, title: r.title, price_cents: r.priceCents });
const ERRORS = { over_cap: 'overCap', not_allowed: 'notAllowed', not_eligible_organiser: 'notEligibleOrganiser',
  account_too_new: 'accountTooNewShort', order_not_open: 'orderNotOpenShort',
  location_missing: 'setPostcodeFirst', closes_at_out_of_range: 'closeDateHint', bad_tz: 'genericError' };
const errText = err => t(ERRORS[err?.message] ?? 'genericError');
// Port lu dans le bloc vendeur ; s'il n'est pas affiché mais que la livraison offerte est atteinte, il vaut 0.
const shipOf = sc => sc.shippingCents
  ?? (freeShippingLeft({ goodsCents: goods(sc.records), thresholdCents: sc.thresholdCents }) === 0 ? 0 : null);

// En-tête : le vendeur au premier plan, Wenyl en petit.
const head = (seller, extra = '') => `<div class="wy-h"><b>Wenyl</b>${extra ? `<span>${extra}</span>` : ''}</div>
  <div class="wy-seller"><small>${t('groupOrderAt')}</small><b>${esc(seller)}</b></div>`;

// Potentiel du groupe, d'après la page publique du vendeur (annonces en vente, avis).
async function potential(box, seller) {
  try {
    const html = await (await fetch(`/seller/${encodeURIComponent(seller)}/profile`)).text();
    const st = readSellerStats(new DOMParser().parseFromString(html, 'text/html'));
    if (st.itemsForSale == null && st.sellerRatings == null) return st;
    const score = groupPotential(st);
    const nf = new Intl.NumberFormat(uiLang());
    box.innerHTML = `<div class="wy-row"><b>${t(score >= 60 ? 'potHigh' : score >= 30 ? 'potMid' : 'potLow')}</b></div>
      <div class="wy-bar"><i style="width:${score}%;background:${score >= 60 ? '#0D7A4E' : score >= 30 ? '#C77700' : '#B42318'}"></i></div>
      <span class="wy-muted">${t('potentialWhy', nf.format(st.itemsForSale ?? 0), nf.format(st.sellerRatings ?? 0))}</span>`;
    box.hidden = false;
    return st;
  } catch (e) { console.warn('[wenyl] potential', e.message); }
}

// Seuls les vendeurs à ≥ 99 % d'avis positifs : moins d'annulations et de litiges sur une commande à plusieurs.
// ponytail: contrôle côté extension seulement (le serveur ne lit pas Discogs) ; si la note est illisible, on laisse passer.
const SELLER_MIN_PCT = 99;

function gauge(sellerCart) {
  const left = freeShippingLeft({ goodsCents: goods(sellerCart.records), thresholdCents: sellerCart.thresholdCents });
  if (left === null) return '';
  const pct = Math.min(100, (goods(sellerCart.records) / sellerCart.thresholdCents) * 100);
  return `<div class="wy-row"><span>${t('freeFrom', money(sellerCart.thresholdCents, sellerCart.currency))}</span>
    <b>${money(goods(sellerCart.records), sellerCart.currency)} / ${money(sellerCart.thresholdCents, sellerCart.currency)}</b></div>
    <div class="wy-bar"><i style="width:${pct}%"></i></div>
    ${left > 0 ? `<span class="wy-good">${t('missing', money(left, sellerCart.currency))}</span>` : ''}`;
}

function openPanel(sc, profile) {
  // Mêmes critères que open_order (SQL) : on prévient avant le formulaire plutôt qu'au clic sur Publier.
  const since = profile.discogs_since && new Date(profile.discogs_since);
  const eligible = since && Date.now() - since >= 365 * 864e5
    && (profile.rating_count ?? 0) >= 10 && (profile.rating ?? 0) >= 90;
  const action = !profile.location_text
    ? `<span class="wy-muted">${t('setPostcodeFirst')}</span>`
    : !eligible
      ? `<p class="wy-err">${t('notEligibleOrganiser')}<br><small>${t('yourAccount',
          since ? since.getFullYear() : '?', profile.rating_count ?? 0, profile.rating ?? '?')}</small></p>`
      : `<button class="wy-btn" type="button" data-act="form">${t('openOrder')}</button>`;
  const ship = shipOf(sc);
  const save = ship > 0 ? `<p class="wy-good">${t('saveEstimate', money(ship, sc.currency), money(Math.ceil(ship / 3), sc.currency))}</p>` : '';
  const p = el(`<div class="wy">${head(sc.seller)}
    <div class="wy-b">${save}<div class="wy-pot" hidden></div>${gauge(sc)}${action}</div></div>`);
  const btn = p.querySelector('[data-act=form]');
  if (btn) btn.disabled = true;
  potential(p.querySelector('.wy-pot'), sc.seller).then(st => {
    if (!btn) return;
    if (st?.sellerPct != null && st.sellerPct < SELLER_MIN_PCT) {
      btn.replaceWith(el(`<p class="wy-err">${t('sellerTooLow', st.sellerPct, SELLER_MIN_PCT)}</p>`));
    } else btn.disabled = false;
  });
  if (btn) btn.onclick = () => p.replaceWith(formPanel(sc, profile));
  return p;
}

// Ouverture en 2 étapes : lieu de remise, créneaux. La discussion se fait dans le fil de la web app.
function formPanel(sc, profile) {
  const bounds = dateBounds();
  const p = el(`<form class="wy" novalidate>${head(sc.seller, '<span data-n>1</span>/2')}<div class="wy-b">
    <fieldset data-step="1" class="wy-step">
      <b>${t('placeTitle')}</b>
      <div class="wy-ac"><input type="text" name="place" autocomplete="off" placeholder="${esc(t('placePh'))}"><ul hidden></ul></div>
      <span class="wy-lines" data-lines></span>
      <span class="wy-muted">${t('placeHint')}</span>
      <input type="text" name="spot" placeholder="${esc(t('spotPh'))}">
    </fieldset>
    <fieldset data-step="2" class="wy-step" hidden>
      <b>${t('whenTitle')}</b>
      <input type="text" name="slots" placeholder="${esc(t('slotsPh'))}">
      <b>${t('closeDateTitle')}</b>
      <input type="date" name="close_date" min="${bounds.min}" max="${bounds.max}" value="${bounds.def}" required>
      <span class="wy-muted">${t('closeDateHint')}</span>
    </fieldset>
    <p class="wy-err" data-err hidden></p>
    <div class="wy-row">
      <button class="wy-btn sec" type="button" data-back hidden>${t('back')}</button>
      <button class="wy-btn" type="submit" data-next style="flex:1">${t('next')}</button>
    </div></div></form>`);
  let step = 1;
  let lines = Promise.resolve([]);
  suggest(p.querySelector('.wy-ac'), profile, it => {
    const box = p.querySelector('[data-lines]');
    box.innerHTML = '';
    if (!it) { delete p.dataset.station; lines = Promise.resolve([]); return; }
    p.dataset.station = it.label;
    // Lecture lancée au choix ; on l'attend au plus à la publication (le nom seul suffit si elle échoue).
    lines = fetchLines(it.lat, it.lng);
    lines.then(l => { if (p.dataset.station === it.label) box.innerHTML = linePills(l); });
  });
  const err = msg => { const e = p.querySelector('[data-err]'); e.textContent = msg; e.hidden = !msg; };
  const go = n => {
    step = n;
    p.querySelectorAll('[data-step]').forEach(f => { f.hidden = +f.dataset.step !== n; });
    p.querySelector('[data-n]').textContent = n;
    p.querySelector('[data-back]').hidden = n === 1;
    p.querySelector('[data-next]').textContent = t(n === 2 ? 'publish' : 'next');
    p.querySelector(`[data-step="${n}"] input`)?.focus();
    err('');
  };
  p.querySelector('[data-back]').onclick = () => go(step - 1);
  p.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(p);
    // Station obligatoire, choisie dans la liste (métro, tram, RER, train) : lieu public, connu de tous.
    if (step === 1 && !p.dataset.station) return err(t('placeRequired'));
    if (step < 2) return go(step + 1);
    const closeDate = String(f.get('close_date') ?? '');
    if (!closeDate || closeDate < bounds.min || closeDate > bounds.max) return err(t('closeDateHint'));
    const btn = p.querySelector('[data-next]');
    btn.disabled = true;
    try {
      const [lng, lat] = profileLngLat(profile);
      const o = await rpc('open_order', { p: {
        seller: sc.seller, postcode: profile.postcode, lat, lng,
        station: p.dataset.station, slots: String(f.get('slots') ?? '').trim(),
        handover_details: String(f.get('spot') ?? '').trim(),
        group_link: null, free_shipping_threshold_cents: sc.thresholdCents, currency: sc.currency,
        records: sc.records.map(toRecord), open_ship_cents: shipOf(sc),
        close_date: closeDate, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, lines: await lines,
      } });
      const link = `${WEB_URL}/o/${o.code}`;
      await navigator.clipboard.writeText(link).catch(() => {});
      p.replaceWith(await managePanel(sc, o));
    } catch (e2) {
      btn.disabled = false;
      err(errText(e2));
    }
  };
  return p;
}

// Suggestions de station de remise (métro, tram, RER, train), les plus proches d'abord (Photon, OpenStreetMap, sans clé).
// ponytail: service public à usage raisonnable ; héberger Photon ou passer à un service payant si le volume grandit.
const PLACE_ICON = { tram_stop: '🚊', halt: '🚆' };
const kmBetween = ([lo1, la1], [lo2, la2]) => {
  const r = Math.PI / 180, x = (lo2 - lo1) * r * Math.cos(((la1 + la2) / 2) * r), y = (la2 - la1) * r;
  return Math.hypot(x, y) * 6371;
};
function suggest(box, profile, onPick) {
  const input = box.querySelector('input'), list = box.querySelector('ul');
  let timer, items = [], active = -1;
  const close = () => { list.hidden = true; active = -1; };
  const pick = i => { input.value = items[i].label; onPick(items[i]); close(); input.focus(); };
  const render = () => {
    list.innerHTML = items.map((it, i) => `<li data-i="${i}" class="${i === active ? 'on' : ''}">
      <i>${PLACE_ICON[it.kind] ?? 'Ⓜ'}</i><span><b>${esc(it.name)}</b><small>${esc(it.where)} · ${it.km.toFixed(1)} km</small></span></li>`).join('');
    list.hidden = !items.length;
  };
  input.addEventListener('input', () => {
    onPick(null);
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 3) { items = []; return close(); }
    timer = setTimeout(async () => {
      try {
        const [lng, lat] = profileLngLat(profile);
        const url = 'https://photon.komoot.io/api/?' + new URLSearchParams({ q, lat, lon: lng, limit: 15, lang: photonLang() })
          + '&osm_tag=railway:station&osm_tag=railway:halt&osm_tag=railway:tram_stop&osm_tag=public_transport:station';
        const { features = [] } = await (await fetch(url)).json();
        const seen = new Set();
        items = features.filter(f => f.properties.name)
          .map(f => ({ name: f.properties.name, kind: f.properties.osm_value, km: kmBetween([lng, lat], f.geometry.coordinates),
            lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1],
            where: [f.properties.postcode, f.properties.city ?? f.properties.county].filter(Boolean).join(' ') }))
          .sort((a, b) => a.km - b.km)
          .map(it => ({ ...it, label: it.where ? `${it.name}, ${it.where}` : it.name }))
          .filter(it => !seen.has(it.label) && seen.add(it.label))
          .slice(0, 5);
        active = -1;
        render();
      } catch (e) { console.warn('[wenyl] suggest', e.message); close(); }
    }, 250);
  });
  input.addEventListener('keydown', e => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      render();
    } else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(active); }
    else if (e.key === 'Escape') close();
  });
  list.addEventListener('mousedown', e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); pick(+li.dataset.i); } });
  input.addEventListener('blur', () => setTimeout(close, 100));
}
// Photon ne connaît que en, de, fr ; sinon noms locaux.
const photonLang = () => (['en', 'de', 'fr'].includes(uiLang()) ? uiLang() : 'default');

// La position du profil est stockée en geography ; on la relit en texte via PostgREST.
function profileLngLat(profile) {
  const m = String(profile.location_text ?? '').match(/POINT\(([-\d.]+) ([-\d.]+)\)/);
  if (!m) throw new Error('location_missing');
  return [Number(m[1]), Number(m[2])];
}

// Chip à côté de chaque disque du panier : à qui il revient et où en est son paiement.
// Discogs refait le rendu des lignes du panier après le chargement : on repose les chips à chaque changement.
function keepChips(seller, v) {
  const apply = () => { const sc = readCart(document).find(c => c.seller === seller); if (sc) chips(sc, v); };
  apply();
  let timer;
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(apply, 200); })
    .observe(document.body, { childList: true, subtree: true });
}

function chips(sc, v) {
  const STATUS = { requested: ['requested', 'wait'], accepted: [v.status === 'open' ? 'accepted' : 'toPay', 'wait'],
    paid: ['paid', 'ok'], handed: ['handedOver', 'ok'] };
  for (const m of v.members ?? []) {
    const [key, tone] = m.is_organiser ? ['me', 'me'] : STATUS[m.status] ?? [m.status, 'wait'];
    for (const r of confirmed(m.records)) {
      const row = sc.rows?.get(String(r.listing_id));
      if (!row || row.querySelector('.wy-chip-host')) continue;
      const host = document.createElement('span');
      host.className = 'wy-chip-host';
      host.attachShadow({ mode: 'open' }).innerHTML = `<link rel="stylesheet" href="${chrome.runtime.getURL('ui.css')}">
        <span class="wy-chip ${tone}">${m.is_organiser ? t('me') : `${esc(m.username)} · ${t(key)}`}</span>`;
      (row.querySelector('td.order-item-info') ?? row.querySelector('td.item_description') ?? row.querySelector('td') ?? row).append(host);    }
  }
}

async function managePanel(sc, order) {
  const { code } = order;
  const v = await rpc('order_view', { p_code: code });
  keepChips(sc.seller, v);
  const accepted = (v.members ?? []).filter(m => m.status === 'accepted');
  const others = (v.members ?? []).filter(m => !m.is_organiser && ['requested', 'accepted', 'paid', 'handed'].includes(m.status));
  const n = recs => recs.length === 1 ? t('recordsOne') : t('recordsMany', recs.length);
  const state = m => m.is_organiser ? '' : ` · ${m.status === 'accepted' && !m.cart_added_at ? t('addingToCart') : t(m.status === 'handed' ? 'handedOver' : m.status)}`;
  const taken = new Set(others.flatMap(m => confirmed(m.records).map(r => String(r.listing_id))));
  const rows = (v.members ?? []).filter(m => m.is_organiser || others.includes(m)).map(m => {
    const wait = (m.records ?? []).filter(r => r.pending).length;
    // L'organisateur a tous les disques du panier qui ne sont à personne d'autre (relus maintenant, pas ceux de l'ouverture).
    const recs = m.is_organiser ? sc.records.filter(r => !taken.has(String(r.listingId))) : confirmed(m.records);
    return `<div><span>${m.is_organiser ? t('me') : esc(m.username)}</span>
    <span>${n(recs)}${state(m)}${wait ? ` · <b class="wy-hot">${t('pendingAdds', wait)}</b>` : ''}${v.status === 'open' && m.status === 'requested'
      ? ` <button class="wy-btn wy-sm" type="button" data-accept="${m.id}">${t('accept')}</button>` : ''}</span></div>`;
  }).join('');
  const ship = shipOf(sc);
  // Économie en cours de l'organisateur : port seul relevé à l'ouverture contre sa part au prorata du panier actuel.
  const mineCount = sc.records.filter(r => !taken.has(String(r.listingId))).length;
  const myShare = ship != null && sc.records.length ? Math.floor((ship * mineCount) / sc.records.length) : null;
  const saving = order.open_ship_cents != null && myShare != null && myShare < order.open_ship_cents
    ? `<p class="wy-good">${t('orgSaving', money(order.open_ship_cents, sc.currency), money(myShare, sc.currency))}</p>` : '';
  const canClose = v.status === 'open' || (v.status === 'closed' && !v.dues_at);
  const team = await crew(code, v.members);
  const p = el(`<div class="wy">${head(sc.seller, esc(code))}<div class="wy-b">
    ${team}${saving}${gauge(sc)}
    ${v.status === 'open' ? `<div class="wy-row"><span class="wy-hot">${closesText(v.closes_at)}${v.postponed ? ' · ' + t('postponedOnce') : ''}</span></div>
      ${v.postponed ? '' : `<details><summary class="wy-muted">${t('postpone')} · ${t('postponeHint')}</summary>
        <div class="wy-row"><input type="date" data-pdate min="${dayAfter(v.closes_at, 1, v.tz)}" max="${dayAfter(v.closes_at, 7, v.tz)}" value="${dayAfter(v.closes_at, 7, v.tz)}">
        <button class="wy-btn sec" type="button" data-act="postpone">${t('postpone')}</button></div></details>`}` : ''}
    <div class="wy-row"><span>${others.length === 1 ? t('participantsOne') : t('participantsMany', others.length)}</span></div>
    <div class="wy-list">${rows}</div>
    <ol class="wy-muted wy-ol"><li>${t('howAccept')}</li><li>${t('howClose')}</li></ol>
    <a class="wy-btn" href="#wenyl=${esc(code)}">${t('manageOnWenyl')}</a>
    <button class="wy-btn" type="button" data-act="close" ${!canClose || ship === null ? 'disabled' : ''}>${
      v.status === 'open' ? t('closeOrder') : canClose ? t('computeShares') : t('closed')}</button>
    <span class="wy-muted" data-err></span></div></div>`);
  const errEl = p.querySelector('[data-err]');
  // Demande acceptée ici : ses disques arrivent au panier (sync.js), le panneau se redessine au signal de la commande.
  p.querySelectorAll('[data-accept]').forEach(b => {
    b.onclick = async () => {
      b.disabled = true;
      try { await rpc('set_participation_status', { p_id: b.dataset.accept, p_status: 'accepted' }); ping(code); p.replaceWith(await managePanel(sc, order)); }
      catch (e) { b.disabled = false; errEl.textContent = errText(e); }
    };
  });
  const pb = p.querySelector('[data-act=postpone]');
  if (pb) pb.onclick = async () => {
    pb.disabled = true;
    try {
      await rpc('postpone_order', { p_order: v.id, p_date: p.querySelector('[data-pdate]').value });
      ping(code);
      p.replaceWith(await managePanel(sc, order));
    } catch (e) { pb.disabled = false; errEl.textContent = t(e.message === 'closes_at_out_of_range' ? 'postponeHint' : 'genericError'); }
  };
  const btn = p.querySelector('[data-act=close]');
  if (v.status === 'closed' && !v.dues_at) hint(btn, code, 'shares', t('hintShares'));
  const ids = list => list.map(m => m.id).sort().join();
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      // Tout est relu au clic : membres acceptés et panier (prix et port) tels qu'ils sont maintenant.
      const now = await rpc('order_view', { p_code: code });
      const nowAccepted = (now.members ?? []).filter(m => m.status === 'accepted');
      const cart = readCart(document).find(c => c.seller === sc.seller);
      const shippingCents = cart ? shipOf(cart) : null;
      const missing = cart ? missingMembers(nowAccepted, cart.records) : [];
      const members = cart && ids(nowAccepted) === ids(accepted) ? closeMembers(nowAccepted, cart.records) : null;
      if (!members || shippingCents === null) {
        // Page peut-être périmée (membres ou panier changés depuis l'affichage) : une seule relecture ;
        // ensuite, on nomme les membres dont les disques manquent au panier.
        const reloaded = `wenyl-reloaded-${code}`;
        if (!sessionStorage.getItem(reloaded)) {
          sessionStorage.setItem(reloaded, '1');
          errEl.textContent = t('addingToCart');
          setTimeout(() => location.reload(), 1500);
          return;
        }
        errEl.textContent = missing.length ? t('addFailed', missing.map(String).join(', ')) : t('genericError');
        btn.disabled = false;
        return;
      }
      sessionStorage.removeItem(`wenyl-reloaded-${code}`);
      const parts = shares({ shippingCents, members });
      const totalRecords = members.reduce((n, m) => n + m.records.length, 0);
      const solo = x => soloShip({ openShipCents: order.open_ship_cents, openRecords: order.open_records, shippingCents,
        totalRecords, records: x.records, goodsCents: x.goods, thresholdCents: cart.thresholdCents ?? order.free_shipping_threshold_cents });
      await rpc('close_order', {
        // ponytail: taxes d'import à 0 en beta (vendeurs hors UE non gérés) ; les lire au panier au lot suivant.
        p_order: v.id, p_shipping_cents: shippingCents, p_tax_cents: 0,
        p_dues: parts.map(x => ({ participation_id: x.id, ship_cents: x.ship, tax_cents: x.tax, due_cents: x.total, solo_ship_cents: solo(x) })),
      });
      btn.textContent = t('closed');
    } catch (err) {
      errEl.textContent = errText(err);
      btn.disabled = false;
    }
  };
  return p;
}

// Panier d'un acheteur : disques d'un vendeur qui a une commande groupée près de chez lui. Proposer de les y ajouter
// plutôt que de payer le port seul ; les retirer du panier seulement sur demande, après envoi de la demande.
function joinPanel(sc, o) {
  const ship = shipOf(sc);
  const p = el(`<div class="wy">${head(sc.seller, `${o.station ? 'Ⓜ ' + esc(o.station) + ' ' + linePills(o.lines) + ' · ' : ''}${o.km} km`)}<div class="wy-b">
    <p class="wy-good">${t('joinFromCart', o.km)}${ship > 0 ? ' ' + t('joinFromCartShip', money(ship, sc.currency)) : ''}</p>
    ${o.closes_at ? `<span class="wy-hot">${closesText(o.closes_at)}</span>` : ''}
    <button class="wy-btn" type="button" data-act="join">${t('joinWithRecords', sc.records.length)}</button>
    <button class="wy-btn sec" type="button" data-act="drop" hidden>${t('dropFromCart')}</button>
    <a class="wy-muted" href="#wenyl=${esc(o.code)}">${t('nearbyOpen')}</a>
    <span class="wy-muted" data-err></span></div></div>`);
  const join = p.querySelector('[data-act=join]'), drop = p.querySelector('[data-act=drop]'), errEl = p.querySelector('[data-err]');
  join.onclick = async () => {
    join.disabled = true;
    try {
      for (const r of sc.records) {
        await rpc('add_record', { p_code: o.code, p_record: toRecord(r) })
          .catch(e => { if (e.message !== 'already_added') throw e; });
      }
      ping(o.code);
      join.textContent = t('requestSent');
      drop.hidden = false;
      chrome.runtime.sendMessage('nearby').catch(() => {});
    } catch (e) { join.disabled = false; errEl.textContent = errText(e); }
  };
  drop.onclick = async () => {
    drop.disabled = true;
    for (const r of sc.records) await fetch(`/sell/cart/?remove=${encodeURIComponent(r.listingId)}`, { credentials: 'include' });
    location.reload();
  };
  return p;
}

export async function start() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return;
  const profile = await getProfile();
  if (!profile) return;
  const { data: loc } = await api().rpc('my_location_text');
  profile.location_text = loc;
  const open = await rpc('my_open_orders');
  const { nearby } = await chrome.storage.local.get('nearby');
  for (const sc of readCart(document)) {
    const mine = open.find(o => o.seller === sc.seller);
    const near = !mine && (nearby?.list ?? []).find(o => o.seller.toLowerCase() === sc.seller.toLowerCase() && o.can_join !== false);
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'open' });
    const draw = async () => {
      const panel = mine ? await managePanel(sc, mine) : near ? joinPanel(sc, near) : openPanel(sc, profile);
      root.innerHTML = `<link rel="stylesheet" href="${chrome.runtime.getURL('ui.css')}">`;
      root.append(panel);
    };
    await draw();
    sc.block.after(host);
    // Nouvelle demande ou ajout en attente : le panneau se met à jour en direct (les disques au panier rechargent la page).
    if (mine) onOrder(mine.code, () => draw().catch(() => {}));
  }
}
