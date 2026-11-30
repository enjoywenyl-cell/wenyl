// Lecture d'un fichier .env : lignes vides et commentaires ignorés, coupe au premier '=',
// une paire de guillemets simples ou doubles retirée autour de la valeur.
export function parseEnv(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    const v = line.slice(i + 1).trim();
    out[line.slice(0, i).trim()] = /^(['"]).*\1$/s.test(v) && v.length >= 2 ? v.slice(1, -1) : v;
  }
  return out;
}

export const missingEnv = (vars, keys) => keys.filter(k => !vars[k]);
