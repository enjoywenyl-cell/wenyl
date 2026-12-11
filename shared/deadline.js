// Échéance des commandes (spec 2026-12-11 §2) : clôture à une date choisie, paiement 6 h après les montants.
const H = 3600e3;
export const PAY_HOURS = 6;

// Au-delà de 48 h : la date (« ven. 18 déc. ») ; en deçà : les heures restantes, au moins 1.
export function closesLabel(closesAt, { now = Date.now(), locale = 'en-GB', timeZone } = {}) {
  const ms = new Date(closesAt).getTime() - now;
  if (ms <= 48 * H) return { hours: Math.max(1, Math.ceil(ms / H)) };
  return { date: new Date(closesAt).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone }) };
}

// Limite de paiement : 6 h après que les montants sont connus (dues_at), pas après la clôture.
export const payDeadline = duesAt => (duesAt ? new Date(new Date(duesAt).getTime() + PAY_HOURS * H) : null);

// Bornes de <input type="date"> à l'ouverture, dans le fuseau du navigateur : demain, J+7 (défaut), J+30.
export function dateBounds(now = new Date()) {
  const day = n => { const d = new Date(now); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
  return { min: day(1), def: day(7), max: day(30) };
}
