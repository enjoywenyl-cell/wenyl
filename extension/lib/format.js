import { closesLabel } from '../shared/deadline.js';
const LOCALES = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' };

// Langue choisie dans l'accueil (chrome.storage) ; sinon celle du navigateur via chrome.i18n.
const { lang: chosen } = await chrome.storage.local.get('lang');
const dict = LOCALES[chosen]
  ? await (await fetch(chrome.runtime.getURL(`_locales/${chosen}/messages.json`))).json()
  : null;

export function uiLang() {
  if (dict) return chosen;
  const l = chrome.i18n.getUILanguage().slice(0, 2);
  return LOCALES[l] ? l : 'en';
}

export function money(cents, currency, lang = uiLang()) {
  return new Intl.NumberFormat(LOCALES[lang], { style: 'currency', currency, maximumFractionDigits: cents % 100 ? 2 : 0 })
    .format(cents / 100);
}

// Même résultat que chrome.i18n.getMessage : $NOM$ → contenu du placeholder ($1…) → valeur.
function fromDict(key, subs) {
  const e = dict[key];
  if (!e) return '';
  let m = e.message;
  for (const [name, { content }] of Object.entries(e.placeholders ?? {})) m = m.replaceAll(`$${name.toUpperCase()}$`, content);
  return m.replace(/\$(\d)/g, (_, i) => subs[i - 1] ?? '');
}

export const t = (key, ...subs) => dict ? fromDict(key, subs.map(String)) : chrome.i18n.getMessage(key, subs.map(String));

// « Clôture le ven. 18 déc. » ou, à moins de 48 h, « Clôture dans 14 h ».
export function closesText(closesAt) {
  if (!closesAt) return '';
  const l = closesLabel(closesAt, { locale: LOCALES[uiLang()] });
  return l.hours != null ? t('closesIn', l.hours) : t('closesOn', l.date);
}
