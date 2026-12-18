// Bandeau du haut des pages Discogs : demandes avec « Accepter », commandes proches, invitation avant inscription.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';

const { window, document } = parseHTML('<!doctype html><html><body></body></html>');
let data = { lang: 'fr' }, session = null;
const sent = [], calls = [];
globalThis.document = document;
globalThis.window = window;
globalThis.DOMParser = window.DOMParser;
globalThis.chrome = {
  storage: { local: { get: async k => (Array.isArray(k) ? Object.fromEntries(k.map(x => [x, data[x]])) : typeof k === 'string' ? { [k]: data[k] } : data),
    set: async o => Object.assign(data, o) } },
  runtime: { getURL: p => new URL(`../${p}`, import.meta.url).href, sendMessage: async m => sent.push(m) },
  i18n: { getUILanguage: () => 'fr-FR', getMessage: () => '' },
};
globalThis.fetch = async u => String(u).startsWith('file:') ? { json: async () => JSON.parse(readFileSync(new URL(u), 'utf8')) } : { ok: false };
const ch = { on: () => ch, subscribe: () => ch, send: async () => {} };
globalThis.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session } }) },
  rpc: async (name, args) => { calls.push([name, args]); return { data: null, error: null }; }, channel: () => ch }) };

const { start } = await import('../content/nearby.js');
const bar = async opts => {
  document.getElementById('wy-bar')?.remove();
  await start(opts);
  return document.getElementById('wy-bar')?.shadowRoot ?? null;
};

test('pas inscrit, pas d\'aperçu : invitation à commencer', async () => {
  data = { lang: 'fr' }; session = null;
  const r = await bar();
  assert.match(r.querySelector('.wy').textContent, /Partage le port/);
  r.querySelector('[data-start]').click();
  assert.ok(sent.includes('welcome'));
});

test('pas inscrit, commandes proches : aperçu', async () => {
  data = { lang: 'fr', preview: { at: Date.now(), list: [{ seller: 'wax', station: 'Bastille', km: 1.2, lines: [] }] } }; session = null;
  const r = await bar();
  assert.match(r.querySelector('.wy').textContent, /1 commande groupée près de chez toi/);
  assert.match(r.querySelector('.wy').textContent, /wax/);
});

test('organisateur : demande en tête, Accepter l\'accepte', async () => {
  session = { user: { id: 'u' } };
  data = { lang: 'fr', nearby: { at: Date.now(), list: [] },
    todos: [{ key: 'K', code: 'ABC', seller: 'wax', pid: 'p1', username: 'bob', n: 2, kind: 'req', listings: [] }] };
  const r = await bar();
  assert.match(r.querySelector('.wy').textContent, /bob/);
  r.querySelector('[data-accept="K"]').click();
  await new Promise(res => setTimeout(res, 20));
  assert.deepEqual(calls.at(-1), ['set_participation_status', { p_id: 'p1', p_status: 'accepted' }]);
  assert.deepEqual(data.todos, []);
});

test('refermé : ne revient pas sans nouveauté', async () => {
  session = { user: { id: 'u' } };
  data = { lang: 'fr', nearby: { at: Date.now(), list: [{ code: 'X1', seller: 'wax', km: 2 }] }, barClosed: ['X1'] };
  assert.equal(await bar(), null);
});
