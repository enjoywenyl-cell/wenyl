// Repère d'une ligne sur un bouton de l'extension (spec parcours §3).
// Seulement pour la commande et l'étape affichées en dernier dans le panneau ; une fois, puis plus jamais.
import { t } from './format.js';

export async function hint(el, code, key, text) {
  if (!el) return;
  const { activeOrder, hintsSeen = [] } = await chrome.storage.local.get(['activeOrder', 'hintsSeen']);
  const id = `${code}:${key}`;
  if (activeOrder?.code !== code || activeOrder.key !== key || hintsSeen.includes(id)) return;
  el.classList.add('wy-ring');
  const tip = document.createElement('span');
  tip.className = 'wy-hint';
  tip.setAttribute('role', 'note');
  tip.innerHTML = `<span></span><button type="button">${t('hintOk')}</button>`;
  tip.firstChild.textContent = text;
  el.after(tip);
  const done = async () => {
    el.classList.remove('wy-ring');
    tip.remove();
    const { hintsSeen: seen = [] } = await chrome.storage.local.get('hintsSeen');
    await chrome.storage.local.set({ hintsSeen: [...seen, id].slice(-200) });
  };
  tip.querySelector('button').onclick = e => { e.preventDefault(); e.stopPropagation(); done(); };
  el.addEventListener('click', done, { once: true });
}
