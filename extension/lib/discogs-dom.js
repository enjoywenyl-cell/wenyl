// Seul fichier qui connaît la structure des pages Discogs (relevée le 30/11/2026,
// docs/validation-lot0.md). Aucun repère textuel sauf « Joined on », voir readProfile.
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

const listingId = a => a?.getAttribute('href')?.match(/\/sell\/item\/(\d+)/)?.[1] ?? null;

export function readCart(doc) {
  return [...doc.querySelectorAll(SEL.cartBlock)].map(block => {
    const seller = block.querySelector(SEL.cartSellerLink)?.getAttribute('href')?.match(/\/seller\/([^/?#]+)/)?.[1] ?? '';
    const records = [...block.querySelectorAll(SEL.cartItemRow)].map(row => {
      const link = [...row.querySelectorAll(SEL.cartItemLink)].find(a => a.textContent.trim()) ?? row.querySelector(SEL.cartItemLink);
      const price = parseMoney(row.querySelector(SEL.cartItemPrice)?.textContent);
      return { listingId: listingId(link), title: link?.textContent.trim() ?? '', priceCents: price?.cents ?? 0, currency: price?.currency };
    }).filter(r => r.listingId);
    const shipSel = block.querySelector(SEL.cartShipping);
    const ship = parseMoney(shipSel?.selectedOptions?.[0]?.textContent ?? shipSel?.querySelector('option[selected]')?.textContent);
    const free = parseMoney(block.querySelector(SEL.cartFreeShipping)?.textContent);
    return {
      seller: decodeURIComponent(seller),
      currency: records[0]?.currency ?? ship?.currency ?? 'EUR',
      shippingCents: ship?.cents ?? null,
      thresholdCents: free?.cents ?? null,
      records: records.map(({ currency, ...r }) => r),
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

export function readProfile(doc) {
  // ponytail: « Joined on <date> » n'existe qu'en anglais ; dans une autre langue, since = null
  // et l'organisateur est refusé (message). Chercher un attribut daté si Discogs en ajoute un.
  const joined = [...doc.querySelectorAll('li')].map(li => li.textContent.trim()).find(t => /^Joined on /.test(t));
  const ts = joined ? Date.parse(joined.replace(/^Joined on /, '') + ' UTC') : NaN;
  const pct = [...doc.querySelectorAll('strong')].map(e => e.textContent.trim()).find(t => /^\d{1,3}(?:\.\d+)?%$/.test(t));
  return {
    since: Number.isNaN(ts) ? null : new Date(ts).toISOString().slice(0, 10),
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
