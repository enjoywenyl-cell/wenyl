import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupPotential } from './score.js';

test('potentiel : gros vendeur au maximum, petit vendeur bas, croissant', () => {
  assert.equal(groupPotential({ itemsForSale: 91163, sellerRatings: 8730 }), 100);
  assert.equal(groupPotential({ itemsForSale: 0, sellerRatings: 0 }), 0);
  const small = groupPotential({ itemsForSale: 50, sellerRatings: 20 });
  const mid = groupPotential({ itemsForSale: 2000, sellerRatings: 500 });
  assert.ok(small > 0 && small < mid && mid < 100, `${small} < ${mid}`);
});
