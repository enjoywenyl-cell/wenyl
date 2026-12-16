import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notifyEmail, authTemplate, LANGS, COPY } from './email.js';

const v = { seller: 'Bad<b>Seller', url: 'https://w.app/o/X', home: 'https://w.app', amount: '12 €', time: 'mar. 9' };

test('chaque notification se rend dans chaque langue, sans variable oubliée', () => {
  for (const lang of LANGS) for (const k of ['request', 'accepted', 'closed', 'arrived', 'message', 'nearby', 'reminder', 'autoClosed', 'duesReminder', 'postponed', 'cancelled']) {
    const e = notifyEmail(k, lang, v);
    for (const s of [e.subject, e.html, e.text]) assert.doesNotMatch(s, /\{\w+\}|\*\*/, `${lang}/${k}`);
    assert.match(e.html, /href="https:\/\/w\.app\/o\/X"/);
    assert.ok(!e.html.includes('<b>Seller'), 'vendeur échappé');
    assert.ok(e.text.includes('https://w.app/o/X'));
  }
  assert.ok(notifyEmail('closed', 'fr', v).html.includes('12 €'));
});

test('langue inconnue → anglais', () => assert.equal(notifyEmail('message', 'it', v).subject, notifyEmail('message', 'en', v).subject));

test('mêmes clés dans les 4 langues (pas de copie anglaise)', () => {
  const keys = o => Object.entries(o).map(([k, x]) => typeof x === 'object' && !Array.isArray(x) ? `${k}{${keys(x)}}` : k).sort().join();
  for (const l of LANGS) { assert.equal(keys(COPY[l]), keys(COPY.en), l); if (l !== 'en') assert.notEqual(COPY[l].welcome.title, COPY.en.welcome.title); }
});

test('templates Supabase : code, lien, branches équilibrées', () => {
  for (const k of ['welcome', 'magic']) {
    const t = authTemplate(k, 'https://w.app');
    assert.equal((t.html.match(/\{\{ if /g) ?? []).length, (t.html.match(/\{\{ end \}\}/g) ?? []).length);
    assert.equal((t.html.match(/\{\{ \.Token \}\}/g) ?? []).length, 4);
    assert.ok(t.subject.includes('{{ .Token }}') && t.subject.length < 260 && (t.subject.match(/\{\{if /g) ?? []).length === (t.subject.match(/\{\{end\}\}/g) ?? []).length);
    assert.equal((t.html.match(/https:\/\/w\.app\/auth\?th=\{\{ \.TokenHash \}\}&amp;r=\{\{ \.RedirectTo \}\}/g) ?? []).length, 4);
    assert.doesNotMatch(t.html, /ConfirmationURL/);
  }
});

test('aucun guillemet double dans un attribut style (casse le HTML)', () => {
  assert.doesNotMatch(notifyEmail('accepted', 'fr', v).html, /"(Helvetica Neue|SF Mono)"/);
});

test('clôture : ligne d’économie seulement si fournie', () => {
  const base = { seller: 'S', url: 'https://x/o/A', home: 'https://x', amount: '12 €' };
  assert.match(notifyEmail('closed', 'fr', { ...base, solo: '8 €', saved: '5 €' }).text, /tu économises 5 €/);
  assert.doesNotMatch(notifyEmail('closed', 'fr', base).text, /économises/);
});

test('report : la nouvelle date apparaît', () => {
  assert.ok(notifyEmail('postponed', 'fr', { ...v, time: 'sam. 26 déc.' }).html.includes('sam. 26 déc.'));
});
