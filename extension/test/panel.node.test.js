// Panneau : une seule étape dépliée, étapes faites cochées, bon bouton principal (spec parcours §2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';

const { window, document } = parseHTML('<!doctype html><html><body></body></html>');
const store = {};
let view = null;
globalThis.document = document;
globalThis.window = window;
globalThis.location = { hash: '#wenyl=ABC', pathname: '/', search: '' };
globalThis.history = { replaceState() {} };
globalThis.addEventListener = () => {};
Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } } });
globalThis.chrome = {
  storage: { local: { get: async () => ({ lang: 'fr' }), set: async o => Object.assign(store, o) } },
  runtime: { getURL: p => new URL(`../${p}`, import.meta.url).href },
  i18n: { getUILanguage: () => 'fr-FR', getMessage: () => '' },
};
globalThis.fetch = async u => ({ json: async () => JSON.parse(readFileSync(new URL(u), 'utf8')) });
const ch = { on: () => ch, subscribe: () => ch, send: async () => {} };
globalThis.supabase = { createClient: () => ({ rpc: async () => ({ data: view, error: null }), channel: () => ch }) };

const { start } = await import('../content/panel.js');
const base = { id: 'o1', code: 'ABC', seller: 'wax', station: 'Bastille', lines: [], currency: 'GBP', closes_at: '2030-01-10T22:59:59Z',
  organiser: { username: 'org', payment_methods: [] }, counts: { members: 2, records: 3, goods_cents: 3000 }, open_ship_cents: 1121 };

async function render(v) {
  view = v;
  start();
  await new Promise(r => setTimeout(r, 20));
  return document.getElementById('wy-panel').shadowRoot;
}

test('participant à choisir : étape 1 dépliée, jauge', async () => {
  const r = await render({ ...base, status: 'open', is_organiser: false, me: null });
  assert.equal(r.querySelectorAll('li.on').length, 1);
  assert.equal(r.querySelectorAll('li.done').length, 0);
  assert.ok(r.querySelector('.wy-gauge'));
  assert.equal(store.activeOrder.key, 'pick');
});

test('participant à payer : montant, 2 étapes faites', async () => {
  const r = await render({ ...base, status: 'closed', dues_at: '2030-01-11T10:00:00Z', is_organiser: false,
    me: { id: 'p', status: 'accepted', records: [{ listing_id: '1', title: 'A', price_cents: 1000 }], ship_cents: 560, due_cents: 1560 } });
  assert.equal(r.querySelectorAll('li.done').length, 2);
  assert.match(r.querySelector('li.on').textContent, /15,60/);
});

test('organisateur à valider : la demande et « Accepter » dans l\'étape en cours', async () => {
  const r = await render({ ...base, status: 'open', is_organiser: true, members: [
    { id: 'm0', is_organiser: true, status: 'accepted', records: [] },
    { id: 'm1', username: 'bob', status: 'requested', records: [{ listing_id: '2', title: 'B' }] }] });
  assert.ok(r.querySelector('li.on .wy-req [data-accept="m1"]'));
  assert.equal(r.querySelectorAll('[data-accept]').length, 1);
  assert.ok(!r.querySelector('[data-invite]'));
});

test('organisateur à commander : saisie du numéro', async () => {
  const r = await render({ ...base, status: 'closed', dues_at: '2020-01-01T00:00:00Z', is_organiser: true,
    members: [{ id: 'm0', is_organiser: true, status: 'accepted', records: [] }] });
  assert.equal(r.querySelectorAll('li.done').length, 3);
  assert.ok(r.querySelector('li.on [data-ordered]'));
});

test('commande terminée : économie en grand, pastille de la commande retirée', async () => {
  store.unread = ['ABC', 'XYZ'];
  globalThis.chrome.storage.local.get = async () => ({ lang: 'fr', unread: store.unread });
  const r = await render({ ...base, status: 'done', is_organiser: false,
    me: { id: 'p', status: 'handed', records: [{ listing_id: '1', title: 'A', price_cents: 1000 }], ship_cents: 1121, solo_ship_cents: 1362 } });
  const s = r.querySelector('.wy-saved.big').textContent.replace(/[  ]/g, ' ');
  assert.match(s, /Tu économises 2,41 £GB de port/);
  assert.match(s, /Seul : 13,62 £GB · en groupe : 11,21 £GB/);
  assert.deepEqual(store.unread, ['XYZ']);
});

test('organisateur : participants acceptés visibles, « nouveau » au premier affichage', async () => {
  const r = await render({ ...base, status: 'open', is_organiser: true, members: [
    { id: 'm0', is_organiser: true, status: 'accepted', records: [] },
    { id: 'm2', username: 'zoe', status: 'accepted', records: [{ listing_id: '3', title: 'C' }] }] });
  assert.match(r.querySelector('.wy-crew').textContent, /zoe · nouveau/);
  assert.deepEqual(store.crewSeen.ABC, ['m2']);
});
