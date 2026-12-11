// Lignes de transport autour d'un point de retrait (OpenStreetMap via Overpass), spec 2026-12-11 §4.
// Lues une fois à l'ouverture et enregistrées avec la commande : l'affichage n'appelle jamais Overpass.
export const MODES = ['subway', 'light_rail', 'monorail', 'tram', 'train'];
const RANK = { subway: 0, light_rail: 1, monorail: 1, tram: 2, train: 3 };
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const MAX = 6;
const MAX_REF = 20; // « Hammersmith & City » (Londres : la ref est le nom de la ligne)
const GREY = '#5E5A52';

// Sans ref, seulement pour le métro : « Victoria line: Brixton → … » → « Victoria ».
// (Les trains sans ref sont des services longue distance, « Lumo: … » : on les ignore.)
const refOf = tags => {
  const ref = String(tags.ref ?? '').trim().replace(/^<(.+)>$/, '$1');
  if (ref) return ref.length <= MAX_REF ? ref : '';
  if (tags.route !== 'subway') return '';
  const name = String(tags.name ?? '').split(/[:(]/)[0].replace(/\s+line\s*$/i, '').trim();
  return name.length <= MAX_REF ? name : '';
};

// elements : relations route d'Overpass (tags route, ref, name, colour).
// Tout le métro, puis les autres modes jusqu'à 6 pastilles ; une seule pastille par ref (le mode le plus « métro » gagne).
export function pickLines(elements = []) {
  const byRef = new Map();
  for (const e of elements ?? []) {
    const tags = e?.tags ?? {};
    if (!(tags.route in RANK)) continue;
    const ref = refOf(tags);
    if (!ref) continue;
    const key = ref.toLowerCase();
    const prev = byRef.get(key);
    if (prev && RANK[prev.mode] <= RANK[tags.route]) continue;
    byRef.set(key, { mode: tags.route, ref, colour: HEX.test(tags.colour ?? '') ? tags.colour.toUpperCase() : null });
  }
  const all = [...byRef.values()].sort((a, b) => RANK[a.mode] - RANK[b.mode] || a.ref.localeCompare(b.ref, 'en', { numeric: true }));
  const metro = all.filter(l => l.mode === 'subway');
  return [...metro, ...all.filter(l => l.mode !== 'subway').slice(0, Math.max(0, MAX - metro.length))];
}

// Texte noir ou blanc selon la luminance du fond.
const textOn = hex => {
  const h = hex.length === 4 ? [...hex.slice(1)].map(c => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#141414' : '#FFFFFF';
};
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Pastilles façon plan de métro. Couleur revalidée ici : les données viennent de la base.
export function linePills(lines) {
  return (lines ?? []).map(l => {
    const bg = HEX.test(l?.colour ?? '') ? l.colour : GREY;
    return `<span class="wy-line" style="background:${bg};color:${textOn(bg)}">${esc(l?.ref)}</span>`;
  }).join('');
}
