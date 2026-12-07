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

// Ticket de caisse : 18 € de port, 4 disques, partagé au nombre de disques.
const receipt = `<div class="receipt"><span>${t('h_exTitle')}</span><hr>
  <p><span>${t('h_exAlone')}</span><s>${eur(1800)}</s></p>
  <p><span>${t('h_exGroup')}</span><b>${eur(450)}</b></p><hr><small>${t('h_exNote')}</small></div>`;

// Disque qui sort de sa pochette (SVG dessiné à la main, pas de banque d'images).
const grooves = Array.from({ length: 9 }, (_, i) => `<circle cx="300" cy="200" r="${170 - i * 12}" fill="none" stroke="#2A2A2A" stroke-width="1"/>`).join('');
// Le disque sort de la pochette, le bras se pose, le disque tourne (CSS). Tout en SVG.
const sleeve = `<svg class="sleeve" viewBox="0 0 560 400" aria-hidden="true">
  <g class="slide"><g class="spin">
    <circle cx="300" cy="200" r="182" fill="#111"/>${grooves}
    <path d="M300 40A160 160 0 0 1 438 120" fill="none" stroke="#fff" stroke-opacity=".10" stroke-width="18"/>
    <circle cx="300" cy="200" r="56" fill="var(--hot)"/>
    <text x="300" y="196" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="11" fill="#111" letter-spacing="2">WENYL</text>
    <text x="300" y="212" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="9" fill="#111">WNL-001 · 33⅓</text>
    <circle cx="300" cy="200" r="4" fill="var(--paper)"/></g></g>
  <rect x="10" y="18" width="364" height="364" fill="var(--ink)"/>
  <text x="34" y="300" font-family="Helvetica Neue,Arial,sans-serif" font-weight="800" font-size="92" fill="var(--paper)" letter-spacing="-4">1 PORT</text>
  <text x="34" y="356" font-family="Georgia,serif" font-style="italic" font-size="44" fill="var(--hot)">${t('h_sleeve')}</text>
  <text x="34" y="54" font-family="ui-monospace,Menlo,monospace" font-size="12" fill="var(--paper)" letter-spacing="2">SIDE A · SIDE B</text>
  <g class="arm"><circle cx="528" cy="44" r="20" fill="#CFC8BB" stroke="var(--ink)" stroke-width="2"/>
    <path d="M528 44L520 200L452 262" fill="none" stroke="var(--ink)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="436" y="254" width="26" height="16" rx="2" transform="rotate(-42 449 262)" fill="var(--ink)"/>
    <circle cx="528" cy="44" r="6" fill="var(--ink)"/></g></svg>`;

const track = (n, h, d) => `<li data-no="${n}" data-tt="${h}"><span class="no">${n}<i class="eq"><b></b><b></b><b></b></i></span><span class="tt">${h}</span><span class="dd">${d}</span></li>`;
const strip = list('h_strip', 3).join(' <i>●</i> ');

document.getElementById('home').innerHTML = `
  <header class="topbar"><a href="/" class="mark">WENYL</a><span class="cat" id="np">CAT. WNL-001</span>
    <nav><a href="#a">${t('h_sideA')}</a><a href="#b">${t('h_sideB')}</a><a href="#notes">${t('h_notes')}</a></nav></header>
  <section class="hero">
    <div><h1>${t('h_title')}</h1><p class="lead">${t('h_lead')}</p>${cta}<span class="note">${t('h_ctaNote')}</span></div>
    <div class="art">${sleeve}${receipt}</div></section>
  <div class="strip" aria-hidden="true"><div>${strip} <i>●</i> ${strip} <i>●</i> ${strip} <i>●</i> ${strip}</div></div>
  <section class="side" id="a"><h2><em>${t('h_sideA')}</em>${t('h_howTitle')}</h2>
    <ol class="tracks">${[1, 2, 3].map(i => track('A' + i, t('h_step' + i), t('h_step' + i + 'd'))).join('')}</ol></section>
  <section class="side dark" id="b"><h2><em>${t('h_sideB')}</em>${t('h_trustTitle')}</h2>
    <ol class="tracks">${list('h_trust', 6).map((x, i) => { const [h, d] = x.split('|'); return track('B' + (i + 1), h, d); }).join('')}</ol></section>
  <section class="side" id="notes"><h2><em>${t('h_notes')}</em>${t('h_faqTitle')}</h2>
    <div class="notes">${list('h_faq', 5).map(x => { const [q, a] = x.split('|'); return `<details><summary>${q}</summary><p>${a}</p></details>`; }).join('')}</div></section>
  <footer class="end"><span class="big">WENYL</span><div>${cta}<a href="mailto:enjoy.wenyl@gmail.com">enjoy.wenyl@gmail.com</a><a href="/privacy/">${t('h_privacy')}</a></div>
    <small>${t('notAffiliated')}</small></footer>`;

// « En lecture » : la piste au milieu de l'écran s'allume et s'affiche dans la barre du haut.
const np = document.getElementById('np');
const io = new IntersectionObserver(es => es.forEach(e => {
  e.target.classList.toggle('on', e.isIntersecting);
  if (e.isIntersecting) np.textContent = `▶ ${t('h_nowPlaying')} · ${e.target.dataset.no} — ${e.target.dataset.tt}`;
}), { rootMargin: '-45% 0px -45% 0px' });
document.querySelectorAll('.tracks li').forEach(li => io.observe(li));
