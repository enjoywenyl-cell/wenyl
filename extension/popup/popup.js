import { api, rpc, getProfile } from '../lib/api.js';
import { t, uiLang } from '../lib/format.js';

const $ = id => document.getElementById(id);
document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
const METHODS = ['wero', 'revolut', 'paypal'];
let point = null; // { lat, lng } arrondi au km

// Accueil : langue → pourquoi → comment, une seule fois (chrome.storage).
const obSteps = [...document.querySelectorAll('.ob')];
const { lang: chosenLang, onboarded } = await chrome.storage.local.get(['lang', 'onboarded']);
let step = chosenLang ? 1 : 0;
document.querySelectorAll('[data-lang]').forEach(b => {
  b.setAttribute('aria-pressed', String(b.dataset.lang === uiLang()));
  b.onclick = async () => { await chrome.storage.local.set({ lang: b.dataset.lang }); location.reload(); };
});
function onboard() {
  obSteps.forEach((el, i) => { el.hidden = i !== step; });
  document.querySelectorAll('.dots i').forEach((d, i) => d.classList.toggle('on', i === step));
  $('obNext').textContent = t(step === obSteps.length - 1 ? 'obStart' : 'obNext');
}
async function finishOnboarding() {
  await chrome.storage.local.set({ onboarded: true, lang: uiLang() });
  obSteps.forEach(el => { el.hidden = true; });
  $('obNav').hidden = true;
  show();
}
$('obNext').onclick = () => (step < obSteps.length - 1 ? (step++, onboard()) : finishOnboarding());
$('obSkip').onclick = finishOnboarding;

async function show() {
  const { data: { session } } = await api().auth.getSession();
  $('signin').hidden = !!session;
  $('where').hidden = $('pay').hidden = !session;
  if (!session) {
    // Code valable 1 h côté Supabase.
    const { pendingEmail, pendingAt } = await chrome.storage.local.get(['pendingEmail', 'pendingAt']);
    if (pendingEmail && Date.now() - pendingAt < 3600e3) { $('email').value = pendingEmail; askCode(); }
    return;
  }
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
  if (!error) {
    // La fenêtre se ferme quand on va lire l'email : on garde l'adresse pour rouvrir sur le code.
    await chrome.storage.local.set({ pendingEmail: $('email').value.trim(), pendingAt: Date.now() });
    askCode();
  }
};
function askCode() {
  $('codeRow').hidden = false; $('verify').hidden = false;
  $('send').classList.add('sec');
  $('code').focus();
}
$('verify').onclick = async () => {
  // Longueur du code réglable dans Supabase (6 à 8 chiffres) : on garde tous les chiffres saisis.
  const token = $('code').value.replace(/\D/g, '');
  $('verify').disabled = true;
  const { error } = await api().auth.verifyOtp({ email: $('email').value.trim(), token, type: 'email' });
  $('verify').disabled = false;
  authError(error);
  if (error?.code === 'otp_expired') $('authMsg').textContent = t('codeInvalid');
  if (!error) { await chrome.storage.local.remove(['pendingEmail', 'pendingAt']); show(); }
};
$('code').onkeydown = e => { if (e.key === 'Enter') $('verify').click(); };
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

if (onboarded) show();
else { $('signin').hidden = true; $('obNav').hidden = false; onboard(); }
