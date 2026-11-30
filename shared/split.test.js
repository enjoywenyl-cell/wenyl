import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shares, freeShippingLeft, estimateShare } from './split.js';

const rec = (...prices) => prices.map(p => ({ priceCents: p }));

test('port au prorata du nombre de disques (exemple de la spec)', () => {
  const r = shares({
    shippingCents: 4200,
    members: [
      { id: 'marie', organiser: true, records: rec(2400, 2000, 1800) },
      { id: 'toi', records: rec(1800, 3500) },
      { id: 'tiers', records: rec(2200) },
    ],
  });
  assert.deepEqual(r.map(x => x.ship), [2100, 1400, 700]);
  assert.deepEqual(r.map(x => x.total), [8300, 6700, 2900]);
});

test("les centimes d'arrondi vont à l'organisateur", () => {
  const r = shares({
    shippingCents: 1000,
    members: [
      { id: 'a', records: rec(100) },
      { id: 'org', organiser: true, records: rec(100) },
      { id: 'b', records: rec(100) },
    ],
  });
  assert.deepEqual(r.map(x => x.ship), [333, 334, 333]);
  assert.equal(r.reduce((s, x) => s + x.ship, 0), 1000);
});

test('taxes au prorata de la valeur des disques', () => {
  const r = shares({
    shippingCents: 0,
    taxCents: 1000,
    members: [
      { id: 'org', organiser: true, records: rec(3000) },
      { id: 'b', records: rec(1000) },
    ],
  });
  assert.deepEqual(r.map(x => x.tax), [750, 250]);
});

test('port offert : parts nulles', () => {
  const r = shares({ shippingCents: 0, members: [{ id: 'o', organiser: true, records: rec(5000) }, { id: 'b', records: rec(2000) }] });
  assert.deepEqual(r.map(x => x.ship), [0, 0]);
});

test('aucun disque : liste vide', () => {
  assert.deepEqual(shares({ shippingCents: 500, members: [] }), []);
});

test('jauge de livraison offerte', () => {
  assert.equal(freeShippingLeft({ goodsCents: 13200, thresholdCents: 15000 }), 1800);
  assert.equal(freeShippingLeft({ goodsCents: 16000, thresholdCents: 15000 }), 0);
  assert.equal(freeShippingLeft({ goodsCents: 16000, thresholdCents: null }), null);
});

test('estimation pendant l’ouverture', () => {
  assert.equal(estimateShare({ shippingCents: 4200, totalRecords: 6, myRecords: 2 }), 1400);
  assert.equal(estimateShare({ shippingCents: 4200, totalRecords: 0, myRecords: 0 }), 0);
});
