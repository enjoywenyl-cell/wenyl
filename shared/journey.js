// Parcours d'une commande (spec 2026-12-11 parcours §1) : étape en cours, phrase, date limite.
// Source unique du panneau (extension/content/panel.js) et des notifications (extension/background.js).
import { payDeadline } from './deadline.js';

export const TITLES = {
  member: ['jmPick', 'jmAccept', 'jmPay', 'jmShip', 'jmPickup'],
  organiser: ['joGather', 'joShares', 'joCollect', 'joOrder', 'joHandover'],
};
const ENDED = { removed: 'removed', withdrawn: 'withdrawn', not_collected: 'notCollected' };
const pendingCount = v => (v.members ?? []).filter(x => !x.is_organiser
  && (x.status === 'requested' || (x.status === 'accepted' && (x.records ?? []).some(r => r.pending)))).length;

// Port économisé (port seul estimé à la clôture − ma part), en centimes ; null si inconnu ou nul.
export const saving = v => {
  const me = v.me;
  return me?.solo_ship_cents != null && me.ship_cents != null && me.solo_ship_cents > me.ship_cents ? me.solo_ship_cents - me.ship_cents : null;
};

// Commande passable : 6 h après les montants, ou plus personne à attendre.
export const canOrder = (v, now = Date.now()) => !!v.dues_at
  && (now >= payDeadline(v.dues_at).getTime() || !(v.members ?? []).some(x => x.status === 'accepted'));

export function journey(v, now = Date.now()) {
  const role = v.is_organiser ? 'organiser' : 'member';
  const J = (index, key, due = null, ended = null) => ({ role, index, key, due, ended });
  const s = v.status;
  if (s === 'cancelled') return J(0, 'cancelled', null, 'cancelled');
  if (v.is_organiser) {
    if (s === 'open') return pendingCount(v) ? J(0, 'review') : J(0, 'gather', v.closes_at);
    if (s === 'closed' && !v.dues_at) return J(1, 'shares');
    if (s === 'closed') return canOrder(v, now) ? J(3, 'order') : J(2, 'collect', payDeadline(v.dues_at));
    if (s === 'ordered') return J(3, 'arrive');
    if (s === 'arrived') return J(4, 'handover');
    return J(5, 'done');
  }
  const st = v.me?.status;
  if (ENDED[st]) return J(0, ENDED[st], null, ENDED[st]);
  if (st === 'handed' || s === 'done') return J(5, 'done');
  if (s === 'open') {
    if (!st || !(v.me.records ?? []).length) return J(0, 'pick');
    return st === 'requested' ? J(1, 'waitAccept') : J(1, 'waitClose', v.closes_at);
  }
  if (!st) return J(0, 'notMember', null, 'notMember');
  if (s === 'closed') return st === 'paid' ? J(3, 'waitOrder') : v.dues_at ? J(2, 'pay', payDeadline(v.dues_at)) : J(2, 'waitShares');
  if (s === 'ordered') return J(3, 'shipping');
  return J(4, 'pickup');
}

// Phrase de l'étape. f = { t, money(cents, currency), when(date), closes(date) } : fournis par l'appelant (panneau ou service worker).
export function stepLine(j, v, f) {
  const org = v.organiser?.username ?? '';
  switch (j.key) {
    case 'waitAccept': case 'waitShares': case 'waitOrder': return f.t('j_' + j.key, org);
    case 'waitClose': case 'gather': return f.t('j_' + j.key, f.closes(v.closes_at));
    case 'pay': return f.t('j_pay', f.money(v.me?.due_cents ?? 0, v.currency), org, f.when(j.due));
    case 'collect': return f.t('j_collect', f.when(j.due));
    case 'review': return f.t('j_review', pendingCount(v));
    case 'done': return saving(v) ? f.t('j_doneSaved', f.money(saving(v), v.currency)) : f.t('j_done');
    default: return f.t('j_' + j.key);
  }
}

// Titre de notification : « Étape 3/5 · Payer ma part », ou « Commande groupée · vendeur » en fin de parcours.
export const stepTitle = (j, v, t) => j.ended || j.index > 4
  ? t('jOrderTitle', v.seller) : t('jStepOf', j.index + 1, t(TITLES[j.role][j.index]));
