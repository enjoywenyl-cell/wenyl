import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shares, freeShippingLeft, inCart, closeMembers, missingMembers } from './split.js';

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

const cart = [
  { listingId: '1', title: 'A', priceCents: 2400 },
  { listingId: '2', title: 'B', priceCents: 1900 },
  { listingId: '3', title: 'C', priceCents: 3100 },
];

test('inCart : prix du panier, null si un disque manque', () => {
  assert.deepEqual(inCart([{ listing_id: 2, price_cents: 1 }], cart), [cart[1]]);
  assert.equal(inCart([{ listing_id: '2' }, { listing_id: '9' }], cart), null);
});

test('closeMembers : organisateur = reste du panier, membres au prix du panier', () => {
  const accepted = [
    { id: 'org', is_organiser: true, cart_added_at: 'x', records: [{ listing_id: '1', price_cents: 99 }] },
    { id: 'b', cart_added_at: 'x', records: [{ listing_id: '2', price_cents: 1 }] },
  ];
  const m = closeMembers(accepted, cart);
  assert.deepEqual(m.map(x => [x.id, x.records.map(r => r.priceCents)]), [['org', [2400, 3100]], ['b', [1900]]]);
  assert.equal(closeMembers([accepted[0], { ...accepted[1], cart_added_at: null }], cart), null);
  assert.equal(closeMembers([accepted[0], { ...accepted[1], records: [{ listing_id: '9' }] }], cart), null);
});

test('missingMembers : pseudos des membres absents du panier, organisateur exclu', () => {
  const accepted = [
    { id: 'org', username: 'o', is_organiser: true, cart_added_at: null, records: [{ listing_id: '9' }] },
    { id: 'b', username: 'bob', cart_added_at: 'x', records: [{ listing_id: '2' }] },
    { id: 'c', username: 'cid', cart_added_at: null, records: [{ listing_id: '3' }] },
    { id: 'd', username: 'dee', cart_added_at: 'x', records: [{ listing_id: '1' }, { listing_id: '8' }] },
  ];
  assert.deepEqual(missingMembers(accepted, cart), ['cid', 'dee']);
});

import { soloShip } from './split.js';

test('port seul : barème linéaire retrouvé (8 € le 1er disque, 2 € les suivants)', () => {
  // Ouverture : 3 disques → 12 €. Clôture : 7 disques → 20 €. k = 2 €.
  const base = { openShipCents: 1200, openRecords: 3, shippingCents: 2000, totalRecords: 7, thresholdCents: null, goodsCents: 1000 };
  assert.equal(soloShip({ ...base, records: 1 }), 800);
  assert.equal(soloShip({ ...base, records: 2 }), 1000);
  assert.equal(soloShip({ ...base, records: 3 }), 1200);
});

test('port seul : port offert à la clôture → port de l\'ouverture', () => {
  assert.equal(soloShip({ openShipCents: 1500, openRecords: 2, shippingCents: 0, totalRecords: 6, records: 2, goodsCents: 3000, thresholdCents: 10000 }), 1500);
});

test('port seul : seuil de port offert atteint seul → 0', () => {
  assert.equal(soloShip({ openShipCents: 1500, openRecords: 2, shippingCents: 0, totalRecords: 6, records: 4, goodsCents: 12000, thresholdCents: 10000 }), 0);
});

test('port seul : pas de relevé à l\'ouverture → null', () => {
  assert.equal(soloShip({ openShipCents: null, openRecords: 2, shippingCents: 900, totalRecords: 4, records: 1, goodsCents: 100 }), null);
});

test('disques en attente ignorés à la clôture', () => {
  const accepted = [{ id: 'm', username: 'm', cart_added_at: 'x', records: [{ listing_id: '1' }, { listing_id: '2', pending: true }] },
                    { id: 'o', is_organiser: true, records: [] }];
  const cart = [{ listingId: '1', priceCents: 100 }, { listingId: '9', priceCents: 50 }];
  assert.deepEqual(closeMembers(accepted, cart).map(m => m.records.length), [1, 1]);
  assert.deepEqual(missingMembers(accepted, cart), []);
});

import { perHead } from './split.js';

test('perHead : port de l’ouverture divisé par le nombre de participants', () => {
  assert.equal(perHead(1121, 2), 561);
  assert.equal(perHead(1121, 4), 280);
  assert.equal(perHead(1121, 0), 1121);
});
