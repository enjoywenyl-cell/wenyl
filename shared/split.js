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
    const records = m.cart_added_at ? inCart(m.records, cartRecords) : null;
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
  return accepted.filter(m => !m.is_organiser && !(m.cart_added_at && inCart(m.records, cartRecords))).map(m => m.username);
}
