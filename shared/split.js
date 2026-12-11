// Montants en centimes entiers. Port au prorata du nombre de disques,
// taxes au prorata de la valeur des disques. Les centimes d'arrondi vont à
// l'organisateur, qui paie la commande au vendeur de toute façon.

export function shares({ shippingCents, taxCents = 0, members }) {
  const totalRecords = members.reduce((n, m) => n + m.records.length, 0);
  if (totalRecords === 0) return [];
  const goodsOf = m => m.records.reduce((s, r) => s + r.priceCents, 0);
  const totalGoods = members.reduce((s, m) => s + goodsOf(m), 0);

  const out = members.map(m => {
    const goods = goodsOf(m);
    return {
      id: m.id,
      records: m.records.length,
      goods,
      ship: Math.floor((shippingCents * m.records.length) / totalRecords),
      tax: totalGoods ? Math.floor((taxCents * goods) / totalGoods) : 0,
    };
  });

  const orgIndex = Math.max(0, members.findIndex(m => m.organiser));
  out[orgIndex].ship += shippingCents - out.reduce((s, x) => s + x.ship, 0);
  out[orgIndex].tax += taxCents - out.reduce((s, x) => s + x.tax, 0);
  for (const x of out) x.total = x.goods + x.ship + x.tax;
  return out;
}

export function freeShippingLeft({ goodsCents, thresholdCents }) {
  if (thresholdCents == null) return null;
  return Math.max(0, thresholdCents - goodsCents);
}

// Disques comptés : sans les ajouts en attente de l'organisateur.
export const confirmed = recs => (recs ?? []).filter(r => !r.pending);

// Disques relus dans le panier Discogs (prix du panier, jamais ceux déclarés). null si l'un manque.
export function inCart(records, cartRecords) {
  const byId = new Map(cartRecords.map(r => [String(r.listingId), r]));
  const out = records.map(r => byId.get(String(r.listing_id)));
  return out.every(Boolean) ? out : null;
}

// Membres pour shares() à la clôture, depuis le panier lu au clic. null = panier pas encore complet.
// L'organisateur prend tous les disques du vendeur qui n'appartiennent à aucun autre membre accepté.
export function closeMembers(accepted, cartRecords) {
  const members = [];
  for (const m of accepted.filter(m => !m.is_organiser)) {
    const records = m.cart_added_at ? inCart(confirmed(m.records), cartRecords) : null;
    if (!records) return null;
    members.push({ id: m.id, records });
  }
  const org = accepted.find(m => m.is_organiser);
  if (!org) return null;
  const taken = new Set(members.flatMap(m => m.records.map(r => String(r.listingId))));
  return [{ id: org.id, organiser: true, records: cartRecords.filter(r => !taken.has(String(r.listingId))) }, ...members];
}

// Membres acceptés dont les disques ne sont pas (tous) dans le panier : leurs pseudos, pour le dire à l'organisateur.
export function missingMembers(accepted, cartRecords) {
  return accepted.filter(m => !m.is_organiser && !(m.cart_added_at && inCart(confirmed(m.records), cartRecords))).map(m => m.username);
}

// Port qu'un membre aurait payé seul chez ce vendeur (centimes), pour afficher son économie.
// Deux relevés réels du panier de l'organisateur : à l'ouverture (ses disques seuls) et à la clôture (tout le colis).
// On en tire port ≈ ouverture + k × (disques − disques à l'ouverture), k = coût d'un disque de plus.
// ponytail: estimation linéaire (juste pour les barèmes « 1er disque + chaque disque en plus », approchée au poids) ;
// si la clôture ne montre aucun surcoût (port offert, forfait), on garde le port de l'ouverture.
export function soloShip({ openShipCents, openRecords, shippingCents, totalRecords, records, goodsCents, thresholdCents }) {
  if (openShipCents == null || !openRecords) return null;
  if (thresholdCents != null && goodsCents >= thresholdCents) return 0;
  const k = totalRecords > openRecords && shippingCents > openShipCents
    ? (shippingCents - openShipCents) / (totalRecords - openRecords) : 0;
  return Math.max(0, Math.round(openShipCents + k * (records - openRecords)));
}

// Port par tête si le port de l'ouverture était partagé à n (jauge d'incitation, spec parcours §5).
// ponytail: ignore le supplément par disque (sous-estime un peu à 4) ; affiner avec soloShip si l'écart se voit.
export const perHead = (shipCents, n) => Math.round(shipCents / Math.max(1, n));
