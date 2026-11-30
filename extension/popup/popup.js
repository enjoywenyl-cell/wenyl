import { api, rpc, getProfile } from '../lib/api.js';
import { t, uiLang } from '../lib/format.js';

const $ = id => document.getElementById(id);
document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
const METHODS = ['wero', 'revolut', 'paypal'];
let point = null; // { lat, lng } arrondi au km

async function show() {
  const { data: { session } } = await api().auth.getSession();
  $('signin').hidden = !!session;
  $('where').hidden = $('pay').hidden = !session;
  if (!session) return;
  const p = (await getProfile()) ?? {};
  $('country').value = p.country ?? 'FR';
  $('postcode').value = p.postcode ?? '';
  $('radius').value = p.radius_km ?? 10;
  $('phone').value = p.phone ?? '';
  for (const m of METHODS) {
    const pm = (p.payment_methods ?? []).find(x => x.type === m);
    $('pm-' + m).checked = !!pm;
    $('h-' + m).value = pm?.handle ?? '';
    if (pm?.preferred) document.querySelector(`input[name=pref][value=${m}]`).checked = true;
  }
  summary();
}

function summary() {
  $('radiusOut').textContent = $('radius').value + ' km';
  $('whereSum').textContent = t('alertsWithin', $('radius').value, $('postcode').value || '…');
}

function authError(error) {
  $('authMsg').textContent = error ? t('genericError') : '';
  if (error) console.warn('[wenyl] auth', error.message);
}

$('send').onclick = async () => {
  const { error } = await api().auth.signInWithOtp({ email: $('email').value.trim(), options: { shouldCreateUser: true } });
  authError(error);
  if (!error) { $('codeRow').hidden = false; $('verify').hidden = false; }
};
$('verify').onclick = async () => {
  const { error } = await api().auth.verifyOtp({ email: $('email').value.trim(), token: $('code').value.trim(), type: 'email' });
  authError(error);
  if (!error) show();
};
$('signout').onclick = async () => { await api().auth.signOut(); show(); };

$('radius').oninput = summary;
$('postcode').oninput = () => { point = null; summary(); };
$('geo').onclick = () => navigator.geolocation.getCurrentPosition(
  pos => { point = { lat: +pos.coords.latitude.toFixed(2), lng: +pos.coords.longitude.toFixed(2) }; $('postcode').placeholder = '✓'; },
  err => { $('whereSum').textContent = t('genericError'); console.warn('[wenyl] geo', err.message); },
);

$('save').onclick = async () => { try {
  let where = point;
  if (!where && $('postcode').value) {
    const [row] = (await rpc('locate_postcode', { p_country: $('country').value, p_postcode: $('postcode').value })) ?? [];
    if (!row) { $('whereSum').textContent = t('postcodeUnknown'); return; }
    where = { lat: +row.lat.toFixed(2), lng: +row.lng.toFixed(2) };
  }
  const pref = document.querySelector('input[name=pref]:checked')?.value;
  const payment_methods = METHODS.filter(m => $('pm-' + m).checked && $('h-' + m).value.trim())
    .map(m => ({ type: m, handle: $('h-' + m).value.trim(), preferred: m === pref }));
  await rpc('upsert_profile', { p: {
    country: $('country').value, postcode: $('postcode').value.replace(/\s/g, '').toUpperCase(),
    ...(where ?? {}), radius_km: +$('radius').value, phone: $('phone').value.trim() || null,
    payment_methods, lang: uiLang(),
  } });
  $('save').textContent = t('saved');
} catch (e) { $('whereSum').textContent = t('saveFailed'); console.warn('[wenyl] save', e.message); } };

show();
