// Toutes les clés i18n utilisées par la fenêtre existent dans _locales/en.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const en = JSON.parse(read('../_locales/en/messages.json'));
const keys = [
  ...read('../popup/popup.html').matchAll(/data-(?:i18n|ph)="([^"]+)"/g),
  ...read('../popup/popup.js').matchAll(/\bt\('([^']+)'/g),
].map(m => m[1]);

test('clés i18n de la fenêtre', () => {
  assert.ok(keys.length > 10);
  for (const k of keys) assert.ok(en[k], `clé manquante: ${k}`);
});
