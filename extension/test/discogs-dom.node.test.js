// Même vérifications que discogs-dom.test.js (page Chrome), mais sous Node avec linkedom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { readCart, parseMoney, readProfile, readMe, readSellerStats } from '../lib/discogs-dom.js';

const load = f => parseHTML(readFileSync(new URL(`fixtures/${f}`, import.meta.url), 'utf8')).document;

test('panier', () => {
  const cart = readCart(load('cart.html'));
  assert.equal(cart.length, 2);
  assert.equal(cart[0].seller, 'example-seller');
  assert.equal(cart[0].records.map(r => r.listingId).join(), '1111111111,2222222222');
  assert.equal(cart[0].records[0].title, 'Artist A - Title A (12")');
  assert.equal(cart[0].records.map(r => r.priceCents).join(), '2400,2000');
  assert.equal(cart[0].shippingCents, 1800);
  assert.equal(cart[0].thresholdCents, 15000);
  assert.equal(cart[0].currency, 'EUR');
  assert.equal(cart[1].currency, 'USD');
  assert.equal(cart[1].shippingCents, 2900);
  assert.equal(cart[1].thresholdCents, null);
});

test('parseMoney', () => {
  assert.deepEqual(parseMoney('€24.00 EUR'), { cents: 2400, currency: 'EUR' });
  assert.equal(parseMoney('£1,234.50').cents, 123450);
  assert.equal(parseMoney('24,00 €').cents, 2400);
  assert.equal(parseMoney('Standard - Normal - €18.00').cents, 1800);
});

test('profil', () => {
  const p = readProfile(load('profile.html'));
  assert.equal(p.since, '2018-09-08');
  assert.equal(p.ratingCount, 8836);
  assert.equal(p.rating, 100);
});

test('pseudo depuis le dataLayer', () => {
  assert.equal(readMe(load('page-with-datalayer.html')), 'example-user');
});

test('page vendeur : annonces et avis', () => {
  assert.deepEqual(readSellerStats(load('seller.html')), { itemsForSale: 1234, sellerRatings: 567, sellerPct: 99.5 });
});
