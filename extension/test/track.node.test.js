// Notifications par étape (spec parcours §4-5) : rien au premier passage, une par changement, relance une fois.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = { lang: 'fr' };
const sent = [];
const sp = s => s.replace(/[\u00a0\u202f]/g, ' ');
globalThis.chrome = {
  storage: { local: { get: async () => ({ ...store }), set: async o => Object.assign(store, o) } },
  runtime: { getURL: p => new URL(`../${p}`, import.meta.url).href },
  i18n: { getUILanguage: () => 'fr-FR', getMessage: () => '' },
  notifications: { create: (id, o) => sent.push({ id, ...o }) },
};
globalThis.fetch = async u => ({ json: async () => JSON.parse(readFileSync(new URL(u), 'utf8')) });
const { track } = await import('../lib/track.js');

let view;
const rpc = async name => (name === 'my_orders' ? ['ABC'] : view);
const base = { code: 'ABC', seller: 'wax', currency: 'GBP', is_organiser: false, closes_at: '2030-01-10T22:59:59Z',
  organiser: { username: 'org' }, counts: { members: 2 }, open_ship_cents: 1121 };

test('premier passage : rien', async () => {
  view = { ...base, status: 'open', me: { status: 'accepted', records: [{}] } };
  await track(rpc);
  assert.equal(sent.length, 0);
  assert.equal(store.stepSeen.ABC, 'waitClose');
});

test('changement d’étape : une notification, puis plus rien', async () => {
  view = { ...base, status: 'closed', dues_at: '2030-01-11T10:00:00Z', me: { status: 'accepted', records: [{}], due_cents: 1560 } };
  await track(rpc);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].title, 'Étape 3/5 · Payer ma part');
  assert.match(sp(sent[0].message), /^Paie 15,60 £GB à org avant /);
  assert.ok(sent[0].id.startsWith('wy-ABC-'));
  assert.deepEqual(store.unread, ['ABC']);
  assert.equal(store.myOrders[0].step, '3/5 · Payer ma part');
  await track(rpc);
  assert.equal(sent.length, 1);
});

test('relance : une seule fois', async () => {
  sent.length = 0;
  view = { ...base, status: 'open', boosted_at: '2030-01-09T00:00:00Z', me: { status: 'accepted', records: [{}] } };
  await track(rpc);
  assert.equal(sent.length, 2); // retour à l'étape « Être accepté » + relance
  assert.equal(sp(sent[1].message), 'Invite un voisin : à 4, le port passe à ~2,80 £GB chacun.');
  await track(rpc);
  assert.equal(sent.length, 2);
});

test('pastille : vidée pendant un passage, elle ne revient pas ; lecture ratée = pas de fausse nouveauté', async () => {
  sent.length = 0;
  store.unread = ['ABC'];
  // La popup vide « unread » pendant que le passage lit la commande.
  await track(async name => { if (name === 'my_orders') return ['ABC']; store.unread = []; return view; });
  assert.deepEqual(store.unread, []);
  await track(async name => (name === 'my_orders' ? ['ABC'] : null));
  assert.equal(store.stepSeen.ABC, 'waitClose');
  await track(rpc);
  assert.deepEqual(store.unread, []);
  assert.equal(sent.length, 0);
});
