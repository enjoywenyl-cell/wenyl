// Illustrations inline (SVG) : pas d'assets à charger, suivent le thème clair/sombre.
export const C = ['var(--accent)', 'var(--good)', '#E8913A', '#D9578B'];
export const rec = (x, y, r, c) => `<g><circle cx="${x}" cy="${y}" r="${r}" fill="#23272E" stroke="var(--line)"/>
  <circle cx="${x}" cy="${y}" r="${r * .72}" fill="none" stroke="#3A404A"/><circle cx="${x}" cy="${y}" r="${r * .52}" fill="none" stroke="#3A404A"/>
  <circle cx="${x}" cy="${y}" r="${r * .3}" fill="${c}"/><circle cx="${x}" cy="${y}" r="${r * .07}" fill="#fff"/></g>`;
export const who = (x, y, c) => `<g fill="${c}"><circle cx="${x}" cy="${y - 13}" r="9"/><path d="M${x - 15} ${y + 13}a15 15 0 0 1 30 0z"/></g>`;
export const box = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#C99A62"/>
  <rect x="${x + w / 2 - 6}" y="${y}" width="12" height="${h}" fill="#E5C597"/>`;
export const ART = {
  hero: `<svg class="hero-art" viewBox="0 0 320 130" role="img" aria-label="">
    ${[[42, 38], [42, 98], [278, 38], [278, 98]].map(([x, y], i) => `<path d="M${x + (x < 160 ? 20 : -20)} ${y}Q160 ${y < 60 ? 20 : 120} ${x < 160 ? 118 : 202} 82" fill="none" stroke="${C[i]}" stroke-width="2" stroke-dasharray="4 5"/>`).join('')}
    ${rec(140, 58, 26, C[0])}${rec(180, 58, 26, C[2])}${rec(160, 50, 26, C[1])}${box(118, 66, 84, 56)}
    ${[[42, 38], [42, 98], [278, 38], [278, 98]].map(([x, y], i) => who(x, y, C[i])).join('')}</svg>`,
  s1: `<svg viewBox="0 0 96 64" aria-hidden="true">${rec(40, 32, 26, C[0])}
    <rect x="58" y="6" width="34" height="20" rx="10" fill="var(--good)"/><text x="75" y="20.5" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">0 €</text></svg>`,
  s2: `<svg viewBox="0 0 96 64" aria-hidden="true">
    <path d="M48 32L48 8A24 24 0 0 1 68.8 44Z" fill="${C[0]}"/><path d="M48 32L68.8 44A24 24 0 0 1 27.2 44Z" fill="${C[1]}"/><path d="M48 32L27.2 44A24 24 0 0 1 48 8Z" fill="${C[2]}"/>
    <circle cx="48" cy="32" r="10" fill="var(--surface)"/><text x="48" y="36" text-anchor="middle" font-size="11" font-weight="700" fill="var(--fg)">€</text></svg>`,
  s3: `<svg viewBox="0 0 96 64" aria-hidden="true"><circle cx="28" cy="32" r="20" fill="var(--accent)"/>
    <text x="28" y="39.5" text-anchor="middle" font-size="22" font-weight="800" fill="#fff">M</text>${rec(70, 32, 20, C[1])}</svg>`,
};

