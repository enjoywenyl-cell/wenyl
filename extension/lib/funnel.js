// Entonnoir anonyme (tableau de suivi) : installation → popup ouverte → e-mail saisi → code validé → profil rempli.
// Identifiant aléatoire propre à l'installation, jamais relié au compte ; chaque étape n'est envoyée qu'une fois.
import { rpc } from './api.js';

export async function step(name) {
  const { installId, steps = [] } = await chrome.storage.local.get(['installId', 'steps']);
  if (steps.includes(name)) return;
  const id = installId ?? crypto.randomUUID();
  await chrome.storage.local.set({ installId: id, steps: [...steps, name] });
  await rpc('track_step', { p_install: id, p_step: name }).catch(() => {});
}
