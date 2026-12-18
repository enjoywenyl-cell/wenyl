// Qui est dans la commande (panneau et encart du panier) : un nom par participant accepté, « nouveau » jusqu'à ce qu'on l'ait vu.
import { t } from './format.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export async function crew(code, members) {
  const ms = (members ?? []).filter(m => !m.is_organiser && ['accepted', 'paid', 'handed'].includes(m.status));
  if (!ms.length) return '';
  const { crewSeen = {} } = await chrome.storage.local.get('crewSeen');
  const seen = crewSeen[code] ?? [];
  await chrome.storage.local.set({ crewSeen: { ...crewSeen, [code]: ms.map(m => m.id) } });
  return `<div class="wy-crew"><b>${t('crewTitle')} · ${ms.length === 1 ? t('participantsOne') : t('participantsMany', ms.length)}</b>
    <span>${ms.map(m => `<i class="wy-chip ${seen.includes(m.id) ? 'ok' : 'new'}">${esc(m.username)}${seen.includes(m.id) ? '' : ' · ' + t('newTag')}</i>`).join(' ')}</span></div>`;
}
