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
const platter = `<div class="disc"><div class="flip">${face('a', 'var(--hot)', t('h_roleA'))}${face('b', '#1660D8', t('h_roleB'))}</div></div>
  <svg class="arm" viewBox="0 0 120 300" aria-hidden="true"><circle cx="90" cy="30" r="22" fill="#CFC8BB" stroke="var(--ink)" stroke-width="2"/>
    <path d="M90 30L84 210L40 262" fill="none" stroke="var(--ink)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="22" y="252" width="28" height="17" rx="2" transform="rotate(-50 36 260)" fill="var(--ink)"/><circle cx="90" cy="30" r="7" fill="var(--ink)"/></svg>`;

// Annotations autour du disque : chaque fonctionnalité pointe vers le disque par un trait (repère 1200×640, disque au centre).
const W = 1200, H = 640, CX = 600, CY = 320, R = 236;
const SLOTS = { L1: [24, 70], L2: [24, 270], L3: [24, 470], R1: [896, 70], R2: [896, 270], R3: [896, 470] };
const BOX_W = 280;
const SL = ['L1', 'R1', 'L2', 'R2', 'L3', 'R3'];
const notes = Object.fromEntries(['a', 'b'].map(side => [side, list('h_' + side, 6).map((x, k) => {
  const [h, d] = x.split('|'); return { no: side.toUpperCase() + (k + 1), h, d, slot: SL[k] };
})]));
const callouts = side => notes[side].map((n, i) => {
  const [x, y] = SLOTS[n.slot], left = n.slot[0] === 'L';
  const ax = left ? x + BOX_W + 8 : x - 8, ay = y + 22;            // accroche côté boîte
  const ang = Math.atan2(ay - CY, ax - CX), r = R * (0.55 + 0.12 * (i % 3));
  const px = CX + r * Math.cos(ang), py = CY + r * Math.sin(ang);   // point sur le disque
  const ex = left ? ax + 40 : ax - 40;
  return { n, i, x, y, d: `M${px.toFixed(0)} ${py.toFixed(0)}L${ex} ${ay}L${ax} ${ay}`, px, py };
});
const deckHtml = side => {
  const cs = callouts(side);
  return `<svg class="lines" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${cs.map(c =>
      `<path d="${c.d}" pathLength="1" style="--i:${c.i}"/><circle cx="${c.px.toFixed(0)}" cy="${c.py.toFixed(0)}" r="6" style="--i:${c.i}"/>`).join('')}</svg>
    <ol class="callouts">${cs.map(c => `<li style="--i:${c.i};left:${(c.x / W) * 100}%;top:${(c.y / H) * 100}%;width:${(BOX_W / W) * 100}%">
      <span class="no">${c.n.no}</span><b>${c.n.h}</b><span>${c.n.d}</span></li>`).join('')}</ol>`;
};

const strip = list('h_strip', 3).join(' <i>●</i> ');

document.getElementById('home').innerHTML = `
  <header class="topbar"><a href="/" class="mark">WENYL</a><span class="cat" id="np">CAT. WNL-001</span>
    <nav><a href="#deck" data-side="a">${t('h_sideA')} · ${t('h_roleA')}</a><a href="#deck" data-side="b">${t('h_sideB')} · ${t('h_roleB')}</a><a href="#notes">${t('h_notes')}</a></nav></header>
  <div class="strip" aria-hidden="true"><div>${strip} <i>●</i> ${strip} <i>●</i> ${strip} <i>●</i> ${strip}</div></div>
  <section class="hero2"><h1>${t('h_title')}</h1><div><p class="lead">${t('h_lead')}</p>${cta}<span class="note">${t('h_ctaNote')}</span></div></section>
  <section class="deck" id="deck" data-side="a">
    <div class="deck-head"><h2 class="ttl"></h2>
      <div class="sides" role="tablist"><button role="tab" data-side="a">${t('h_sideA')} · ${t('h_roleA')}</button><button role="tab" data-side="b">${t('h_sideB')} · ${t('h_roleB')}</button></div></div>
    <div class="board"><div class="center">${platter}</div><div class="anno"></div></div>
    <p class="hint">${t('h_hint')}</p>
  </section>
  <section class="side ex-band">${receipt}</section>
  <section class="side" id="notes"><h2><em>${t('h_notes')}</em>${t('h_faqTitle')}</h2>
    <div class="notes">${list('h_faq', 5).map(x => { const [q, a] = x.split('|'); return `<details><summary>${q}</summary><p>${a}</p></details>`; }).join('')}</div></section>
  <footer class="end"><span class="big">WENYL</span><div>${cta}<a href="mailto:enjoy.wenyl@gmail.com">enjoy.wenyl@gmail.com</a><a href="/privacy/">${t('h_privacy')}</a><a href="/terms/">${t('h_terms')}</a></div>
    <small>${t('notAffiliated')}</small></footer>`;

// Retourner le disque : le bras se lève, le disque pivote, puis les annotations de la nouvelle face se dessinent.
const deck = document.getElementById('deck');
const anno = deck.querySelector('.anno'), ttl = deck.querySelector('.ttl'), np = document.getElementById('np');
const show = side => {
  anno.innerHTML = deckHtml(side);
  ttl.innerHTML = `<em>${t(side === 'a' ? 'h_sideA' : 'h_sideB')} · ${t(side === 'a' ? 'h_roleA' : 'h_roleB')}</em>${t(side === 'a' ? 'h_titleA' : 'h_titleB')}`;
  np.textContent = `▶ ${t('h_nowPlaying')} · ${t(side === 'a' ? 'h_sideA' : 'h_sideB')} — ${t(side === 'a' ? 'h_roleA' : 'h_roleB')}`;
  requestAnimationFrame(() => requestAnimationFrame(() => anno.classList.add('in')));
};
const setSide = (side, scroll) => {
  deck.querySelectorAll('.sides button').forEach(b => b.setAttribute('aria-selected', b.dataset.side === side));
  if (scroll) deck.scrollIntoView({ behavior: 'smooth' });
  if (deck.dataset.side === side && anno.innerHTML) return;
  const first = !anno.innerHTML;
  anno.classList.remove('in');
  deck.dataset.side = side;
  if (first) return show(side);
  deck.classList.add('lift');
  setTimeout(() => show(side), 1100);
  setTimeout(() => deck.classList.remove('lift'), 1200);
};
setSide('a');
document.querySelectorAll('[data-side]').forEach(el => {
  if (el === deck) return;
  el.addEventListener('click', e => { e.preventDefault(); setSide(el.dataset.side, el.tagName === 'A'); });
});
deck.querySelector('.disc').addEventListener('click', () => setSide(deck.dataset.side === 'a' ? 'b' : 'a'));
