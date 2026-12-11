// Repère : seulement pour la commande et l'étape actives, une seule fois (spec parcours §3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';

const { document } = parseHTML('<!doctype html><html><body></body></html>');
globalThis.document = document;
const store = {};
globalThis.chrome = {
  storage: { local: { get: async k => (k === 'lang' ? { lang: 'fr' } : { ...store }), set: async o => Object.assign(store, o) } },
  runtime: { getURL: p => new URL(`../${p}`, import.meta.url).href },
  i18n: { getUILanguage: () => 'fr-FR', getMessage: () => '' },
};
globalThis.fetch = async u => ({ json: async () => JSON.parse(readFileSync(new URL(u), 'utf8')) });
const { hint } = await import('../lib/hint.js');

const button = () => {
  document.body.innerHTML = '<div><button id="b">Ajouter</button></div>';
  return document.getElementById('b');
};

test('affiché une fois pour l’étape active', async () => {
  store.activeOrder = { code: 'A', key: 'pick' };
  let b = button();
  await hint(b, 'A', 'pick', 'Ajoute ce disque');
  assert.ok(b.classList.contains('wy-ring'));
  const tip = document.querySelector('.wy-hint');
  assert.equal(tip.querySelector('span').textContent, 'Ajoute ce disque');
  tip.querySelector('button').onclick({ preventDefault() {}, stopPropagation() {} });
  await new Promise(r => setTimeout(r, 5));
  assert.equal(document.querySelector('.wy-hint'), null);
  assert.deepEqual(store.hintsSeen, ['A:pick']);
  b = button();
  await hint(b, 'A', 'pick', 'Ajoute ce disque');
  assert.equal(document.querySelector('.wy-hint'), null);
});

test('rien pour une autre étape ou une autre commande', async () => {
  store.activeOrder = { code: 'B', key: 'pay' };
  await hint(button(), 'B', 'pick', 'x');
  await hint(button(), 'C', 'pay', 'x');
  assert.equal(document.querySelector('.wy-hint'), null);
});
