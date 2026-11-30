import { readCart } from '../lib/discogs-dom.js';
import { rpc, getProfile, api } from '../lib/api.js';
import { money, t } from '../lib/format.js';
import { shares, freeShippingLeft } from '../shared/split.js';
import { WEB_URL } from '../lib/config.js';

const el = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const goods = recs => recs.reduce((s, r) => s + r.priceCents, 0);
const toRecord = r => ({ listing_id: r.listingId, title: r.title, price_cents: r.priceCents });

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
  const p = el(`<div class="wy"><div class="wy-h"><b>Wenyl</b><span>${esc(sc.seller)}</span></div>
    <div class="wy-b">${gauge(sc)}<button class="wy-btn" data-act="form">${t('openOrder')}</button></div></div>`);
  p.querySelector('[data-act=form]').onclick = () => p.replaceWith(formPanel(sc, profile));
  return p;
}

function formPanel(sc, profile) {
  const p = el(`<form class="wy"><div class="wy-h"><b>Wenyl</b><span>${esc(sc.seller)}</span></div><div class="wy-b">
    <label>${t('handoverPlace')}<input type="text" name="place" value="${esc(profile.postcode)}">
      <span class="wy-muted">${t('publicPostcodeOnly')}</span></label>
    <label>${t('slots')}<input type="text" name="slots"></label>
    <label>${t('groupLink')}<input type="text" name="group"></label>
    <button class="wy-btn" type="submit">${t('publish')}</button>
    <span class="wy-muted">${t('closeFree')}</span><span class="wy-muted" data-err></span></div></form>`);
  p.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(p);
    try {
      const [lng, lat] = profileLngLat(profile);
      const o = await rpc('open_order', { p: {
        seller: sc.seller, postcode: profile.postcode, lat, lng,
        handover_details: [f.get('place'), f.get('slots')].filter(Boolean).join(' · '),
        group_link: f.get('group'), free_shipping_threshold_cents: sc.thresholdCents, currency: sc.currency,
        records: sc.records.map(toRecord),
      } });
      const link = `${WEB_URL}/o/${o.code}`;
      await navigator.clipboard.writeText(link).catch(() => {});
      p.replaceWith(await managePanel(sc, o.code));
    } catch (err) {
      p.querySelector('[data-err]').textContent = err.message === 'not_eligible_organiser' ? t('notEligibleOrganiser') : err.message;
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
    <span>${m.records.length} · ${m.status === 'accepted' && !m.cart_added_at ? t('addingToCart') : esc(m.status)}</span></div>`).join('');
  const p = el(`<div class="wy"><div class="wy-h"><b>Wenyl</b><span>${esc(sc.seller)} · ${esc(code)}</span></div><div class="wy-b">
    ${gauge(sc)}
    <div class="wy-row"><span>${t('members')}</span><b>${accepted.length}</b></div>
    <div class="wy-list">${rows}</div>
    <div class="wy-row"><a href="${WEB_URL}/o/${esc(code)}" target="_blank" rel="noopener">${WEB_URL.replace(/^https:\/\//, '')}/o/${esc(code)}</a></div>
    <button class="wy-btn" data-act="close" ${sc.shippingCents === null ? 'disabled' : ''}>${t('closeOrder')}</button>
    <span class="wy-muted" data-err></span></div></div>`);
  p.querySelector('[data-act=close]').onclick = async () => {
    // Le port lu maintenant inclut tous les disques acceptés, ajoutés au panier par sync.js.
    if (accepted.some(m => !m.cart_added_at)) { p.querySelector('[data-err]').textContent = t('addingToCart'); return; }
    const parts = shares({
      shippingCents: sc.shippingCents,
      members: accepted.map(m => ({ id: m.id, organiser: m.is_organiser, records: m.records.map(r => ({ priceCents: r.price_cents })) })),
    });
    await rpc('close_order', {
      p_order: v.id, p_shipping_cents: sc.shippingCents, p_tax_cents: 0,
      p_dues: parts.map(x => ({ participation_id: x.id, ship_cents: x.ship, tax_cents: x.tax, due_cents: x.total })),
    });
    p.querySelector('[data-act=close]').textContent = t('closed');
    p.querySelector('[data-act=close]').disabled = true;
  };
  return p;
}

export async function start() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return;
  const profile = await getProfile();
  const { data: loc } = await api().rpc('my_location_text');
  profile.location_text = loc;
  const open = await rpc('my_open_orders');
  for (const sc of readCart(document)) {
    const mine = open.find(o => o.seller === sc.seller);
    const panel = mine ? await managePanel(sc, mine.code) : openPanel(sc, profile);
    sc.block.after(panel);
  }
}
