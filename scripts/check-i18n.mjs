import { readFileSync } from 'node:fs';
import { missingKeys } from '../shared/i18n-check.js';

const LANGS = ['de', 'es', 'fr'];
const sets = [
  l => `extension/_locales/${l}/messages.json`,
  l => `web/i18n/${l}.json`,
];
let failed = false;
for (const path of sets) {
  const base = JSON.parse(readFileSync(path('en'), 'utf8'));
  for (const l of LANGS) {
    const miss = missingKeys(base, JSON.parse(readFileSync(path(l), 'utf8')));
    if (miss.length) { failed = true; console.error(`${path(l)}: ${miss.join(', ')}`); }
  }
}
if (failed) process.exit(1);
console.log('i18n: complete');
