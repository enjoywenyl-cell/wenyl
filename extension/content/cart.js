import { readCart } from '../lib/discogs-dom.js';
import { rpc, getProfile, api } from '../lib/api.js';
import { money, t } from '../lib/format.js';
import { shares, freeShippingLeft, closeMembers, missingMembers } from '../shared/split.js';
import { WEB_URL } from '../lib/config.js';

const el = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const goods = recs => recs.reduce((s, r) => s + r.priceCents, 0);
const toRecord = r => ({ listing_id: r.listingId, title: r.title, price_cents: r.priceCents });
const ERRORS = { over_cap: 'overCap', not_allowed: 'notAllowed', not_eligible_organiser: 'notEligibleOrganiser',
  location_missing: 'setPostcodeFirst' };
const errText = err => t(ERRORS[err?.message] ?? 'genericError');
// Port lu dans le bloc vendeur ; s'il n'est pas affiché mais que la livraison offerte est atteinte, il vaut 0.
const shipOf = sc => sc.shippingCents
  ?? (freeShippingLeft({ goodsCents: goods(sc.records), thresholdCents: sc.thresholdCents }) === 0 ? 0 : null);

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
  const action = profile.location_text
    ? `<button class="wy-btn" type="button" data-act="form">${t('openOrder')}</button>`
    : `<span class="wy-muted">${t('setPostcodeFirst')}</span>`;
  const p = el(`<div class="wy"><div class="wy-h"><b>Wenyl</b><span>${esc(sc.seller)}</span></div>
    <div class="wy-b">${gauge(sc)}${action}</div></div>`);
  const btn = p.querySelector('[data-act=form]');
  if (btn) btn.onclick = () => p.replaceWith(formPanel(sc, profile));
  return p;
}

// Ouverture en 3 étapes : lieu de remise, créneaux, groupe de discussion (facultatif).
function formPanel(sc, profile) {
  const p = el(`<form class="wy" novalidate><div class="wy-h"><b>Wenyl</b><span>${esc(sc.seller)} · <span data-n>1</span>/3</span></div><div class="wy-b">
    <fieldset data-step="1" class="wy-step">
      <b>${t('placeTitle')}</b>
      <input type="text" name="place" minlength="4" placeholder="${esc(t('placePh'))}">
      <span class="wy-muted">${t('placeHint')}</span>
    </fieldset>
    <fieldset data-step="2" class="wy-step" hidden>
      <b>${t('whenTitle')}</b>
      <input type="text" name="slots" placeholder="${esc(t('slotsPh'))}">
    </fieldset>
    <fieldset data-step="3" class="wy-step" hidden>
      <b>${t('groupTitle')}</b>
      <ol class="wy-muted wy-ol"><li>${t('groupHow1')}</li><li>${t('groupHow2')}</li><li>${t('groupHow3')}</li></ol>
      <a class="wy-btn sec" href="https://web.whatsapp.com/" target="_blank" rel="noopener">${t('groupOpenWa')}</a>
      <input type="url" name="group" placeholder="https://chat.whatsapp.com/…">
      <span class="wy-muted">${t('groupSkip')}</span>
    </fieldset>
    <span class="wy-muted" data-err></span>
    <div class="wy-row">
      <button class="wy-btn sec" type="button" data-back hidden>${t('back')}</button>
      <button class="wy-btn" type="submit" data-next style="flex:1">${t('next')}</button>
    </div>
    <span class="wy-muted">${t('closeFree')}</span></div></form>`);
  let step = 1;
  const err = msg => { p.querySelector('[data-err]').textContent = msg; };
  const go = n => {
    step = n;
    p.querySelectorAll('[data-step]').forEach(f => { f.hidden = +f.dataset.step !== n; });
    p.querySelector('[data-n]').textContent = n;
    p.querySelector('[data-back]').hidden = n === 1;
    p.querySelector('[data-next]').textContent = t(n === 3 ? 'publish' : 'next');
    p.querySelector(`[data-step="${n}"] input`)?.focus();
    err('');
  };
  p.querySelector('[data-back]').onclick = () => go(step - 1);
  p.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(p);
    if (step === 1 && String(f.get('place') ?? '').trim().length < 4) return err(t('placeRequired'));
    if (step < 3) return go(step + 1);
    const group = String(f.get('group') ?? '').trim();
    if (group && !group.startsWith('https://')) return err(t('httpsOnly'));
    const btn = p.querySelector('[data-next]');
    btn.disabled = true;
    try {
      const [lng, lat] = profileLngLat(profile);
      const o = await rpc('open_order', { p: {
        seller: sc.seller, postcode: profile.postcode, lat, lng,
        handover_details: [f.get('place'), f.get('slots')].map(v => String(v ?? '').trim()).filter(Boolean).join(' · '),
        group_link: group || null, free_shipping_threshold_cents: sc.thresholdCents, currency: sc.currency,
        records: sc.records.map(toRecord),
      } });
      const link = `${WEB_URL}/o/${o.code}`;
      await navigator.clipboard.writeText(link).catch(() => {});
      p.replaceWith(await managePanel(sc, o.code));
    } catch (e2) {
      btn.disabled = false;
      err(errText(e2));
    }
  };
  return p;
}

// La position du profil est stockée en geography ; on la relit en texte via PostgREST.
function profileLngLat(profile) {
  const m = String(profile.location_text ?? '').match(/POINT\(([-\d.]+) ([-\d.]+)\)/);
  if (!m) throw new Error('location_missing');
  return [Number(m[1]), Number(m[2])];
}

async function managePanel(sc, code) {
  const v = await rpc('order_view', { p_code: code });
  const accepted = (v.members ?? []).filter(m => m.status === 'accepted');
  const rows = (v.members ?? []).map(m => `<div><span>${esc(m.username)}${m.is_organiser ? ' ★' : ''}</span>
    <span>${m.records.length} · ${m.status === 'accepted' && !m.cart_added_at ? t('addingToCart') : t(m.status === 'handed' ? 'handedOver' : m.status)}</span></div>`).join('');
  const p = el(`<div class="wy"><div class="wy-h"><b>Wenyl</b><span>${esc(sc.seller)} · ${esc(code)}</span></div><div class="wy-b">
    ${gauge(sc)}
    <div class="wy-row"><span>${t('members')}</span><b>${accepted.length}</b></div>
    <div class="wy-list">${rows}</div>
    <div class="wy-row"><a href="${WEB_URL}/o/${esc(code)}" target="_blank" rel="noopener">${WEB_URL.replace(/^https:\/\//, '')}/o/${esc(code)}</a></div>
    <button class="wy-btn" type="button" data-act="close" ${v.status !== 'open' || shipOf(sc) === null ? 'disabled' : ''}>${v.status === 'open' ? t('closeOrder') : t('closed')}</button>
    <span class="wy-muted" data-err></span></div></div>`);
  const btn = p.querySelector('[data-act=close]');
  const errEl = p.querySelector('[data-err]');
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
      await rpc('close_order', {
        // ponytail: taxes d'import à 0 en beta (vendeurs hors UE non gérés) ; les lire au panier au lot suivant.
        p_order: v.id, p_shipping_cents: shippingCents, p_tax_cents: 0,
        p_dues: parts.map(x => ({ participation_id: x.id, ship_cents: x.ship, tax_cents: x.tax, due_cents: x.total })),
      });
      btn.textContent = t('closed');
    } catch (err) {
      errEl.textContent = errText(err);
      btn.disabled = false;
    }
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
  for (const sc of readCart(document)) {
    const mine = open.find(o => o.seller === sc.seller);
    const panel = mine ? await managePanel(sc, mine.code) : openPanel(sc, profile);
    sc.block.after(panel);
  }
}
