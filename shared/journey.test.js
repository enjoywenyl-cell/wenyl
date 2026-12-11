import { test } from 'node:test';
import assert from 'node:assert/strict';
import { journey, canOrder, stepLine, stepTitle, saving } from './journey.js';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const H = 3600e3;
const base = { code: 'ABC', seller: 'wax', status: 'open', currency: 'GBP', closes_at: '2026-12-18T22:59:59Z',
  organiser: { username: 'org' }, counts: { members: 2, records: 3, goods_cents: 3000 } };
const m = (over = {}) => ({ ...base, is_organiser: false, ...over });
const o = (over = {}) => ({ ...base, is_organiser: true, members: [{ is_organiser: true, status: 'accepted', records: [] }], ...over });
const pick = j => [j.index, j.key, j.ended];

test('participant : chaque étape', () => {
  assert.deepEqual(pick(journey(m({ me: null }), NOW)), [0, 'pick', null]);
  assert.deepEqual(pick(journey(m({ me: { status: 'requested', records: [{}] } }), NOW)), [1, 'waitAccept', null]);
  const wc = journey(m({ me: { status: 'accepted', records: [{}] } }), NOW);
  assert.deepEqual(pick(wc), [1, 'waitClose', null]);
  assert.equal(wc.due, base.closes_at);
  assert.deepEqual(pick(journey(m({ status: 'closed', me: { status: 'accepted', records: [{}] } }), NOW)), [2, 'waitShares', null]);
  const pay = journey(m({ status: 'closed', dues_at: '2026-12-11T10:00:00Z', me: { status: 'accepted', records: [{}] } }), NOW);
  assert.deepEqual(pick(pay), [2, 'pay', null]);
  assert.equal(pay.due.toISOString(), '2026-12-11T16:00:00.000Z');
  assert.deepEqual(pick(journey(m({ status: 'closed', dues_at: 'x', me: { status: 'paid', records: [{}] } }), NOW)), [3, 'waitOrder', null]);
  assert.deepEqual(pick(journey(m({ status: 'ordered', me: { status: 'paid', records: [{}] } }), NOW)), [3, 'shipping', null]);
  assert.deepEqual(pick(journey(m({ status: 'arrived', me: { status: 'paid', records: [{}] } }), NOW)), [4, 'pickup', null]);
  assert.deepEqual(pick(journey(m({ status: 'arrived', me: { status: 'handed', records: [{}] } }), NOW)), [5, 'done', null]);
});

test('participant : fins de parcours', () => {
  assert.deepEqual(pick(journey(m({ me: { status: 'removed', records: [] } }), NOW)), [0, 'removed', 'removed']);
  assert.deepEqual(pick(journey(m({ me: { status: 'withdrawn', records: [] } }), NOW)), [0, 'withdrawn', 'withdrawn']);
  assert.deepEqual(pick(journey(m({ status: 'done', me: { status: 'not_collected', records: [] } }), NOW)), [0, 'notCollected', 'notCollected']);
  assert.deepEqual(pick(journey(m({ status: 'cancelled', me: { status: 'accepted', records: [{}] } }), NOW)), [0, 'cancelled', 'cancelled']);
  assert.deepEqual(pick(journey(m({ status: 'closed', me: null }), NOW)), [0, 'notMember', 'notMember']);
});

test('organisateur : chaque étape', () => {
  assert.deepEqual(pick(journey(o(), NOW)), [0, 'gather', null]);
  const req = o({ members: [{ is_organiser: true, status: 'accepted', records: [] }, { status: 'requested', records: [{}] }] });
  assert.deepEqual(pick(journey(req, NOW)), [0, 'review', null]);
  const add = o({ members: [{ is_organiser: true, status: 'accepted', records: [] }, { status: 'accepted', records: [{ pending: true }] }] });
  assert.deepEqual(pick(journey(add, NOW)), [0, 'review', null]);
  assert.deepEqual(pick(journey(o({ status: 'closed' }), NOW)), [1, 'shares', null]);
  const waiting = { is_organiser: false, status: 'accepted', records: [{}] };
  const collect = o({ status: 'closed', dues_at: '2026-12-11T10:00:00Z', members: [waiting] });
  assert.deepEqual(pick(journey(collect, NOW)), [2, 'collect', null]);
  assert.deepEqual(pick(journey(collect, NOW + 4 * H)), [3, 'order', null]);
  assert.deepEqual(pick(journey(o({ status: 'closed', dues_at: '2026-12-11T10:00:00Z', members: [{ ...waiting, status: 'paid' }] }), NOW)), [3, 'order', null]);
  assert.deepEqual(pick(journey(o({ status: 'ordered' }), NOW)), [3, 'arrive', null]);
  assert.deepEqual(pick(journey(o({ status: 'arrived' }), NOW)), [4, 'handover', null]);
  assert.deepEqual(pick(journey(o({ status: 'done' }), NOW)), [5, 'done', null]);
  assert.deepEqual(pick(journey(o({ status: 'cancelled' }), NOW)), [0, 'cancelled', 'cancelled']);
});

test('canOrder : limite de paiement 6 h après dues_at', () => {
  const v = { dues_at: '2026-12-11T10:00:00Z', members: [{ status: 'accepted' }] };
  assert.equal(canOrder(v, Date.parse('2026-12-11T15:59:59Z')), false);
  assert.equal(canOrder(v, Date.parse('2026-12-11T16:00:00Z')), true);
  assert.equal(canOrder({ dues_at: null, members: [] }, NOW), false);
});

test('phrases et titres', () => {
  const t = (k, ...s) => [k, ...s].join('|');
  const f = { t, money: (c, cur) => `${c}${cur}`, when: d => new Date(d).toISOString(), closes: d => `C:${d}` };
  const pay = m({ status: 'closed', dues_at: '2026-12-11T10:00:00Z', me: { status: 'accepted', records: [{}], due_cents: 1800 } });
  const j = journey(pay, NOW);
  assert.equal(stepLine(j, pay, f), 'j_pay|1800GBP|org|2026-12-11T16:00:00.000Z');
  assert.equal(stepTitle(j, pay, t), 'jStepOf|3|jmPay');
  const gone = m({ status: 'cancelled', me: { status: 'accepted', records: [{}] } });
  assert.equal(stepTitle(journey(gone, NOW), gone, t), 'jOrderTitle|wax');
  const req = o({ members: [{ is_organiser: true, status: 'accepted', records: [] }, { status: 'requested', records: [{}] }, { status: 'accepted', records: [{ pending: true }] }] });
  assert.equal(stepLine(journey(req, NOW), req, f), 'j_review|2');
  const wc = m({ me: { status: 'accepted', records: [{}] } });
  assert.equal(stepLine(journey(wc, NOW), wc, f), `j_waitClose|C:${base.closes_at}`);
});

test('économie : port seul − ma part, affichée à la fin', () => {
  const t = (k, ...s) => [k, ...s].join('|');
  const f = { t, money: (c, cur) => `${c}${cur}`, when: String, closes: String };
  const done = m({ status: 'done', me: { status: 'handed', records: [{}], ship_cents: 1121, solo_ship_cents: 1362 } });
  assert.equal(saving(done), 241);
  assert.equal(stepLine(journey(done, NOW), done, f), 'j_doneSaved|241GBP');
  const none = m({ status: 'done', me: { status: 'handed', records: [{}], ship_cents: 1121, solo_ship_cents: null } });
  assert.equal(saving(none), null);
  assert.equal(stepLine(journey(none, NOW), none, f), 'j_done');
});
