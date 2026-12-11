import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickLines, linePills } from './lines.js';

const fx = n => JSON.parse(readFileSync(new URL(`./fixtures/overpass-${n}.json`, import.meta.url), 'utf8')).elements;
const refs = n => pickLines(fx(n)).map(l => l.ref);

test('Paris Bastille : 1, 5, 8 avec couleurs', () => {
  const l = pickLines(fx('paris-bastille'));
  assert.deepEqual(l.map(x => x.ref), ['1', '5', '8']);
  assert.ok(l.every(x => /^#[0-9A-F]{6}$/.test(x.colour)));
});

test('New York : tout le métro gardé, express <6> fusionné avec 6', () => {
  assert.deepEqual(refs('nyc-union-sq'), ['4', '5', '6', 'L', 'N', 'Q', 'R', 'W']);
});

test('Berlin : métro d’abord, puis les autres modes jusqu’à 6, trains régionaux coupés', () => {
  const r = refs('berlin-alex');
  assert.deepEqual(r.slice(0, 3), ['U2', 'U5', 'U8']);
  assert.equal(r.length, 6);
  assert.ok(!r.some(x => /^R[EB]/.test(x)), r.join());
});

test('Londres : lignes de métro par leur nom, trains sans ref ignorés', () => {
  assert.deepEqual(refs('london-kings-cross'), ['Circle', 'Hammersmith & City', 'Metropolitan', 'Northern', 'Piccadilly', 'Victoria']);
  assert.deepEqual(pickLines([{ tags: { route: 'subway', name: 'Victoria line: Brixton → Seven Sisters' } }]).map(l => l.ref), ['Victoria']);
  assert.deepEqual(pickLines([{ tags: { route: 'train', name: 'Lumo: Newcastle => London' } }]), []);
});

test('éléments invalides ignorés', () => {
  assert.deepEqual(pickLines([{ tags: { route: 'bus', ref: '38' } }, { tags: { route: 'tram' } }, {}, null]), []);
  assert.equal(pickLines([{ tags: { route: 'tram', ref: 'T3', colour: 'red;blue' } }])[0].colour, null);
});

test('pastilles : couleur validée, texte lisible, ref échappée', () => {
  const html = linePills([{ mode: 'subway', ref: '<b>1', colour: '#FFBE00' }, { mode: 'tram', ref: 'T', colour: 'url(x)' }]);
  assert.ok(html.includes('background:#FFBE00;color:#141414'));
  assert.ok(html.includes('background:#5E5A52;color:#FFFFFF'));
  assert.ok(html.includes('&lt;b&gt;1') && !html.includes('<b>1'));
  assert.equal(linePills([]), '');
  assert.equal(linePills(undefined), '');
});
