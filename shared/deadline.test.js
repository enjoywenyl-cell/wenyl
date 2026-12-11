import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closesLabel, payDeadline, dateBounds, PAY_HOURS } from './deadline.js';

const now = Date.parse('2026-12-11T10:00:00Z');

test('plus de 48 h : date courte dans la langue et le fuseau donnés', () => {
  const l = closesLabel('2026-12-18T22:59:59Z', { now, locale: 'fr-FR', timeZone: 'Europe/Paris' });
  assert.deepEqual(Object.keys(l), ['date']);
  assert.match(l.date, /ven\.? 18 déc/);
});

test('48 h ou moins : heures restantes arrondies au-dessus, au moins 1', () => {
  assert.deepEqual(closesLabel('2026-12-12T00:00:00Z', { now }), { hours: 14 });
  assert.deepEqual(closesLabel('2026-12-11T10:10:00Z', { now }), { hours: 1 });
  assert.deepEqual(closesLabel('2026-12-11T09:00:00Z', { now }), { hours: 1 });
});

test('délai de paiement : 6 h après dues_at, rien sans dues_at', () => {
  assert.equal(PAY_HOURS, 6);
  assert.equal(payDeadline('2026-12-11T10:00:00Z').toISOString(), '2026-12-11T16:00:00.000Z');
  assert.equal(payDeadline(null), null);
});

test('calendrier : demain, J+7 par défaut, J+30', () => {
  assert.deepEqual(dateBounds(new Date(2026, 11, 11, 23, 30)), { min: '2026-12-12', def: '2026-12-18', max: '2027-01-10' });
});
