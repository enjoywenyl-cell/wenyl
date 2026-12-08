// Même vérifications que discogs-dom.test.js (page Chrome), mais sous Node avec linkedom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { readCart, parseMoney, readProfile, readMe, readSellerStats, parseJoined, isCartPath } from '../lib/discogs-dom.js';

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

test('date d’inscription dans les langues de Discogs', () => {
  assert.equal(parseJoined('Joined on September 8, 2018'), '2018-09-08');
  assert.equal(parseJoined('Inscrit(e) le 6 décembre 2026'), '2026-12-06');
  assert.equal(parseJoined('Mitglied seit 18. März 2015'), '2015-03-18');
  assert.equal(parseJoined('Se unió el 6 de diciembre de 2026'), '2026-12-06');
  assert.equal(parseJoined('8,727 seller ratings'), null);
});

test('panier avec préfixe de langue', () => {
  for (const p of ['/sell/cart', '/sell/cart/', '/fr/sell/cart/', '/pt-BR/sell/cart/']) assert.ok(isCartPath(p), p);
  for (const p of ['/sell/item/1', '/fr/sell/list', '/sell/cartography']) assert.ok(!isCartPath(p), p);
});

test('wantlist chez un vendeur', async () => {
  const { readWantCount } = await import('../lib/discogs-dom.js');
  const doc = h => parseHTML(`<html><body>${h}</body></html>`).document;
  assert.equal(readWantCount(doc('<strong class="pagination_total">1 – 25 of 1,033</strong>')), 1033);
  assert.equal(readWantCount(doc('<table><tr class="shortcut_navigable"></tr><tr class="shortcut_navigable"></tr></table>')), 2);
  assert.equal(readWantCount(doc('<p>none</p>')), 0);
});

import { readListings, readItemPage } from '../lib/discogs-dom.js';

test('annonces : tableau (boutique, wantlist chez un vendeur, annonces d’un disque)', () => {
  const a = readListings(load('listings-legacy.html'));
  assert.equal(a.length, 2);
  assert.deepEqual([a[0].listingId, a[0].seller, a[0].priceCents, a[0].currency], ['4584774000', 'CristinaRecords', 2300, 'EUR']);
  assert.equal(a[0].title, 'Sash! Feat. Rodriguez - Ecuador (12", Orange)');
  assert.ok(a[0].anchor.matches('td.item_add_to_cart'));
  assert.deepEqual([a[1].listingId, a[1].seller, a[1].priceCents, a[1].currency], ['1234567890', 'other.shop', 123450, 'GBP']);
});

test('annonces : cartes (wantlist et recherche du marketplace)', () => {
  const c = readListings(load('listings-cards.html'));
  assert.equal(c.length, 2);
  assert.deepEqual([c[0].listingId, c[0].seller, c[0].title, c[0].priceCents, c[0].currency], ['1111111111', 'SEAWOLF_RECORDS', 'The B-Sides Volume Two', 1500, 'EUR']);
  assert.ok(c[0].anchor.querySelector('a[href*="/sell/cart/?add="]'));
  assert.deepEqual([c[1].listingId, c[1].seller, c[1].priceCents, c[1].currency], ['2222222222', 'vinylamsterdam', 3000, 'USD']);
});

test('page annonce', () => {
  const i = readItemPage(load('item.html'), '/shop/item/4584774000');
  assert.deepEqual([i.listingId, i.seller, i.priceCents, i.currency], ['4584774000', 'CristinaRecords', 2300, 'EUR']);
  assert.ok(i.title.startsWith('Sash!'));
  assert.ok(i.anchor.querySelector('a[href*="/sell/cart/?add="]'));
  assert.equal(readItemPage(load('item.html'), '/fr/sell/item/4584774000').listingId, '4584774000');
  assert.equal(readItemPage(load('item.html'), '/release/1'), null);
});

test('panier : chaque disque garde sa ligne (pour les chips)', () => {
  const cart = readCart(load('cart.html'));
  const row = cart[0].rows.get('1111111111');
  assert.ok(row, 'ligne absente');
  assert.equal(row.tagName.toLowerCase(), 'tr');
});
