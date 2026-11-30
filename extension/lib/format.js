const LOCALES = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' };

export function uiLang() {
  const l = chrome.i18n.getUILanguage().slice(0, 2);
  return LOCALES[l] ? l : 'en';
}

export function money(cents, currency, lang = uiLang()) {
  return new Intl.NumberFormat(LOCALES[lang], { style: 'currency', currency, maximumFractionDigits: cents % 100 ? 2 : 0 })
    .format(cents / 100);
}

export const t = (key, ...subs) => chrome.i18n.getMessage(key, subs.map(String));
