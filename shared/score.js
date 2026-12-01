// Potentiel d'une commande groupée (0-100) : plus le vendeur a d'annonces et d'avis, plus des voisins
// ont de chances d'y trouver un disque et de lui faire confiance. Échelle logarithmique :
// 10 000 annonces et 5 000 avis valent chacun le maximum.
// ponytail: heuristique, à recaler sur le taux réel de commandes clôturées après la beta.
const part = (n, max) => Math.min(1, Math.log10((n ?? 0) + 1) / Math.log10(max + 1));

export function groupPotential({ itemsForSale, sellerRatings }) {
  return Math.round(100 * (0.5 * part(itemsForSale, 10000) + 0.5 * part(sellerRatings, 5000)));
}
