import { api, rpc, getProfile } from '../lib/api.js';
import { t } from '../lib/format.js';

const $ = id => document.getElementById(id);
const METHODS = ['wero', 'revolut', 'paypal'];
let point = null; // { lat, lng } arrondi au km
const pc = () => $('postcode').value.replace(/\s/g, '').toUpperCase();

document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });

async function show() {
  const { data: { session } } = await api().auth.getSession();
  $('signin').hidden = !!session;
  $('profile').hidden = !session;
  if (!session) return;
  const p = await getProfile();
  if (!p) return summary();
  if (p.country) $('country').value = p.country;
  $('postcode').value = p.postcode ?? '';
  $('radius').value = p.radius_km;
  $('phone').value = p.phone ?? '';
  for (const m of p.payment_methods ?? []) {
    if (!METHODS.includes(m.type)) continue;
    $('on-' + m.type).checked = true;
    $('h-' + m.type).value = m.handle;
    if (m.preferred) document.querySelector(`input[name=pref][value=${m.type}]`).checked = true;
  }
  summary();
}
function summary() {
  $('radiusOut').textContent = $('radius').value + ' km';
  $('whereSum').textContent = pc() ? t('alertsWithin', $('radius').value, pc()) : '';
}

$('send').onclick = async () => {
  const { error } = await api().auth.signInWithOtp({ email: $('email').value.trim(), options: { shouldCreateUser: true } });
  $('authMsg').textContent = error ? error.message : '';
  if (!error) { $('codeRow').hidden = false; $('verify').hidden = false; }
};
$('verify').onclick = async () => {
  const { error } = await api().auth.verifyOtp({ email: $('email').value.trim(), token: $('code').value.trim(), type: 'email' });
  $('authMsg').textContent = error ? error.message : '';
  if (!error) show();
};
$('signout').onclick = async () => { await api().auth.signOut(); show(); };
$('radius').oninput = summary;
$('postcode').oninput = () => { point = null; summary(); };
$('geo').onclick = () => navigator.geolocation.getCurrentPosition(
  pos => { point = { lat: +pos.coords.latitude.toFixed(2), lng: +pos.coords.longitude.toFixed(2) }; $('postcode').placeholder = '✓'; },
  err => { $('whereSum').textContent = err.message; },
);
$('save').onclick = async () => {
  try {
    let where = point;
    if (!where && pc()) {
      const [row] = await rpc('locate_postcode', { p_country: $('country').value, p_postcode: pc() });
      if (!row) { $('whereSum').textContent = '?'; return; }
      where = { lat: +row.lat.toFixed(2), lng: +row.lng.toFixed(2) };
    }
    const pref = document.querySelector('input[name=pref]:checked')?.value;
    const payment_methods = METHODS.filter(m => $('on-' + m).checked && $('h-' + m).value.trim())
      .map(m => ({ type: m, handle: $('h-' + m).value.trim(), preferred: m === pref }));
    await rpc('upsert_profile', { p: {
      country: $('country').value, postcode: pc(),
      ...(where ?? {}), radius_km: +$('radius').value, phone: $('phone').value.trim() || null,
      payment_methods, lang: chrome.i18n.getUILanguage().slice(0, 2),
    } });
    $('save').textContent = t('saved');
  } catch (e) { $('whereSum').textContent = e.message; }
};
show();
