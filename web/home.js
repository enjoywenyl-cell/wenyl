import { ART } from './art.js';
import { STORE_URL } from './config.js';

const LANGS = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' };
const nav = navigator.language.slice(0, 2);
const lang = LANGS[nav] ? nav : 'en';
const dict = await (await fetch(`/i18n/${lang}.json`)).json();
const t = k => dict[k] ?? k;
const eur = c => new Intl.NumberFormat(LANGS[lang], { style: 'currency', currency: 'EUR', maximumFractionDigits: c % 100 ? 2 : 0 }).format(c / 100);
document.documentElement.lang = lang;
document.title = `Wenyl · ${t('h_title')}`;

const cta = STORE_URL
  ? `<a class="btn-main" href="${STORE_URL}" target="_blank" rel="noopener">${t('h_cta')}</a>`
  : `<span class="btn-main off">${t('h_soon')}</span>`;
const list = (p, n) => Array.from({ length: n }, (_, i) => t(p + (i + 1)));

// Exemple chiffré : 18 € de port, 4 disques, partagé au nombre de disques.
const ex = `<div class="card ex"><span class="kicker">${t('h_exTitle')}</span>
  <div class="ex-row"><span>${t('h_exAlone')}</span><s>${eur(1800)}</s></div>
  <div class="ex-row"><span>${t('h_exGroup')}</span><b class="good">${eur(450)}</b></div>
  <span class="muted">${t('h_exNote')}</span></div>`;

const w = (cls, inner, id = '') => `<section class="band ${cls}"${id ? ` id="${id}"` : ''}><div class="wrap">${inner}</div></section>`;
document.getElementById('home').innerHTML = `
  <header class="band nav"><div class="wrap row-b"><a class="brand" href="/"><img src="/store/icon.png" alt="">Wenyl</a>
    <nav><a href="#how">${t('h_howTitle')}</a><a href="#trust">${t('h_trustTitle')}</a><a href="#faq">${t('h_faqTitle')}</a></nav></div></header>
  ${w('hero', `<div class="hero-txt"><span class="pill">Discogs × ${t('h_pill')}</span><h1>${t('h_title')}</h1><p class="lead">${t('h_lead')}</p>
      ${cta}<span class="note">${t('h_ctaNote')}</span></div><div class="hero-vis">${ART.hero}${ex}</div>`)}
  ${w('how', `<h2>${t('h_howTitle')}</h2><div class="cols3">
    ${[1, 2, 3].map(i => `<div class="tile"><div class="num">${i}</div>${ART['s' + i]}<b>${t('h_step' + i)}</b><span class="muted">${t('h_step' + i + 'd')}</span></div>`).join('')}
  </div>`, 'how')}
  ${w('trust', `<h2>${t('h_trustTitle')}</h2><div class="cols3">
    ${list('h_trust', 6).map(x => { const [h, d] = x.split('|'); return `<div class="tile"><span class="ok">✓</span><b>${h}</b><span class="muted">${d}</span></div>`; }).join('')}
  </div>`, 'trust')}
  ${w('faq', `<h2>${t('h_faqTitle')}</h2><div class="faq-list">
    ${list('h_faq', 5).map(x => { const [q, a] = x.split('|'); return `<details><summary>${q}</summary><p>${a}</p></details>`; }).join('')}
  </div>`, 'faq')}
  ${w('final', `<h2>${t('h_title')}</h2>${cta}<a href="mailto:enjoy.wenyl@gmail.com">enjoy.wenyl@gmail.com</a>`)}
  <footer class="band foot"><div class="wrap row-b"><span>${t('notAffiliated')}</span><a href="/privacy/">${t('h_privacy')}</a></div></footer>`;
