// La langue choisie dans l'accueil remplace celle du navigateur, placeholders compris.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.chrome = {
  storage: { local: { get: async () => ({ lang: 'fr' }) } },
  runtime: { getURL: p => new URL(`../${p}`, import.meta.url).href },
  i18n: { getUILanguage: () => 'en-US', getMessage: () => 'BROWSER' },
};
globalThis.fetch = async u => ({ json: async () => JSON.parse(readFileSync(new URL(u), 'utf8')) });
const { t, uiLang } = await import('../lib/format.js');

test('langue choisie', () => {
  assert.equal(uiLang(), 'fr');
  assert.equal(t('signIn'), 'Connexion');
  assert.equal(t('alertsWithin', 10, '75011'), 'Alertes à moins de 10 km de 75011');
  assert.equal(t('nope'), '');
});
