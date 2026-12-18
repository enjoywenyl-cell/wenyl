import { api, rpc, getProfile } from '../lib/api.js';
import { t, uiLang, money, closesText } from '../lib/format.js';
import { WEB_URL } from '../lib/config.js';
import { step as funnel } from '../lib/funnel.js';

const $ = id => document.getElementById(id);
document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
document.querySelectorAll('[data-ph]').forEach(el => { el.placeholder = t(el.dataset.ph); });
const METHODS = ['wero', 'revolut', 'paypal'];
// Ouvrir la popup vaut lecture, quel que soit l'écran : on garde les points rouges de « Mes commandes » pour cet affichage,
// puis la pastille de l'icône se vide.
const { unread: wasUnread = [] } = await chrome.storage.local.get('unread');
chrome.action.setBadgeText({ text: '' });
chrome.runtime.sendMessage('seen').catch(() => {});
funnel('popup');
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
  $('preview').hidden = true;
  $('done').hidden = $('start').hidden = $('mine').hidden = $('near').hidden = true;
  $('where').hidden = $('pay').hidden = !session;
  if (!session) {
    preview();
    // Code valable 1 h côté Supabase.
    const { pendingEmail, pendingAt } = await chrome.storage.local.get(['pendingEmail', 'pendingAt']);
    if (pendingEmail && Date.now() - pendingAt < 3600e3) {
      $('email').value = pendingEmail; askCode();
      $('authMsg').textContent = t('codeSent', pendingEmail);
      cooldown(Math.max(0, 60 - Math.round((Date.now() - pendingAt) / 1000)));
    }
    return;
  }
  funnel('verified');
  const p = (await getProfile()) ?? {};
  $('country').value = p.country ?? 'FR';
  $('postcode').value = p.postcode ?? '';
  $('radius').value = p.radius_km ?? 10;
  $('phone').value = p.phone ?? '';
  for (const m of METHODS) {
    const pm = (p.payment_methods ?? []).find(x => x.type === m);
    $('h-' + m).value = pm?.handle ?? '';
    if (pm?.preferred) document.querySelector(`input[name=pref][value=${m}]`).checked = true;
  }
  summary();
  // Profil complet : écran « prêt » plutôt que le formulaire.
  if (p.location && !editing) done();
}

let editing = false;
function done() {
  $('where').hidden = $('pay').hidden = true;
  $('done').hidden = $('start').hidden = $('fbBox').hidden = false;
  $('doneSum').textContent = t('alertsWithin', $('radius').value, $('postcode').value || '📍');
  nearbyList();
  myOrders();
  savings();
}

// Économies cumulées (port seul − part payée), une ligne par devise.
async function savings() {
  const list = (await rpc('my_savings').catch(() => [])).filter(s => s.cents > 0);
  $('saved').hidden = !list.length;
  $('saved').textContent = t('savedTotal', list.map(s => money(s.cents, s.currency)).join(' + '));
}

const nearRow = (o, href) => {
  const a = document.createElement(href ? 'a' : 'div');
  if (href) { a.href = href; a.target = '_blank'; }
  a.innerHTML = '<b></b><span></span>';
  a.querySelector('b').textContent = o.seller;
  a.querySelector('span').textContent = `${o.station ? 'Ⓜ ' + o.station + ' · ' : ''}${o.km} km${o.closes_at ? ' · ' + closesText(o.closes_at) : ''}`;
  return a;
};

// Commandes ouvertes dans le rayon (relues par le service worker toutes les 15 min).
async function nearbyList() {
  const { nearby } = await chrome.storage.local.get('nearby');
  const list = (nearby?.list ?? []).filter(o => !o.my_status);
  $('near').hidden = !list.length;
  $('nearList').replaceChildren(...list.map(o => nearRow(o, `https://www.discogs.com/#wenyl=${o.code}`)));
}

// Avant inscription : commandes ouvertes à 25 km de la position du navigateur (aperçu anonyme, sans code de commande).
// Gardé pour le bandeau des pages Discogs. Position refusée ou indisponible : rien.
function preview() {
  navigator.geolocation.getCurrentPosition(async pos => {
    const list = await rpc('orders_preview', { p_lat: +pos.coords.latitude.toFixed(2), p_lng: +pos.coords.longitude.toFixed(2) }).catch(() => null);
    if (!list) return;
    await chrome.storage.local.set({ preview: { at: Date.now(), list } });
    if (!$('signin').hidden) {
      $('preview').hidden = false;
      $('previewHead').textContent = !list.length ? t('ctaLine') : list.length === 1 ? t('nearbyOne') : t('nearbyMany', list.length);
      $('previewList').replaceChildren(...(list.length ? list.slice(0, 5).map(o => nearRow(o)) : [Object.assign(document.createElement('p'), { className: 'wy-muted', textContent: t('previewNone') })]));
    }
  }, () => {}, { timeout: 8000, maximumAge: 3600e3 });
}

// Mes commandes (résumé du service worker) ; un point rouge sur celles dont l'étape a avancé.
// Ouvrir la popup vaut lecture : la pastille de l'icône se vide.
// Archiver masque une commande tant que son étape ne change pas (elle revient si elle avance, pour ne rien rater).
async function myOrders() {
  const { myOrders: all = [], stepSeen = {}, archived = {} } = await chrome.storage.local.get(['myOrders', 'stepSeen', 'archived']);
  const unread = wasUnread;
  const list = all.filter(o => archived[o.code] !== stepSeen[o.code]);
  $('mine').hidden = !list.length;
  $('mineList').replaceChildren(...list.map(o => {
    const row = document.createElement('div');
    row.className = 'row-mine';
    const a = document.createElement('a');
    a.href = `https://www.discogs.com/#wenyl=${o.code}`; a.target = '_blank';
    a.innerHTML = '<b></b><span></span>';
    a.querySelector('b').textContent = o.seller;
    if (unread.includes(o.code)) a.querySelector('b').append(document.createElement('i'));
    a.querySelector('span').textContent = o.step;
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'archive'; x.textContent = t('archive');
    x.onclick = async () => {
      const { archived: cur = {} } = await chrome.storage.local.get('archived');
      // On ne garde que les commandes encore suivies (pas de croissance sans fin).
      const keep = Object.fromEntries(Object.entries(cur).filter(([c]) => c in stepSeen));
      await chrome.storage.local.set({ archived: { ...keep, [o.code]: stepSeen[o.code] } });
      myOrders();
    };
    row.append(a, x);
    return row;
  }));
}
$('openCart').onclick = () => chrome.tabs.create({ url: 'https://www.discogs.com/sell/cart/' });
$('edit').onclick = () => { editing = true; $('done').hidden = $('start').hidden = true; $('where').hidden = $('pay').hidden = false; };
$('signout2').onclick = () => $('signout').click();

function summary() {
  $('radiusOut').textContent = $('radius').value + ' km';
  $('whereSum').textContent = t('alertsWithin', $('radius').value, $('postcode').value || '…');
}

// Raison lisible : limite d'envoi (par adresse ou par heure), adresse invalide ; sinon message générique.
function authError(error) {
  const m = `${error?.code ?? ''} ${error?.message ?? ''}`;
  const key = /rate.?limit|429|seconds/i.test(m) || error?.status === 429 ? 'authRateLimit'
    : /invalid.*email|email.*invalid|validation_failed/i.test(m) ? 'authBadEmail' : 'genericError';
  $('authMsg').textContent = error ? t(key) : '';
  if (error) console.warn('[wenyl] auth', error.message);
}

$('send').onclick = async () => {
  const { error } = await api().auth.signInWithOtp({ email: $('email').value.trim(),
    options: { shouldCreateUser: true, data: { lang: uiLang() }, emailRedirectTo: `${WEB_URL}/auth` } });
  authError(error);
  if (!error) {
    funnel('email');
    $('authMsg').textContent = t('codeSent', $('email').value.trim());
    cooldown();
    // La fenêtre se ferme quand on va lire l'email : on garde l'adresse pour rouvrir sur le code,
    // et la page Discogs ouverte pour y revenir après le lien de l'e-mail.
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const returnTo = tab?.url?.startsWith('https://www.discogs.com/') ? tab.url : null;
    await chrome.storage.local.set({ pendingEmail: $('email').value.trim(), pendingAt: Date.now(), returnTo });
    askCode();
  }
};
// Renvoi possible après 60 s (Supabase refuse avant) ; un nouveau code annule le précédent.
function cooldown(left = 60) {
  const b = $('send');
  b.disabled = left > 0;
  b.textContent = left > 0 ? t('resendIn', String(left)) : t('resendCode');
  if (left > 0) setTimeout(() => cooldown(left - 1), 1000);
}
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
// Erreur 1 : refusé ; 2 : localisation coupée (souvent macOS → Chrome) ; 3 : délai dépassé. Repli : code postal.
$('geo').onclick = () => {
  $('geoMsg').textContent = '…';
  navigator.geolocation.getCurrentPosition(
    pos => { point = { lat: +pos.coords.latitude.toFixed(2), lng: +pos.coords.longitude.toFixed(2) }; $('geoMsg').textContent = t('geoOk'); },
    err => {
      $('geoMsg').textContent = t(err.code === 1 ? 'geoDenied' : err.code === 2 ? 'geoOff' : 'geoTimeout');
      $('postcode').focus();
      console.warn('[wenyl] geo', err.code, err.message);
    },
    { timeout: 10000, maximumAge: 600000 },
  );
};

$('save').onclick = async () => { try {
  let where = point;
  if (!where && $('postcode').value) {
    const [row] = (await rpc('locate_postcode', { p_country: $('country').value, p_postcode: $('postcode').value })) ?? [];
    if (!row) { $('whereSum').textContent = t('postcodeUnknown'); return; }
    where = { lat: +row.lat.toFixed(2), lng: +row.lng.toFixed(2) };
  }
  // Préféré par défaut : le premier moyen renseigné.
  const pref = document.querySelector('input[name=pref]:checked')?.value ?? METHODS.find(m => $('h-' + m).value.trim());
  const payment_methods = METHODS.filter(m => $('h-' + m).value.trim())
    .map(m => ({ type: m, handle: $('h-' + m).value.trim(), preferred: m === pref }));
  await rpc('upsert_profile', { p: {
    country: $('country').value, postcode: $('postcode').value.replace(/\s/g, '').toUpperCase(),
    ...(where ?? {}), radius_km: +$('radius').value, phone: $('phone').value.trim() || null,
    payment_methods, lang: uiLang(),
  } });
  editing = false;
  funnel('profile');
  done();
} catch (e) { $('whereSum').textContent = t('saveFailed'); console.warn('[wenyl] save', e.message); } };

if (onboarded) show();
else { $('signin').hidden = true; $('obNav').hidden = false; onboard(); }

// Avis beta : lus dans le tableau de suivi (web/admin).
$('fbSend').onclick = async () => {
  const body = $('fb').value.trim();
  if (!body) return;
  const where = (await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []))[0]?.url?.match(/^https:\/\/www\.discogs\.com\/[^?#]*/)?.[0];
  try {
    await rpc('send_feedback', { p_body: body, p_context: { where: 'popup', version: chrome.runtime.getManifest().version, page: where ?? null } });
    $('fb').value = '';
    $('fbMsg').textContent = t('fbThanks');
  } catch (e) {
    $('fbMsg').textContent = t(String(e?.message).includes('too_many') ? 'fbTooMany' : 'genericError');
  }
};
