// Seul fichier qui connaît la structure des pages Discogs (relevée le 30/11/2026,
// docs/validation-lot0.md). Seul repère textuel : la date d’inscription, lue dans toutes les langues (parseJoined).
export const SEL = {
  cartBlock: 'div.order_container[id^="cart-order-"]',
  cartSellerLink: '.user_thumbnail_with_username a[href*="/seller/"]',
  cartItemRow: 'tr.order_row',
  cartItemLink: 'a[href*="/sell/item/"]',
  cartItemPrice: 'td.price',
  cartShipping: 'select.shipping_method',
  cartFreeShipping: '.order_free_shipping',
  profileSellerFeedback: 'a[href*="/sell/seller_feedback/"]',
  profileBuyerFeedback: 'a[href*="/sell/buyer_feedback/"]',
  sellerForSale: 'li.menu-item.current .link_text', // « 91,163 For Sale » (relevé le 01/12/2026)
};

const SYMBOLS = { '€': 'EUR', '£': 'GBP', 'CA$': 'CAD', 'A$': 'AUD', 'MX$': 'MXN', '$': 'USD', '¥': 'JPY', 'CHF': 'CHF' };

// Montant d'un texte Discogs (« €24.00 EUR », « $1,234.50 », « 24,00 € »). Prend le dernier montant du texte.
export function parseMoney(text) {
  if (!text) return null;
  const s = text.replace(/\s+/g, ' ').trim();
  const code = s.match(/\b(EUR|GBP|USD|JPY|CHF|CAD|AUD|MXN)\b/)?.[1];
  const sym = Object.keys(SYMBOLS).find(k => s.includes(k));
  const nums = s.match(/\d[\d.,]*/g);
  if (!nums || !(code || sym)) return null;
  const n = nums[nums.length - 1];
  const m = n.match(/^(.*)[.,](\d{2})$/);
  const units = (m ? m[1] : n).replace(/[.,]/g, '');
  const cents = Number(units) * 100 + (m ? Number(m[2]) : 0);
  return Number.isFinite(cents) ? { cents, currency: code ?? SYMBOLS[sym] } : null;
}

export const listingId = a => a?.getAttribute('href')?.match(/\/(?:sell|shop)\/item\/(\d+)/)?.[1] ?? null;
// Pseudo du vendeur d'un lien /seller/<v>/… (absolu ou relatif, préfixe de langue compris).
export const sellerOf = a => { const m = a?.getAttribute('href')?.match(/\/seller\/([^/?#]+)/); return m ? decodeURIComponent(m[1]) : null; };

// Annonces d'une page de liste (relevé du 08/12/2026) : tableau historique (boutique, wantlist chez un vendeur,
// annonces d'un disque) ou cartes (wantlist et recherche du marketplace). anchor = où poser le bouton Wenyl.
export function readListings(doc) {
  const rows = [...doc.querySelectorAll('tr.shortcut_navigable')].map(row => {
    const title = row.querySelector('a.item_description_title');
    const p = row.querySelector('td.item_price span.price, span.price[data-pricevalue]');
    const v = p?.getAttribute('data-pricevalue');
    const price = v && p.getAttribute('data-currency')
      ? { cents: Math.round(Number(v.replace(/,/g, '')) * 100), currency: p.getAttribute('data-currency') }
      : parseMoney(p?.textContent);
    return { listingId: listingId(title), seller: sellerOf(row.querySelector('td.seller_info a[href*="/seller/"]')),
      title: title?.textContent.trim() ?? '', priceCents: price?.cents ?? 0, currency: price?.currency ?? null,
      anchor: row.querySelector('td.item_add_to_cart') };
  });
  const cards = [...doc.querySelectorAll('[data-test="list-item-desktop"]')].map(card => {
    const title = [...card.querySelectorAll('a[href*="/shop/item/"], a[href*="/sell/item/"]')].find(a => a.textContent.trim());
    const price = parseMoney([...card.querySelectorAll('span')].find(s => !s.children.length && parseMoney(s.textContent))?.textContent);
    return { listingId: listingId(title), seller: sellerOf(card.querySelector('a[href*="/seller/"][href$="/profile"]')),
      title: title?.textContent.trim() ?? '', priceCents: price?.cents ?? 0, currency: price?.currency ?? null,
      anchor: card.querySelector('a[href*="/sell/cart/?add="]')?.parentElement ?? null };
  });
  return [...rows, ...cards].filter(l => l.listingId && l.seller && l.anchor);
}

// Page d'une annonce (/sell/item/<id> ou /shop/item/<id>). null ailleurs.
export function readItemPage(doc, path) {
  const id = path.match(/\/(?:sell|shop)\/item\/(\d+)/)?.[1];
  if (!id) return null;
  const add = doc.querySelector(`a[href*="/sell/cart/?add=${id}"]`) ?? doc.querySelector('a[href*="/sell/cart/?add="]');
  const seller = sellerOf(doc.querySelector('a[href*="/seller/"][href$="/profile"]'));
  const price = parseMoney(doc.querySelector('h2.hifi-heading')?.textContent);
  if (!add || !seller) return null;
  return { listingId: id, seller, title: doc.querySelector('h1')?.textContent.trim() ?? id,
    priceCents: price?.cents ?? 0, currency: price?.currency ?? null, anchor: add.parentElement };
}

export function readCart(doc) {
  return [...doc.querySelectorAll(SEL.cartBlock)].map(block => {
    const seller = block.querySelector(SEL.cartSellerLink)?.getAttribute('href')?.match(/\/seller\/([^/?#]+)/)?.[1] ?? '';
    const records = [...block.querySelectorAll(SEL.cartItemRow)].map(row => {
      const link = [...row.querySelectorAll(SEL.cartItemLink)].find(a => a.textContent.trim()) ?? row.querySelector(SEL.cartItemLink);
      const price = parseMoney(row.querySelector(SEL.cartItemPrice)?.textContent);
      return { listingId: listingId(link), title: link?.textContent.trim() ?? '', priceCents: price?.cents ?? 0, currency: price?.currency, row };
    }).filter(r => r.listingId);
    const shipSel = block.querySelector(SEL.cartShipping);
    const ship = parseMoney(shipSel?.selectedOptions?.[0]?.textContent ?? shipSel?.querySelector('option[selected]')?.textContent);
    const free = parseMoney(block.querySelector(SEL.cartFreeShipping)?.textContent);
    return {
      seller: decodeURIComponent(seller),
      currency: records[0]?.currency ?? ship?.currency ?? 'EUR',
      shippingCents: ship?.cents ?? null,
      thresholdCents: free?.cents ?? null,
      records: records.map(({ currency, row, ...r }) => r),
      rows: new Map(records.map(r => [String(r.listingId), r.row])),
      block,
    };
  }).filter(b => b.seller);
}

// Le pseudo n'est pas dans le DOM de l'en-tête mais dans le dataLayer (script inline).
export function readMe(doc) {
  for (const s of doc.querySelectorAll('script:not([src])')) {
    const m = s.textContent.match(/"username"\s*:\s*"([^"]+)"/);
    if (m) return m[1];
  }
  return null;
}

const count = el => (el ? Number(el.textContent.replace(/[^\d]/g, '')) || 0 : 0);

// Discogs préfixe ses URL par la langue du compte (/fr/sell/cart, /de/user/…).
export const isCartPath = path => /^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?sell\/cart(?:\/|$)/i.test(path);

// Noms de mois des langues de Discogs (formes simple et « 6 décembre » / « 6 декабря »), pour lire la date d'inscription.
const MONTHS = new Map();
for (const loc of ['en', 'fr', 'de', 'es', 'it', 'pt', 'nl', 'pl', 'sv', 'ru']) {
  for (let m = 0; m < 12; m++) {
    const d = Date.UTC(2000, m, 15);
    for (const o of [{ month: 'long' }, { month: 'short' }, { day: 'numeric', month: 'long' }, { day: 'numeric', month: 'short' }]) {
      const part = new Intl.DateTimeFormat(loc, { ...o, timeZone: 'UTC' }).formatToParts(d).find(x => x.type === 'month');
      if (part) MONTHS.set(part.value.toLowerCase().replace(/\.$/, ''), m);
    }
  }
}

// « Joined on September 8, 2018 », « Inscrit(e) le 6 décembre 2026 », « 2026年12月6日 » → 'AAAA-MM-JJ' ou null.
export function parseJoined(text) {
  const s = String(text ?? '').toLowerCase();
  const cjk = s.match(/(\d{4})\s*[年년]\s*(\d{1,2})\s*[月월]\s*(\d{1,2})/);
  let y, m, d;
  if (cjk) [y, m, d] = [+cjk[1], +cjk[2] - 1, +cjk[3]];
  else {
    const year = s.match(/\b(19|20)\d{2}\b/);
    m = s.match(/\p{L}+/gu)?.map(w => MONTHS.get(w)).find(v => v !== undefined);
    d = Number(s.replace(year?.[0] ?? '', ' ').match(/\b\d{1,2}\b/)?.[0]);
    y = year && +year[0];
  }
  if (!y || m === undefined || !d) return null;
  return new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
}

export function readProfile(doc) {
  const bio = [...doc.querySelectorAll('ul.profile_bio li')];
  const since = (bio.length ? bio : [...doc.querySelectorAll('li')]).map(li => parseJoined(li.textContent)).find(Boolean) ?? null;
  const pct = [...doc.querySelectorAll('strong')].map(e => e.textContent.trim()).find(t => /^\d{1,3}(?:\.\d+)?%$/.test(t));
  return {
    since,
    ratingCount: count(doc.querySelector(SEL.profileSellerFeedback)) + count(doc.querySelector(SEL.profileBuyerFeedback)),
    rating: pct ? Number(pct.replace('%', '')) : null,
  };
}

// Page /seller/<nom>/profile : nombre d'annonces en vente et d'avis vendeur.
export function readSellerStats(doc) {
  const n = el => (el ? Number(el.textContent.replace(/[^\d]/g, '')) : null);
  const pct = (doc.querySelector('.profile_username strong')?.textContent ?? '').match(/(\d{1,3}(?:\.\d+)?)%/);
  return { itemsForSale: n(doc.querySelector(SEL.sellerForSale)), sellerRatings: n(doc.querySelector(SEL.profileSellerFeedback)),
    sellerPct: pct ? Number(pct[1]) : null };
}

// Page /seller/<nom>/mywants : nombre d'annonces de la wantlist chez ce vendeur (« 1 – 25 of 33 », sinon les lignes).
export function readWantCount(doc) {
  const total = doc.querySelector('.pagination_total')?.textContent.match(/(\d[\d,.\s]*)\s*$/)?.[1];
  return total ? Number(total.replace(/\D/g, '')) : doc.querySelectorAll('tr.shortcut_navigable').length;
}
