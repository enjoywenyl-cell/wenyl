# Parcours guidé et incitation — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Le panneau Wenyl dans Discogs devient une checklist en 5 étapes par rôle, les notifications suivent ces étapes, et la commande pousse à être au moins 4.

**Architecture:** Une fonction pure `journey(view)` (dans `shared/`, copiée dans `extension/shared/`) décide l'étape, la phrase et la date limite ; `panel.js` et `background.js` la lisent. Côté serveur, migration 0016 : `my_orders()` (toutes mes commandes, membre ou organisateur), `boosted_at` posé par la tâche de 10 min, et `order_view` expose `open_ship_cents`/`boosted_at`.

**Tech Stack:** Chrome MV3 (modules ES, shadow DOM, `chrome.storage`, `chrome.notifications`), Supabase Postgres (RPC `security definer`, `pg_cron`), tests `node --test`.

## Global Constraints

- Spec : `docs/superpowers/specs/2026-12-11-parcours-guide-incitation-design.md`.
- 4 langues (`en`, `de`, `es`, `fr`) ; `npm run i18n` doit afficher `i18n: complete`.
- `npm test` vert avant chaque commit.
- Pas de nouvelle dépendance.
- Fichiers de `extension/shared/` = copies de `shared/` via `npm run ext`, jamais édités à la main.
- Objectif de participants : 4.
- Relance : `status = 'open'`, `boosted_at is null`, `closes_at` entre now()+1 h et now()+48 h, ≤ 2 participations `requested`/`accepted`.
- Commits terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Ne rien pousser.

---

### Task 1: `journey.js` et `perHead`

**Files:**
- Create: `shared/journey.js`, `shared/journey.test.js`
- Modify: `shared/split.js` (ajout en fin), `shared/split.test.js` (ajout en fin), `package.json` (script `ext`)

**Interfaces:**
- Produces: `journey(v, now) → { role, index, key, due, ended }` ; `canOrder(v, now) → boolean` ; `stepLine(j, v, f) → string` avec `f = { t, money, when, closes }` ; `stepTitle(j, v, t) → string` ; `TITLES` ; `ACTION_KEYS` (Set) ; `perHead(shipCents, n) → int`.

- [ ] **Step 1: tests qui échouent** — `shared/journey.test.js`

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { journey, canOrder, stepLine, stepTitle } from './journey.js';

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
```

Ajouter en fin de `shared/split.test.js` :

```js
import { perHead } from './split.js';

test('perHead : port de l’ouverture divisé par le nombre de participants', () => {
  assert.equal(perHead(1121, 2), 561);
  assert.equal(perHead(1121, 4), 280);
  assert.equal(perHead(1121, 0), 1121);
});
```

- [ ] **Step 2: vérifier l'échec**

Run: `node --test shared/journey.test.js shared/split.test.js`
Expected: FAIL (`Cannot find module './journey.js'`, `perHead` non exporté).

- [ ] **Step 3: implémentation** — `shared/journey.js`

```js
// Parcours d'une commande (spec 2026-12-11 parcours §1) : étape en cours, phrase, date limite.
// Source unique du panneau (extension/content/panel.js) et des notifications (extension/background.js).
import { payDeadline } from './deadline.js';

export const TITLES = {
  member: ['jmPick', 'jmAccept', 'jmPay', 'jmShip', 'jmPickup'],
  organiser: ['joGather', 'joShares', 'joCollect', 'joOrder', 'joHandover'],
};
// Étapes où c'est à moi d'agir (compteur sur l'icône).
export const ACTION_KEYS = new Set(['pay', 'pickup', 'review', 'shares', 'collect', 'order', 'arrive', 'handover']);
const ENDED = { removed: 'removed', withdrawn: 'withdrawn', not_collected: 'notCollected' };
const pendingCount = v => (v.members ?? []).filter(x => !x.is_organiser
  && (x.status === 'requested' || (x.status === 'accepted' && (x.records ?? []).some(r => r.pending)))).length;

// Commande passable : 6 h après les montants, ou plus personne à attendre.
export const canOrder = (v, now = Date.now()) => !!v.dues_at
  && (now >= payDeadline(v.dues_at).getTime() || !(v.members ?? []).some(x => x.status === 'accepted'));

export function journey(v, now = Date.now()) {
  const role = v.is_organiser ? 'organiser' : 'member';
  const J = (index, key, due = null, ended = null) => ({ role, index, key, due, ended });
  const s = v.status;
  if (s === 'cancelled') return J(0, 'cancelled', null, 'cancelled');
  if (v.is_organiser) {
    if (s === 'open') return pendingCount(v) ? J(0, 'review') : J(0, 'gather', v.closes_at);
    if (s === 'closed' && !v.dues_at) return J(1, 'shares');
    if (s === 'closed') return canOrder(v, now) ? J(3, 'order') : J(2, 'collect', payDeadline(v.dues_at));
    if (s === 'ordered') return J(3, 'arrive');
    if (s === 'arrived') return J(4, 'handover');
    return J(5, 'done');
  }
  const st = v.me?.status;
  if (ENDED[st]) return J(0, ENDED[st], null, ENDED[st]);
  if (st === 'handed' || s === 'done') return J(5, 'done');
  if (s === 'open') {
    if (!st || !(v.me.records ?? []).length) return J(0, 'pick');
    return st === 'requested' ? J(1, 'waitAccept') : J(1, 'waitClose', v.closes_at);
  }
  if (!st) return J(0, 'notMember', null, 'notMember');
  if (s === 'closed') return st === 'paid' ? J(3, 'waitOrder') : v.dues_at ? J(2, 'pay', payDeadline(v.dues_at)) : J(2, 'waitShares');
  if (s === 'ordered') return J(3, 'shipping');
  return J(4, 'pickup');
}

// Phrase de l'étape. f = { t, money(cents, currency), when(date), closes(date) } : fournis par l'appelant (panneau ou service worker).
export function stepLine(j, v, f) {
  const org = v.organiser?.username ?? '';
  switch (j.key) {
    case 'waitAccept': case 'waitShares': case 'waitOrder': return f.t('j_' + j.key, org);
    case 'waitClose': case 'gather': return f.t('j_' + j.key, f.closes(v.closes_at));
    case 'pay': return f.t('j_pay', f.money(v.me?.due_cents ?? 0, v.currency), org, f.when(j.due));
    case 'collect': return f.t('j_collect', f.when(j.due));
    case 'review': return f.t('j_review', pendingCount(v));
    default: return f.t('j_' + j.key);
  }
}

// Titre de notification : « Étape 3/5 · Payer ma part », ou « Commande groupée · vendeur » en fin de parcours.
export const stepTitle = (j, v, t) => j.ended || j.index > 4
  ? t('jOrderTitle', v.seller) : t('jStepOf', j.index + 1, t(TITLES[j.role][j.index]));
```

Ajouter en fin de `shared/split.js` :

```js
// Port par tête si le port de l'ouverture était partagé à n (jauge d'incitation, spec parcours §5).
// ponytail: ignore le supplément par disque (sous-estime un peu à 4) ; affiner avec soloShip si l'écart se voit.
export const perHead = (shipCents, n) => Math.round(shipCents / Math.max(1, n));
```

`package.json`, script `ext` → :

```json
"ext": "mkdir -p extension/shared web/shared && cp shared/split.js shared/score.js shared/lines.js shared/deadline.js shared/journey.js extension/shared/ && cp shared/lines.js shared/deadline.js web/shared/"
```

- [ ] **Step 4: vérifier**

Run: `node --test shared/journey.test.js shared/split.test.js && npm run ext && npm test`
Expected: tout PASS ; `extension/shared/journey.js` existe.

- [ ] **Step 5: commit**

```bash
git add shared/journey.js shared/journey.test.js shared/split.js shared/split.test.js package.json extension/shared/
git commit -m "feat(parcours): étapes par rôle, phrases et port par tête

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: migration 0016 et test SQL

**Files:**
- Create: `supabase/migrations/0016_journey_boost.sql`, `supabase/tests/0004_boost.sql`
- Modify: `supabase/README.md` (ordre des migrations + test 0004)

**Interfaces:**
- Produces: RPC `my_orders() → jsonb` (tableau de codes) ; `order_view` ajoute `open_ship_cents`, `boosted_at` ; `nearby_orders` ajoute `boosted_at` ; colonne `open_orders.boosted_at`.

- [ ] **Step 1: migration** — `supabase/migrations/0016_journey_boost.sql`

Reprendre **à l'identique** `order_view` et `nearby_orders` de `0015_closes_at_lines.sql` (copier les deux fonctions entières), avec ces seuls ajouts :
- `order_view`, dans le premier `jsonb_build_object`, après `'lines', o.lines, 'tz', o.tz,` : `'open_ship_cents', o.open_ship_cents, 'boosted_at', o.boosted_at,`
- `nearby_orders`, après `'closes_at', o.closes_at, 'lines', o.lines,` : `'boosted_at', o.boosted_at,`

Le reste du fichier :

```sql
-- Parcours guidé et relance (spec 2026-12-11 parcours §4-5).
-- my_orders : toutes mes commandes en cours (organisateur ou participant), lues chaque minute par l'extension.
-- boosted_at : posé une fois quand une commande à 2 participants ou moins approche de la clôture.
alter table open_orders add column if not exists boosted_at timestamptz;

create or replace function my_orders() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(distinct o.code), '[]') from open_orders o
  left join participations pa on pa.order_id = o.id and pa.member = auth.uid()
  where (o.organiser = auth.uid() or pa.id is not null) and o.status not in ('done', 'cancelled')
$$;
revoke execute on function my_orders() from public, anon;
grant execute on function my_orders() to authenticated;

-- (order_view et nearby_orders copiées de 0015 avec les ajouts ci-dessus)

create or replace function auto_close_orders() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  update open_orders set reminded_at = now()
  where status = 'open' and reminded_at is null and closes_at <= now() + interval '24 hours' and closes_at > now();

  update open_orders o set boosted_at = now()
  where o.status = 'open' and o.boosted_at is null
    and o.closes_at between now() + interval '1 hour' and now() + interval '48 hours'
    and (select count(*) from participations pa where pa.order_id = o.id and pa.status in ('requested', 'accepted')) <= 2;

  with due as (
    select id from open_orders where status = 'open' and closes_at <= now() for update
  ), cleaned as (
    update participations pa set records = confirmed_records(pa.records)
    from due where pa.order_id = due.id and pa.status = 'accepted' returning pa.id
  ), dropped as (
    update participations pa set status = 'removed'
    from due where pa.order_id = due.id and pa.status = 'requested' returning pa.id
  )
  update open_orders o set status = 'closed', closed_at = now() from due where o.id = due.id;

  update open_orders set dues_reminded_at = now()
  where status = 'closed' and dues_at is null and dues_reminded_at is null and closed_at <= now() - interval '48 hours';

  update open_orders set status = 'cancelled'
  where status = 'closed' and dues_at is null and closed_at <= now() - interval '96 hours';
end $$;
revoke execute on function auto_close_orders() from public, anon, authenticated;

notify pgrst, 'reload schema';
```

- [ ] **Step 2: test SQL** — `supabase/tests/0004_boost.sql`

```sql
-- Relance et my_orders (migration 0016). SQL Editor ; tout est annulé à la fin.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'org4@test.local'),
  ('00000000-0000-0000-0000-0000000000f2', 'm4a@test.local'),
  ('00000000-0000-0000-0000-0000000000f3', 'm4b@test.local');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);
select upsert_profile('{"discogs_username":"org4_test","discogs_since":"2017-01-01","lat":48.8531,"lng":2.3691,"postcode":"75011"}');
select set_config('t.a', id::text, true) from open_order(jsonb_build_object('seller','boost-a','station','Bastille','postcode','75011',
  'lat',48.8531,'lng',2.3691,'close_date',(current_date + 5)::text,'tz','Europe/Paris','open_ship_cents',1121,
  'records','[{"listing_id":"1","title":"A","price_cents":1000}]'::jsonb));
select set_config('t.b', id::text, true) from open_order(jsonb_build_object('seller','boost-b','station','Bastille','postcode','75011',
  'lat',48.8531,'lng',2.3691,'close_date',(current_date + 5)::text,'tz','Europe/Paris',
  'records','[{"listing_id":"2","title":"B","price_cents":1000}]'::jsonb));

-- a. my_orders côté organisateur ; order_view expose open_ship_cents
do $$ begin
  if jsonb_array_length(my_orders()) <> 2 then raise exception 'FAIL a1: %', my_orders(); end if;
  if (order_view((select code from open_orders where id = current_setting('t.a')::uuid))->>'open_ship_cents')::int <> 1121 then
    raise exception 'FAIL a2: open_ship_cents absent';
  end if;
end $$;

-- b. commande B à 3 participations
reset role;
insert into profiles (id, discogs_username) values
  ('00000000-0000-0000-0000-0000000000f2', 'm4a_test'), ('00000000-0000-0000-0000-0000000000f3', 'm4b_test')
  on conflict (id) do nothing;
insert into participations (order_id, member, status, records) values
  (current_setting('t.b')::uuid, '00000000-0000-0000-0000-0000000000f2', 'accepted', '[]'),
  (current_setting('t.b')::uuid, '00000000-0000-0000-0000-0000000000f3', 'requested', '[]');

-- c. my_orders côté participant
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true);
do $$ begin
  if my_orders() <> jsonb_build_array((select code from open_orders where id = current_setting('t.b')::uuid)) then
    raise exception 'FAIL c: %', my_orders();
  end if;
end $$;
reset role;

-- d. A (1 participant) à 30 h : relancée une seule fois ; B (3) : non
update open_orders set closes_at = now() + interval '30 hours' where id in (current_setting('t.a')::uuid, current_setting('t.b')::uuid);
select auto_close_orders();
select set_config('t.boost', (select boosted_at::text from open_orders where id = current_setting('t.a')::uuid), true);
do $$ begin
  if current_setting('t.boost') = '' then raise exception 'FAIL d1: A non relancée'; end if;
  if (select boosted_at from open_orders where id = current_setting('t.b')::uuid) is not null then raise exception 'FAIL d2: B relancée'; end if;
end $$;
select auto_close_orders();
do $$ begin
  if (select boosted_at::text from open_orders where id = current_setting('t.a')::uuid) <> current_setting('t.boost') then raise exception 'FAIL d3: relance répétée'; end if;
end $$;

-- e. à 30 min de la clôture : pas de relance
update open_orders set boosted_at = null, closes_at = now() + interval '30 minutes' where id = current_setting('t.a')::uuid;
select auto_close_orders();
do $$ begin
  if (select boosted_at from open_orders where id = current_setting('t.a')::uuid) is not null then raise exception 'FAIL e: relance trop tardive'; end if;
end $$;

select 'ALL BOOST CHECKS PASSED' as result;
rollback;
```

Avant d'écrire le test, vérifier dans `0015` que `open_order` lit bien `open_ship_cents` depuis le JSON (ligne 56 : `(p->>'open_ship_cents')::int`) et dans `0001` les colonnes obligatoires de `profiles` ; ajuster l'`insert into profiles` si d'autres colonnes sont `not null` sans défaut.

- [ ] **Step 3: validation syntaxique**

Run: `python3 -c "import pglast,sys; [pglast.parse_sql(open(f).read()) for f in sys.argv[1:]]; print('ok')" supabase/migrations/0016_journey_boost.sql supabase/tests/0004_boost.sql` (pglast déjà utilisé pour 0015 ; sinon `pip install --user pglast`).
Expected: `ok`. Le test réel est lancé par LM dans le SQL Editor (Task 7).

- [ ] **Step 4: README** — dans `supabase/README.md`, ajouter `0016_journey_boost.sql` après `0015` dans l'ordre des migrations et `tests/0004_boost.sql` (attendu `ALL BOOST CHECKS PASSED`) après `0003`.

- [ ] **Step 5: commit**

```bash
git add supabase/migrations/0016_journey_boost.sql supabase/tests/0004_boost.sql supabase/README.md
git commit -m "feat(base): my_orders, relance à 48 h, port d'ouverture exposé

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: textes (4 langues)

**Files:**
- Create (temporaire, non commité) : `$SCRATCH/add-keys.mjs`
- Modify: `extension/_locales/{en,de,es,fr}/messages.json`

**Interfaces:**
- Produces: clés `jm*`, `jo*`, `j_*`, `jStepOf`, `jOrderTitle`, `jDetails`, `jGauge`, `jInvite`, `jInviteMsg`, `jBoostNearby`, `jBoostMember`, `hintPick`, `hintShares`, `hintOk`. Les `$1…$9` sont convertis en placeholders déclarés (format Chrome).

- [ ] **Step 1: script** — `add-keys.mjs` dans le scratchpad, lancé depuis la racine du dépôt :

```js
import { readFileSync, writeFileSync } from 'node:fs';
const K = {
  jmPick: ['Pick my records', 'Platten auswählen', 'Elegir mis discos', 'Choisir mes disques'],
  jmAccept: ['Get accepted', 'Angenommen werden', 'Ser aceptado', 'Être accepté'],
  jmPay: ['Pay my share', 'Meinen Anteil zahlen', 'Pagar mi parte', 'Payer ma part'],
  jmShip: ['Parcel on its way', 'Paket unterwegs', 'Paquete en camino', 'Colis en route'],
  jmPickup: ['Collect my records', 'Platten abholen', 'Recoger mis discos', 'Récupérer mes disques'],
  joGather: ['Gather neighbours', 'Nachbarn sammeln', 'Reunir vecinos', 'Réunir des participants'],
  joShares: ['Work out the shares', 'Anteile berechnen', 'Calcular las partes', 'Calculer les parts'],
  joCollect: ['Collect payments', 'Zahlungen einsammeln', 'Cobrar los pagos', 'Encaisser'],
  joOrder: ['Order and receive', 'Bestellen und empfangen', 'Pedir y recibir', 'Commander et recevoir'],
  joHandover: ['Hand over the records', 'Platten übergeben', 'Entregar los discos', 'Remettre les disques'],
  j_pick: ['Tick records from this seller in your wantlist or shop. Nothing to pay now.',
    'Markiere Platten dieses Verkäufers in deiner Wantlist oder seinem Shop. Jetzt nichts zu zahlen.',
    'Marca discos de este vendedor en tu lista de deseos o su tienda. Nada que pagar ahora.',
    "Coche des disques de ce vendeur dans ta liste d'envies ou sa boutique. Rien à payer maintenant."],
  j_waitAccept: ['Waiting for $1 to accept your request.', 'Warte darauf, dass $1 deine Anfrage annimmt.',
    'Esperando a que $1 acepte tu solicitud.', 'En attente : $1 doit accepter ta demande.'],
  j_waitClose: ["You're in. $1.", 'Du bist dabei. $1.', 'Estás dentro. $1.', 'Tu es dans la commande. $1.'],
  j_waitShares: ['Order closed. $1 is working out the shares.', 'Bestellung geschlossen. $1 berechnet die Anteile.',
    'Pedido cerrado. $1 está calculando las partes.', 'Commande clôturée. $1 calcule les parts.'],
  j_pay: ['Pay $1 to $2 before $3.', 'Zahle $1 an $2 bis $3.', 'Paga $1 a $2 antes del $3.', 'Paie $1 à $2 avant $3.'],
  j_waitOrder: ['Paid. $1 will order from the seller soon.', 'Bezahlt. $1 bestellt bald beim Verkäufer.',
    'Pagado. $1 hará el pedido pronto.', 'Payé. $1 commande bientôt chez le vendeur.'],
  j_shipping: ['Ordered: the parcel is on its way.', 'Bestellt: Das Paket ist unterwegs.',
    'Pedido hecho: el paquete está en camino.', 'Commande passée, le colis est en route.'],
  j_pickup: ['The parcel has arrived! Collect your records with your handover code.',
    'Das Paket ist da! Hol deine Platten mit deinem Übergabecode ab.',
    '¡El paquete ha llegado! Recoge tus discos con tu código de entrega.',
    'Le colis est arrivé ! Récupère tes disques avec ton code de remise.'],
  j_review: ['$1 request(s) to review below.', '$1 Anfrage(n) unten zu prüfen.', '$1 solicitud(es) por revisar abajo.',
    '$1 demande(s) à valider ci-dessous.'],
  j_gather: ['Invite neighbours to share the shipping. $1.', 'Lade Nachbarn ein, um das Porto zu teilen. $1.',
    'Invita a vecinos a compartir el envío. $1.', 'Invite des voisins à partager le port. $1.'],
  j_shares: ["Order closed. Work out everyone's share in your Discogs cart.",
    'Bestellung geschlossen. Berechne die Anteile in deinem Discogs-Warenkorb.',
    'Pedido cerrado. Calcula las partes en tu carrito de Discogs.',
    'Commande clôturée. Calcule les parts dans ton panier Discogs.'],
  j_collect: ['Tick payments as they come in, until $1.', 'Hake Zahlungen ab, sobald sie eingehen, bis $1.',
    'Marca los pagos a medida que llegan, hasta el $1.', "Coche les paiements reçus, jusqu'à $1."],
  j_order: ['Place the order on Discogs and enter its number.', 'Gib die Bestellung bei Discogs auf und trage ihre Nummer ein.',
    'Haz el pedido en Discogs e introduce su número.', 'Passe la commande sur Discogs et note son numéro.'],
  j_arrive: ['Ordered. Let everyone know when the parcel arrives.', 'Bestellt. Sag Bescheid, wenn das Paket ankommt.',
    'Pedido hecho. Avisa cuando llegue el paquete.', 'Commande passée. Préviens quand le colis arrive.'],
  j_handover: ["Hand over the records using each participant's code.", 'Übergib die Platten mit dem Code jedes Teilnehmers.',
    'Entrega los discos con el código de cada participante.', 'Remets les disques avec le code de chaque participant.'],
  j_done: ['All done. Thanks!', 'Alles erledigt. Danke!', 'Todo listo. ¡Gracias!', 'Commande terminée. Merci !'],
  j_removed: ["Your request wasn't accepted for this order.", 'Deine Anfrage wurde für diese Bestellung nicht angenommen.',
    'Tu solicitud no fue aceptada para este pedido.', "Ta demande n'a pas été retenue pour cette commande."],
  j_withdrawn: ['You left this order.', 'Du hast diese Bestellung verlassen.', 'Has salido de este pedido.', 'Tu as quitté cette commande.'],
  j_notCollected: ['Records not collected.', 'Platten nicht abgeholt.', 'Discos no recogidos.', 'Disques non récupérés.'],
  j_cancelled: ['Order cancelled: nothing to pay.', 'Bestellung storniert: nichts zu zahlen.', 'Pedido cancelado: nada que pagar.',
    'Commande annulée, rien à payer.'],
  j_notMember: ['This order is no longer open.', 'Diese Bestellung ist nicht mehr offen.', 'Este pedido ya no está abierto.',
    "Cette commande n'est plus ouverte."],
  jStepOf: ['Step $1/5 · $2', 'Schritt $1/5 · $2', 'Paso $1/5 · $2', 'Étape $1/5 · $2'],
  jOrderTitle: ['Group order · $1', 'Sammelbestellung · $1', 'Pedido conjunto · $1', 'Commande groupée · $1'],
  jDetails: ['Details', 'Einzelheiten', 'Detalles', 'Détails'],
  jGauge: ['With $1: ~$2 shipping each · with 4: ~$3', 'Zu $1: ~$2 Porto pro Person · zu 4: ~$3',
    'Con $1: ~$2 de envío cada uno · con 4: ~$3', 'À $1 : ~$2 de port chacun · à 4 : ~$3'],
  jInvite: ['Invite a neighbour', 'Nachbarn einladen', 'Invitar a un vecino', 'Inviter un voisin'],
  jInviteMsg: ["I'm putting together a group order from $1, pick-up at $2 ($3). Join in to share the shipping: $4",
    'Ich mache eine Sammelbestellung bei $1, Abholung an $2 ($3). Mach mit und teil dir das Porto: $4',
    'Estoy haciendo un pedido conjunto a $1, recogida en $2 ($3). Únete para compartir el envío: $4',
    'Je fais une commande groupée chez $1, retrait à $2 ($3). Rejoins-nous pour partager le port : $4'],
  jBoostNearby: ['Neighbours wanted at $1 · $2', 'Nachbarn gesucht bei $1 · $2', 'Se buscan vecinos en $1 · $2',
    'Il manque des voisins chez $1 · $2'],
  jBoostMember: ['Invite a neighbour: with 4, shipping drops to ~$1 each.', 'Lade Nachbarn ein: Zu viert sinkt das Porto auf ~$1 pro Person.',
    'Invita a un vecino: con 4, el envío baja a ~$1 cada uno.', 'Invite un voisin : à 4, le port passe à ~$1 chacun.'],
  hintPick: ['Add this record to the group order', 'Füge diese Platte zur Sammelbestellung hinzu',
    'Añade este disco al pedido conjunto', 'Ajoute ce disque à la commande'],
  hintShares: ["Work out everyone's share here", 'Berechne hier die Anteile', 'Calcula aquí las partes de cada uno',
    'Calcule ici la part de chacun'],
  hintOk: ['OK', 'OK', 'OK', 'OK'],
};
['en', 'de', 'es', 'fr'].forEach((l, i) => {
  const path = `extension/_locales/${l}/messages.json`;
  const json = JSON.parse(readFileSync(path, 'utf8'));
  for (const [key, vals] of Object.entries(K)) {
    const nums = [...new Set([...vals[i].matchAll(/\$(\d)/g)].map(m => m[1]))];
    const e = { message: vals[i].replace(/\$(\d)/g, '$P$1$') };
    if (nums.length) e.placeholders = Object.fromEntries(nums.map(n => [`p${n}`, { content: `$${n}` }]));
    json[key] = e;
  }
  writeFileSync(path, JSON.stringify(json, null, 2) + '\n');
});
```

- [ ] **Step 2: lancer et vérifier**

Run: `node "$SCRATCH/add-keys.mjs" && npm run i18n && node -e "const m=require('./extension/_locales/fr/messages.json');console.log(m.j_pay)"`
Expected: `i18n: complete` ; `{ message: 'Paie $P1$ à $P2$ avant $P3$.', placeholders: { p1: { content: '$1' }, ... } }`.

- [ ] **Step 3: commit**

```bash
git add extension/_locales
git commit -m "i18n(parcours): étapes, jauge, invitation, relance, repères

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: le panneau devient une checklist

**Files:**
- Modify: `extension/content/panel.js`, `extension/ui.css`

**Interfaces:**
- Consumes: `journey`, `stepLine`, `TITLES` (Task 1), `perHead` (Task 1), `order_view.open_ship_cents` (Task 2), clés Task 3.
- Produces: `chrome.storage.local.activeOrder = { code, key }` (lu par Task 5).

- [ ] **Step 1: imports et constantes** — dans `panel.js`, remplacer les lignes `STEPS` / `STEP_KEYS` et la fonction `steps` par :

```js
import { journey, stepLine, TITLES } from '../shared/journey.js';
import { perHead } from '../shared/split.js';

const F = { t, money, when: d => when(d), closes: closesText };
const lastIndex = new Map(); // code → index affiché, pour animer l'étape franchie
```

(et supprimer `STEPS`, `STEP_KEYS`, `steps`). `when` est déjà défini dans le fichier ; `F` doit être déclaré après lui.

- [ ] **Step 2: checklist, jauge, invitation** — ajouter après `place` :

```js
// Jauge vers 4 participants : port de l'ouverture partagé à n, puis à 4 (spec parcours §5).
function gauge(v) {
  if (v.status !== 'open' || v.open_ship_cents == null) return '';
  if (v.free_shipping_threshold_cents != null && v.counts.goods_cents >= v.free_shipping_threshold_cents) return '';
  const k = Math.max(1, v.counts.members), m = c => money(c, v.currency);
  return `<div class="wy-gauge"><i style="width:${Math.min(k, 4) * 25}%"></i></div>
    <span class="wy-muted">${t('jGauge', k, m(perHead(v.open_ship_cents, k)), m(perHead(v.open_ship_cents, 4)))}</span>`;
}
const invite = () => `<button class="wy-btn sec" type="button" data-invite>${t('jInvite')}</button>`;

// Bouton principal (ou rien : la phrase dit qui on attend) de l'étape en cours.
function action(j, v) {
  switch (j.key) {
    case 'pick': return `<a class="wy-btn" href="${shop(v, '/mywants')}">${t('pickWants')}</a>
      <a class="wy-btn sec" href="${shop(v, '/profile')}">${t('pickShop')}</a>${gauge(v)}`;
    case 'waitAccept': return gauge(v);
    case 'waitClose': return gauge(v) + invite();
    case 'gather': return gauge(v) + invite() + `<a class="wy-btn sec" href="/sell/cart/">${t('closeInCart')}</a>`;
    case 'pay': return amounts(v);
    case 'pickup': return `<a class="wy-btn" href="${WEB_URL}/o/${v.code}" target="_blank" rel="noopener">${t('myHandoverCode')}</a>`;
    case 'shares': return `<a class="wy-btn" href="/sell/cart/">${t('computeShares')}</a>`;
    case 'order': return `<label class="wy-muted">${t('orderId')}<input type="text" data-oid></label>
      <button class="wy-btn" type="button" data-ordered>${t('saveOrderId')}</button>`;
    case 'arrive': return `<button class="wy-btn" type="button" data-arrived>${t('markArrived')}</button>`;
    case 'handover': return `<a class="wy-btn" href="${WEB_URL}/o/${v.code}" target="_blank" rel="noopener">${t('handoverOnPhone')}</a>`;
    default: return '';
  }
}

function checklist(v, j) {
  if (j.ended) return `<p class="wy-ended">${stepLine(j, v, F)}</p>`;
  const jumped = (lastIndex.get(v.code) ?? j.index) < j.index;
  lastIndex.set(v.code, j.index);
  const items = TITLES[j.role].map((k, i) => {
    if (i < j.index) return `<li class="done${jumped && i === j.index - 1 ? ' just' : ''}">${t(k)}</li>`;
    if (i > j.index) return `<li>${t(k)}</li>`;
    return `<li class="on"><b>${t(k)}</b><p>${stepLine(j, v, F)}</p>${action(j, v)}</li>`;
  }).join('');
  return `<div class="wy-prog" role="progressbar" aria-valuemin="0" aria-valuemax="5" aria-valuenow="${j.index}">
      <i style="width:${j.index * 20}%"></i></div>
    <ol class="wy-check">${items}</ol>${j.index > 4 ? `<p class="wy-good">${stepLine(j, v, F)}</p>` : ''}`;
}
```

- [ ] **Step 3: détails sans doublons** — dans `member(v)` : supprimer les branches qui rendent un bouton principal ou un montant (le `return` de la branche `!inside` avec `pickWants`/`pickShop`, la ligne `closed … amounts(v)` et la ligne `arrived … myHandoverCode`) ; garder la liste « Mes disques » avec ses boutons retirer, et `withdraw` quand `open`. Résultat :

```js
function member(v) {
  const me = v.me;
  if (!me || !(me.records ?? []).length) return '';
  const open = v.status === 'open' && ['requested', 'accepted'].includes(me.status);
  const recs = me.records.map(r => `<div><span>${esc(r.title)}${r.pending ? ` <i class="wy-chip wait">${t('waiting')}</i>` : ''}</span>
    <span>${r.price_cents ? money(r.price_cents, v.currency) : ''}${open && (me.status === 'requested' || r.pending)
      ? ` <button class="wy-btn sec wy-sm" type="button" data-unrec="${esc(r.listing_id)}">${t('removeRecord')}</button>` : ''}</span></div>`).join('');
  return `<b>${t('myRecords')}</b><div class="wy-list">${recs}</div>
    ${open ? `<button class="wy-btn sec" type="button" data-withdraw>${t('withdraw')}</button>` : ''}`;
}
```

Dans `organiser(v)` : supprimer tout le bloc `let next = '' … if (v.status === 'arrived') next = …` et retourner seulement `` `<div class="wy-list">${rows}</div>` `` (les boutons accepter/refuser/payé restent dans `rows`).

- [ ] **Step 4: `draw`** — remplacer le contenu de `.wy-b` et mémoriser l'étape :

```js
  const j = v ? journey(v) : null;
  if (j) chrome.storage.local.set({ activeOrder: { code: v.code, key: j.key } });
  const open = j && ['review', 'collect'].includes(j.key) ? ' open' : '';
  const detail = v ? (v.is_organiser ? organiser(v) : member(v)) : '';
```

et dans le gabarit :

```js
    <div class="wy-b">${!v ? `<p>${t('genericError')}</p>` : `${place(v)}${checklist(v, j)}
      ${detail ? `<details class="wy-details"${open}><summary>${t('jDetails')}</summary>${detail}</details>` : ''}
      <a class="wy-muted" href="${WEB_URL}/o/${v.code}" target="_blank" rel="noopener">${t('openOnWenyl')}</a>`}
```

- [ ] **Step 5: invitation** — dans `bind`, après le gestionnaire `[data-copy]` :

```js
  root.querySelectorAll('[data-invite]').forEach(b => {
    b.onclick = async () => {
      const msg = t('jInviteMsg', v.seller, v.station ?? '', closesText(v.closes_at), `${WEB_URL}/o/${v.code}`);
      await navigator.clipboard.writeText(msg).catch(() => {});
      b.textContent = t('copied');
    };
  });
```

- [ ] **Step 6: styles** — ajouter à `extension/ui.css` (supprimer les règles `.wy-steps` devenues inutiles) :

```css
.wy-prog,.wy-gauge{height:6px;background:#E6E1D6;margin:10px 0 4px}
.wy-prog i,.wy-gauge i{display:block;height:100%;background:var(--hot);transition:width .3s}
.wy-gauge i{background:var(--ink)}
.wy-check{list-style:none;margin:8px 0;padding:0;display:grid;gap:6px;counter-reset:s}
.wy-check li{counter-increment:s;display:grid;gap:6px;padding:8px 10px 8px 34px;position:relative;color:#9A958A}
.wy-check li::before{content:counter(s);position:absolute;left:8px;top:8px;width:18px;height:18px;border:2px solid currentColor;
  border-radius:50%;font:700 11px/14px system-ui;text-align:center}
.wy-check li.done{color:var(--ink)}
.wy-check li.done::before{content:'✓';background:#2E7D4F;border-color:#2E7D4F;color:#fff}
.wy-check li.just::before{animation:wy-pop .3s ease-out}
.wy-check li.on{color:var(--ink);border:2px solid var(--ink);background:#fff}
.wy-check li.on::before{background:var(--ink);color:var(--paper)}
.wy-check li.on p{margin:0}
.wy-details summary{cursor:pointer;font-weight:700;margin:8px 0}
.wy-ended{padding:10px;border:2px solid var(--ink)}
@keyframes wy-pop{from{transform:scale(.4)}to{transform:scale(1)}}
@media (prefers-reduced-motion:reduce){.wy-check li.just::before,.wy-prog i{animation:none;transition:none}}
```

- [ ] **Step 7: vérifier** — rendu hors navigateur, comme pour 0.5.0 (`extension/test/*.node.test.js` utilisent linkedom). Ajouter `extension/test/panel.node.test.js` s'il n'existe pas un test de panneau ; sinon l'étendre. Le test charge `panel.js` avec des stubs `chrome`, `rpc` et `onOrder` (reprendre ceux du test existant de 0.5.0 : `grep -l panel extension/test/`) et vérifie pour 4 vues (participant `pick`, participant `pay`, organisateur `review`, organisateur `order`) :
  - un seul `li.on` ;
  - nombre de `li.done` = `index` ;
  - `pay` contient le montant ; `review` a `<details … open>` ; `order` contient `[data-ordered]`.

Run: `npm test`
Expected: PASS.

- [ ] **Step 8: commit**

```bash
git add extension/content/panel.js extension/ui.css extension/test/
git commit -m "feat(panneau): checklist en 5 étapes, jauge et invitation

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: repères sur les pages Discogs

**Files:**
- Create: `extension/lib/hint.js`
- Modify: `extension/content/listings.js`, `extension/content/cart.js`, `extension/ui.css`

**Interfaces:**
- Consumes: `activeOrder` (Task 4), clés `hintPick`, `hintShares`, `hintOk`.
- Produces: `hint(el, code, key, text)`.

- [ ] **Step 1: `extension/lib/hint.js`**

```js
// Repère d'une ligne sur un bouton de l'extension (spec parcours §3).
// Seulement pour la commande et l'étape affichées en dernier dans le panneau ; une fois, puis plus jamais.
import { t } from './format.js';

export async function hint(el, code, key, text) {
  if (!el) return;
  const { activeOrder, hintsSeen = [] } = await chrome.storage.local.get(['activeOrder', 'hintsSeen']);
  const id = `${code}:${key}`;
  if (activeOrder?.code !== code || activeOrder.key !== key || hintsSeen.includes(id)) return;
  el.classList.add('wy-ring');
  const tip = document.createElement('span');
  tip.className = 'wy-hint';
  tip.setAttribute('role', 'note');
  tip.innerHTML = `<span></span><button type="button">${t('hintOk')}</button>`;
  tip.firstChild.textContent = text;
  el.after(tip);
  const done = async () => {
    el.classList.remove('wy-ring');
    tip.remove();
    const { hintsSeen: seen = [] } = await chrome.storage.local.get('hintsSeen');
    await chrome.storage.local.set({ hintsSeen: [...seen, id].slice(-200) });
  };
  tip.querySelector('button').onclick = e => { e.preventDefault(); e.stopPropagation(); done(); };
  el.addEventListener('click', done, { once: true });
}
```

- [ ] **Step 2: `listings.js`** — `import { hint } from '../lib/hint.js';` ; variable de module `let hinted = false;` ; dans `mount`, à la fin de `draw` (après le `b.onclick = …`) :

```js
    if (!hinted && b.hasAttribute('data-add')) { hinted = true; hint(b, o.code, 'pick', t('hintPick')); }
```

- [ ] **Step 3: `cart.js`** — `import { hint } from '../lib/hint.js';` ; dans `managePanel`, juste après `const btn = p.querySelector('[data-act=close]');` :

```js
  if (v.status === 'closed' && !v.dues_at) hint(btn, code, 'shares', t('hintShares'));
```

- [ ] **Step 4: styles** (`extension/ui.css`)

```css
.wy-ring{outline:3px solid var(--hot);outline-offset:3px;animation:wy-ring 1.6s ease-in-out 3}
.wy-hint{display:flex;align-items:center;gap:8px;margin-top:6px;padding:6px 8px;background:var(--hot);color:#fff;font:600 12px/1.3 system-ui}
.wy-hint button{appearance:none;border:1px solid #fff;background:transparent;color:#fff;font:700 11px system-ui;padding:2px 8px;cursor:pointer}
@keyframes wy-ring{50%{outline-offset:6px}}
@media (prefers-reduced-motion:reduce){.wy-ring{animation:none}}
```

- [ ] **Step 5: vérifier** — test linkedom `extension/test/hint.node.test.js` : stub `chrome.storage.local` en mémoire ; `activeOrder = {code:'A', key:'pick'}` → un `.wy-hint` est inséré ; clic sur OK → retiré et `hintsSeen` contient `A:pick` ; second appel → rien. `activeOrder.key = 'pay'` → rien.

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: commit**

```bash
git add extension/lib/hint.js extension/content/listings.js extension/content/cart.js extension/ui.css extension/test/
git commit -m "feat(repères): bulle sur « Ajouter » et « Calculer les parts »

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: notifications par étape et relance

**Files:**
- Modify: `extension/background.js`

**Interfaces:**
- Consumes: `my_orders` (Task 2), `journey`, `stepLine`, `stepTitle`, `ACTION_KEYS`, `perHead` (Task 1), `boosted_at` (Task 2), clés Task 3.

- [ ] **Step 1: traducteur synchrone** — remplacer `tr` par :

```js
import { journey, stepLine, stepTitle, ACTION_KEYS } from './shared/journey.js';
import { perHead } from './shared/split.js';

const LOCALES = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' };
// Même résultat que format.js (langue choisie dans le popup, sinon celle de Chrome) ; format.js ne se charge pas dans le service worker.
async function translator() {
  const { lang } = await chrome.storage.local.get('lang');
  const dict = LOCALES[lang] ? await (await fetch(chrome.runtime.getURL(`_locales/${lang}/messages.json`))).json() : null;
  const t = (key, ...subs) => {
    if (!dict) return chrome.i18n.getMessage(key, subs.map(String));
    const e = dict[key];
    if (!e) return '';
    let m = e.message;
    for (const [name, { content }] of Object.entries(e.placeholders ?? {})) m = m.replaceAll(`$${name.toUpperCase()}$`, content);
    return m.replace(/\$(\d)/g, (_, i) => String(subs[i - 1] ?? ''));
  };
  const loc = LOCALES[lang] ?? LOCALES[chrome.i18n.getUILanguage().slice(0, 2)] ?? 'en-GB';
  return {
    t,
    money: (c, cur) => new Intl.NumberFormat(loc, { style: 'currency', currency: cur, maximumFractionDigits: c % 100 ? 2 : 0 }).format(c / 100),
    when: d => new Date(d).toLocaleString(loc, { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    closes: d => t('closesOn', new Date(d).toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short' })),
  };
}
const tr = async (key, ...subs) => (await translator()).t(key, ...subs);
const notify = (code, title, message, priority = 1) => chrome.notifications.create(
  'wy-' + code + '-' + Math.random().toString(36).slice(2, 6),
  { type: 'basic', iconUrl: 'icons/icon-128.png', title, message, priority });
```

- [ ] **Step 2: relance aux voisins** — dans `refresh()`, avant le `chrome.storage.local.set({ notified: … })` :

```js
  // Relance (spec parcours §5) : seulement pour une commande déjà notifiée une première fois.
  const f = await translator();
  const boosted = fresh.filter(o => o.boosted_at && notified.includes(o.code) && !notified.includes(o.code + ':boost'));
  for (const o of boosted) notify(o.code, f.t('jBoostNearby', o.seller, f.closes(o.closes_at)), `${o.station ? 'Ⓜ ' + o.station + ' · ' : ''}${o.km} km`);
```

et ajouter `...boosted.map(o => o.code + ':boost')` dans la liste enregistrée dans `notified`.

- [ ] **Step 3: `track()`** — remplacer `todo()` par :

```js
// Toutes mes commandes, chaque minute : une notification par changement d'étape (spec parcours §4),
// plus les demandes et ajouts à valider de l'organisateur (une par élément, comme avant).
// ponytail: un order_view par commande en cours ; passer à un RPC groupé si un compte en suit beaucoup.
async function track() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return;
  const codes = await rpc('my_orders').catch(() => null);
  if (!codes) return;
  const f = await translator();
  const { stepSeen, todoNotified = [] } = await chrome.storage.local.get(['stepSeen', 'todoNotified']);
  const first = !stepSeen, seen = {}, items = [];
  let todo = 0;
  for (const code of codes) {
    const v = await rpc('order_view', { p_code: code }).catch(() => null);
    if (!v) continue;
    const j = journey(v);
    if (ACTION_KEYS.has(j.key)) todo++;
    seen[code] = j.key;
    if (!first && stepSeen[code] !== j.key && j.key !== 'review') notify(code, stepTitle(j, v, f.t), stepLine(j, v, f), 2);
    const boostKey = code + ':boost';
    seen[boostKey] = stepSeen?.[boostKey] ?? (v.boosted_at ? 1 : undefined);
    if (!first && v.boosted_at && !stepSeen[boostKey] && v.open_ship_cents != null && ['waitClose', 'gather', 'waitAccept'].includes(j.key)) {
      notify(code, f.t('jOrderTitle', v.seller), f.t('jBoostMember', f.money(perHead(v.open_ship_cents, 4), v.currency)));
    }
    if (!v.is_organiser || v.status !== 'open') continue;
    for (const m of v.members ?? []) {
      if (m.is_organiser) continue;
      if (m.status === 'requested') items.push({ key: `${code}:${m.id}:req:${m.records.length}`, v, m, n: m.records.length });
      const wait = m.status === 'accepted' ? m.records.filter(r => r.pending) : [];
      if (wait.length) items.push({ key: `${code}:${m.id}:add:${wait.map(r => r.listing_id).join(',')}`, v, m, n: wait.length });
    }
  }
  for (const it of items.filter(it => !todoNotified.includes(it.key))) {
    notify(it.v.code, f.t('todoTitle', it.v.seller), f.t(it.key.includes(':add:') ? 'todoAdd' : 'todoRequest', it.m.username ?? '?', it.n), 2);
  }
  await chrome.storage.local.set({
    stepSeen: seen, todo,
    todoNotified: [...new Set([...todoNotified, ...items.map(it => it.key)])].slice(-300),
  });
  badge();
}
```

Note : `stepSeen` ne garde que les commandes encore en cours (pas de croissance sans fin).

- [ ] **Step 4: brancher** — remplacer `'todo'` par `'track'` dans `chrome.alarms.create` et le listener `onAlarm`, `todo()` par `track()` dans `setup`. Le clic sur notification (`id.slice(3).split('-')[0]`) reste valable avec les nouveaux identifiants `wy-<code>-xxxx`. Dans `refresh()`, `await tr('notifTitle')` reste tel quel (`tr` existe toujours).

- [ ] **Step 5: vérifier** — test linkedom `extension/test/track.node.test.js` : stubs `chrome` (storage en mémoire, `notifications.create` qui enregistre, `action.*`, `alarms`, `runtime`, `i18n.getMessage = k => k`), `api` et `rpc` remplacés via un import map de test — si `background.js` n'est pas importable sans réseau, extraire `track` dans `extension/lib/track.js` (exporte `track(deps)` avec `rpc`, `getSession`, `notify`) et le tester seul. Cas :
  1. premier passage : 0 notification, `stepSeen` rempli ;
  2. la commande passe `waitClose` → `pay` : 1 notification dont le titre contient `jStepOf` ;
  3. même état au passage suivant : 0 notification ;
  4. `boosted_at` posé sur une commande `waitClose` : 1 notification `jBoostMember`, une seule fois.

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: commit**

```bash
git add extension/background.js extension/lib/ extension/test/
git commit -m "feat(notifications): une par étape, relance des commandes à deux

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: version, vérification, livraison à LM

**Files:**
- Modify: `extension/manifest.json` (`"version": "0.6.0"`)

- [ ] **Step 1:** version 0.6.0.
- [ ] **Step 2: vérification complète**

Run: `npm run ext && git status --short extension/shared && npm test && npm run i18n`
Expected: aucune différence dans `extension/shared` (copies à jour), tous les tests PASS, `i18n: complete`.

- [ ] **Step 3: commit**

```bash
git add extension/manifest.json
git commit -m "chore(extension): 0.6.0

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 4: remettre à LM** (règle « SQL à lancer = code dans le message ») :
  1. contenu complet de `0016_journey_boost.sql` dans le message + `pbcopy`, à lancer dans le SQL Editor de wenyl-test ;
  2. contenu complet de `tests/0004_boost.sql`, attendu `ALL BOOST CHECKS PASSED` ;
  3. pas de redéploiement de `notify` (aucun e-mail ne change) ;
  4. recharger l'extension (0.6.0) et refaire le parcours à 2 comptes : checklist à chaque étape, une notification par étape, repères `pick` et `shares`, « Inviter un voisin », relance en forçant `update open_orders set closes_at = now() + interval '30 hours', boosted_at = null where code = '…'` puis `select auto_close_orders();`.
