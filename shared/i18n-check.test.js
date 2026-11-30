import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingKeys } from './i18n-check.js';

test('liste les clés absentes, triées', () => {
  assert.deepEqual(missingKeys({ b: 1, a: 1, c: 1 }, { c: 1 }), ['a', 'b']);
});
test('rien ne manque', () => {
  assert.deepEqual(missingKeys({ a: 1 }, { a: 2, z: 3 }), []);
});
