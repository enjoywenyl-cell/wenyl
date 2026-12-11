// Le site est déployé tel quel : ses copies de shared/ doivent être à jour (npm run ext).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('web/shared à jour', () => {
  for (const f of ['lines.js', 'deadline.js']) {
    assert.equal(readFileSync(new URL(`../web/shared/${f}`, import.meta.url), 'utf8'),
      readFileSync(new URL(`./${f}`, import.meta.url), 'utf8'), `${f} : lancer npm run ext`);
  }
});
