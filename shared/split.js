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

export function estimateShare({ shippingCents, totalRecords, myRecords }) {
  if (!totalRecords) return 0;
  return Math.round((shippingCents * myRecords) / totalRecords);
}
