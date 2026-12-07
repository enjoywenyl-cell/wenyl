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

// Disque vu de dessus, deux faces : A = comment ça marche, B = pourquoi tu peux y aller. Clic = il se retourne.
const grooves = Array.from({ length: 14 }, (_, i) => `<circle cx="200" cy="200" r="${188 - i * 9}" fill="none" stroke="#262626" stroke-width="1"/>`).join('');
const face = (side, color, title) => `<svg class="face ${side}" viewBox="0 0 400 400" aria-hidden="true"><g class="spin">
  <circle cx="200" cy="200" r="198" fill="#0E0E0E"/>${grooves}
  <path d="M200 30A170 170 0 0 1 347 115" fill="none" stroke="#fff" stroke-opacity=".09" stroke-width="22"/>
  <path d="M200 370A170 170 0 0 1 53 285" fill="none" stroke="#fff" stroke-opacity=".05" stroke-width="22"/>
  <circle cx="200" cy="200" r="74" fill="${color}"/>
  <text x="200" y="168" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="10" letter-spacing="3" fill="#111">WENYL · WNL-001</text>
  <text x="200" y="222" text-anchor="middle" font-family="Helvetica Neue,Arial,sans-serif" font-weight="900" font-size="58" fill="#111">${side.toUpperCase()}</text>
  <text x="200" y="246" text-anchor="middle" font-family="Georgia,serif" font-style="italic" font-size="12" fill="#111">${title}</text>
  <circle cx="200" cy="200" r="5" fill="var(--paper)"/></g></svg>`;
const platter = `<div class="platter"><div class="disc"><div class="flip">
    ${face('a', 'var(--hot)', t('h_howTitle'))}${face('b', '#1660D8', t('h_trustTitle'))}</div></div>
  <svg class="arm" viewBox="0 0 120 300" aria-hidden="true"><circle cx="90" cy="30" r="22" fill="#CFC8BB" stroke="var(--ink)" stroke-width="2"/>
    <path d="M90 30L84 210L40 262" fill="none" stroke="var(--ink)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="22" y="252" width="28" height="17" rx="2" transform="rotate(-50 36 260)" fill="var(--ink)"/><circle cx="90" cy="30" r="7" fill="var(--ink)"/></svg>
  <div class="sides" role="tablist"><button role="tab" data-side="a">${t('h_sideA')}</button><button role="tab" data-side="b">${t('h_sideB')}</button></div></div>`;

const track = (n, h, d) => `<li data-no="${n}" data-tt="${h}"><span class="no">${n}<i class="eq"><b></b><b></b><b></b></i></span><span class="tt">${h}</span><span class="dd">${d}</span></li>`;
const strip = list('h_strip', 3).join(' <i>●</i> ');

document.getElementById('home').innerHTML = `
  <header class="topbar"><a href="/" class="mark">WENYL</a><span class="cat" id="np">CAT. WNL-001</span>
    <nav><a href="#tracks" data-side="a">${t('h_sideA')}</a><a href="#tracks" data-side="b">${t('h_sideB')}</a><a href="#notes">${t('h_notes')}</a></nav></header>
  <div class="strip" aria-hidden="true"><div>${strip} <i>●</i> ${strip} <i>●</i> ${strip} <i>●</i> ${strip}</div></div>
  <div class="stage" data-side="a">
    <div class="col">
      <section class="hero"><h1>${t('h_title')}</h1><p class="lead">${t('h_lead')}</p>${cta}<span class="note">${t('h_ctaNote')}</span>${receipt}</section>
      <section class="tl" id="tracks">
        <div class="list a"><h2><em>${t('h_sideA')}</em>${t('h_howTitle')}</h2>
          <ol class="tracks">${[1, 2, 3].map(i => track('A' + i, t('h_step' + i), t('h_step' + i + 'd'))).join('')}</ol>
          <button class="turn" data-side="b">${t('h_turn')} ${t('h_sideB')} ↻</button></div>
        <div class="list b"><h2><em>${t('h_sideB')}</em>${t('h_trustTitle')}</h2>
          <ol class="tracks">${list('h_trust', 6).map((x, i) => { const [h, d] = x.split('|'); return track('B' + (i + 1), h, d); }).join('')}</ol>
          <button class="turn" data-side="a">${t('h_turn')} ${t('h_sideA')} ↻</button></div>
      </section></div>
    ${platter}</div>
  <section class="side" id="notes"><h2><em>${t('h_notes')}</em>${t('h_faqTitle')}</h2>
    <div class="notes">${list('h_faq', 5).map(x => { const [q, a] = x.split('|'); return `<details><summary>${q}</summary><p>${a}</p></details>`; }).join('')}</div></section>
  <footer class="end"><span class="big">WENYL</span><div>${cta}<a href="mailto:enjoy.wenyl@gmail.com">enjoy.wenyl@gmail.com</a><a href="/privacy/">${t('h_privacy')}</a></div>
    <small>${t('notAffiliated')}</small></footer>`;

// Retourner le disque : le bras se lève, le disque pivote, la liste change de face.
const stage = document.querySelector('.stage');
const sideBtns = document.querySelectorAll('.sides button');
const setSide = (side, scroll) => {
  sideBtns.forEach(b => b.setAttribute('aria-selected', b.dataset.side === side));
  if (stage.dataset.side === side) return;
  stage.classList.add('lift');
  stage.dataset.side = side;
  setTimeout(() => stage.classList.remove('lift'), 1100);
  if (scroll) document.getElementById('tracks').scrollIntoView({ behavior: 'smooth' });
};
setSide('a');
document.querySelectorAll('[data-side]').forEach(el => {
  if (el === stage) return;
  el.addEventListener('click', e => { e.preventDefault(); setSide(el.dataset.side, el.tagName === 'A' || el.classList.contains('turn')); });
});
document.querySelector('.disc').addEventListener('click', () => setSide(stage.dataset.side === 'a' ? 'b' : 'a'));

// « En lecture » : la piste au milieu de l'écran s'allume et s'affiche dans la barre du haut.
const np = document.getElementById('np');
const io = new IntersectionObserver(es => es.forEach(e => {
  e.target.classList.toggle('on', e.isIntersecting);
  if (e.isIntersecting) np.textContent = `▶ ${t('h_nowPlaying')} · ${e.target.dataset.no} — ${e.target.dataset.tt}`;
}), { rootMargin: '-45% 0px -45% 0px' });
document.querySelectorAll('.tracks li').forEach(li => io.observe(li));
