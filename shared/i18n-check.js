export function missingKeys(base, other) {
  return Object.keys(base).filter(k => !(k in other)).sort();
}
