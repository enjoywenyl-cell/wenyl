# Panneau Discogs, échéance, lignes de métro — plan d'implémentation

> **Pour les agents :** sous-skill requis : superpowers:subagent-driven-development (recommandé) ou superpowers:executing-plans, tâche par tâche. Les étapes sont des cases à cocher (`- [ ]`).

**Objectif :** rejoindre et suivre une commande sans quitter Discogs, donner une date de clôture à chaque commande, afficher les lignes de métro du point de retrait.

**Architecture :** deux modules purs partagés (`shared/lines.js`, `shared/deadline.js`) copiés dans l'extension et le site par `npm run ext`. Une migration `0015` ajoute échéance, report, `dues_at`, lignes et la clôture automatique (`pg_cron`). Un nouveau script de contenu `panel.js` affiche la commande dans Discogs ; tous les liens « Voir la commande » deviennent `#wenyl=<code>`.

**Stack :** extension Chrome MV3 (modules ES, shadow DOM, sans framework), Supabase (Postgres, RPC `security definer`, `pg_cron`, Edge Function `notify` en Deno), site statique Vercel (`web/`), tests `node --test`, tests SQL dans le SQL Editor.

**Spec :** `docs/superpowers/specs/2026-12-11-panneau-discogs-echeance-lignes-design.md`.

## Contraintes globales

- Montants en centimes entiers ; partage du port **inchangé** (`shares` dans `shared/split.js`).
- Échéance : date choisie de demain à J+30, clôture à 23:59:59 heure de l'organisateur (fuseau IANA), un seul report de 7 jours au plus.
- Délai de paiement : 6 h à partir de `dues_at` (plus `closed_at`).
- Lignes : toutes les lignes `subway`, puis les autres modes jusqu'à 6 au total ; jamais d'appel Overpass à l'affichage.
- 4 langues (en, de, es, fr) pour chaque nouveau libellé ; `npm run i18n` doit passer (pas de copie de l'anglais).
- Le MCP Supabase ne peut pas écrire sur ce projet : **LM** applique la migration et déploie `notify`. Ne pas tenter de le faire.
- Ne jamais faire de `git checkout` de branche dans ce dépôt : travailler sur la branche courante (`beta-lot1`) ou dans un worktree.
- Commentaires et messages de commit en français, comme le reste du dépôt.

## Fichiers

| Fichier | Rôle |
|---|---|
| `shared/lines.js` (créé) | `pickLines`, `linePills` : choix et rendu HTML des pastilles de ligne |
| `shared/lines.test.js` (créé) | Tests sur des réponses Overpass réelles |
| `shared/fixtures/overpass-*.json` (créés) | Réponses relevées le 11/12 |
| `shared/deadline.js` (créé) | `closesLabel`, `payDeadline`, `dateBounds` |
| `shared/deadline.test.js` (créé) | Tests |
| `shared/copies.test.js` (créé) | Vérifie que `web/shared/` est à jour |
| `web/shared/*.js` (générés, **commités**) | Copies pour le site (déployé tel quel) |
| `extension/lib/overpass.js` (créé) | `fetchLines(lat, lng)` avec repli sur un 2e serveur |
| `supabase/migrations/0015_closes_at_lines.sql` (créé) | Colonnes, RPC, clôture automatique, `pg_cron` |
| `supabase/tests/0003_deadline.sql` (créé) | Tests SQL |
| `supabase/functions/notify/index.ts`, `email.js`, `email.test.js` | Nouveaux e-mails |
| `extension/content/panel.js` (créé) | Panneau latéral |
| `extension/content/boot.js` | Charge le panneau |
| `extension/content/cart.js` | Date et lignes à l'ouverture ; report, parts après clôture auto, économie en cours |
| `extension/content/nearby.js`, `listings.js` | Liens `#wenyl=`, pastilles, échéance |
| `extension/lib/format.js` | `closesText` |
| `extension/popup/popup.js`, `extension/background.js` | Liens vers Discogs |
| `extension/ui.css`, `web/style.css` | Styles panneau et pastilles |
| `web/o/app.js` | Pastilles, échéance, paiement depuis `dues_at` |
| `extension/_locales/*/messages.json`, `web/i18n/*.json` | Libellés |
| `package.json`, `extension/manifest.json`, `supabase/README.md` | Script `ext`, version 0.5.0, ordre des migrations |

---

### Tâche 1 : lignes de transport (`shared/lines.js`)

**Fichiers :** créer `shared/lines.js`, `shared/lines.test.js`, `shared/fixtures/overpass-paris-bastille.json`, `shared/fixtures/overpass-nyc-union-sq.json`, `shared/fixtures/overpass-berlin-alex.json`, `shared/fixtures/overpass-london-kings-cross.json` ; modifier `package.json`.

**Interfaces :**
- Produit : `pickLines(elements: object[]) → { mode: string, ref: string, colour: string|null }[]` ; `linePills(lines) → string` (HTML) ; `MODES` (liste des modes acceptés).

- [ ] **Étape 1 : relever les réponses Overpass**

Script temporaire hors du dépôt (ne pas le commiter) :

```bash
mkdir -p shared/fixtures
cat > /tmp/ov.mjs <<'EOF'
const Q = c => `[out:json][timeout:25];(node(around:150,${c})[public_transport~"stop_position|platform"];way(around:150,${c})[public_transport=platform];)->.s;(rel(bn.s)[type=route][route~"^(subway|light_rail|tram|monorail|train)$"];rel(bw.s)[type=route][route~"^(subway|light_rail|tram|monorail|train)$"];);out tags;`;
const SERVERS = ['https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter'];
for (const [name, c] of [['paris-bastille', '48.8531,2.3691'], ['nyc-union-sq', '40.7353,-73.9906'], ['berlin-alex', '52.5219,13.4132'], ['london-kings-cross', '51.5308,-0.1238']]) {
  for (let i = 0; i < 8; i++) {
    try {
      const r = await fetch(SERVERS[i % 2], { method: 'POST', body: new URLSearchParams({ data: Q(c) }) });
      const j = await r.json();
      // On ne garde que les tags utiles : fixtures lisibles et stables.
      const elements = j.elements.map(e => ({ type: e.type, tags: Object.fromEntries(Object.entries(e.tags).filter(([k]) => ['route', 'ref', 'name', 'colour'].includes(k))) }));
      (await import('node:fs')).writeFileSync(`shared/fixtures/overpass-${name}.json`, JSON.stringify({ elements }, null, 1));
      console.log(name, elements.length); break;
    } catch { await new Promise(r => setTimeout(r, 5000)); }
  }
}
EOF
node /tmp/ov.mjs
```

Attendu : 4 lignes `nom nombre`, nombre > 0. Si Londres reste vide après 8 essais, le noter dans le compte rendu et retirer le test Londres de l'étape 2 (ne pas inventer de fixture). Ouvrir `overpass-london-kings-cross.json` et noter la forme des `name` des lignes de métro (par ex. `Victoria Line: Brixton → Walthamstow Central`) : le test de l'étape 2 doit utiliser une vraie valeur de ce fichier.

- [ ] **Étape 2 : écrire les tests qui échouent**

`shared/lines.test.js` :

```js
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

test('Berlin : métro, puis S-Bahn jusqu’à 6, trams et trains régionaux coupés', () => {
  const r = refs('berlin-alex');
  assert.deepEqual(r.slice(0, 3), ['U2', 'U5', 'U8']);
  assert.equal(r.length, 6);
  assert.ok(r.slice(3).every(x => x.startsWith('S')), r.join());
});

test('Londres : lignes sans ref nommées d’après name', () => {
  const r = refs('london-kings-cross');
  assert.ok(r.length >= 3, r.join());
  assert.ok(r.every(x => x.length <= 12 && !x.includes(':') && !/line$/i.test(x)), r.join());
});

test('éléments invalides ignorés', () => {
  assert.deepEqual(pickLines([{ tags: { route: 'bus', ref: '38' } }, { tags: { route: 'subway' } }, {}, null]), []);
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
```

- [ ] **Étape 3 : vérifier l'échec**

Run : `node --test shared/lines.test.js`
Attendu : FAIL, `Cannot find module …/shared/lines.js`.

- [ ] **Étape 4 : implémenter**

`shared/lines.js` :

```js
// Lignes de transport autour d'un point de retrait (OpenStreetMap via Overpass), spec 2026-12-11 §4.
// Lues une fois à l'ouverture et enregistrées avec la commande : l'affichage n'appelle jamais Overpass.
export const MODES = ['subway', 'light_rail', 'monorail', 'tram', 'train'];
const RANK = { subway: 0, light_rail: 1, monorail: 1, tram: 2, train: 3 };
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const MAX = 6;
const GREY = '#5E5A52';

// Sans ref (métro de Londres) : « Victoria Line: Brixton → … » → « Victoria ».
const refOf = tags => {
  const ref = String(tags.ref ?? '').trim().replace(/^<(.+)>$/, '$1');
  if (ref) return ref.length <= 12 ? ref : '';
  const name = String(tags.name ?? '').split(/[:(]/)[0].replace(/\s+line\s*$/i, '').trim();
  return name.length <= 12 ? name : '';
};

// elements : relations route d'Overpass (tags route, ref, name, colour).
// Tout le métro, puis les autres modes jusqu'à 6 pastilles ; une seule pastille par ref (le mode le plus « métro » gagne).
export function pickLines(elements = []) {
  const byRef = new Map();
  for (const e of elements ?? []) {
    const tags = e?.tags ?? {};
    if (!(tags.route in RANK)) continue;
    const ref = refOf(tags);
    if (!ref) continue;
    const key = ref.toLowerCase();
    const prev = byRef.get(key);
    if (prev && RANK[prev.mode] <= RANK[tags.route]) continue;
    byRef.set(key, { mode: tags.route, ref, colour: HEX.test(tags.colour ?? '') ? tags.colour.toUpperCase() : null });
  }
  const all = [...byRef.values()].sort((a, b) => RANK[a.mode] - RANK[b.mode] || a.ref.localeCompare(b.ref, 'en', { numeric: true }));
  const metro = all.filter(l => l.mode === 'subway');
  return [...metro, ...all.filter(l => l.mode !== 'subway').slice(0, Math.max(0, MAX - metro.length))];
}

// Texte noir ou blanc selon la luminance du fond.
const textOn = hex => {
  const h = hex.length === 4 ? [...hex.slice(1)].map(c => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#141414' : '#FFFFFF';
};
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Pastilles façon plan de métro. Couleur revalidée ici : les données viennent de la base.
export function linePills(lines) {
  return (lines ?? []).map(l => {
    const bg = HEX.test(l?.colour ?? '') ? l.colour : GREY;
    return `<span class="wy-line" style="background:${bg};color:${textOn(bg)}">${esc(l?.ref)}</span>`;
  }).join('');
}
```

- [ ] **Étape 5 : vérifier le succès**

Run : `node --test shared/lines.test.js`
Attendu : PASS (6 tests). Si le test Berlin échoue parce que la fixture contient des lignes `light_rail` sans S (par ex. `M2` en `light_rail`), corriger le test pour refléter la fixture, pas le code : la règle est « métro d'abord, puis par rang de mode ».

- [ ] **Étape 6 : copier vers l'extension et le site**

`package.json`, remplacer le script `ext` et ajouter le nouveau test à `test` :

```json
"test": "node --test shared/*.test.js extension/test/*.node.test.js supabase/functions/notify/*.test.js",
"ext": "mkdir -p extension/shared web/shared && cp shared/split.js shared/score.js shared/lines.js shared/deadline.js extension/shared/ && cp shared/lines.js shared/deadline.js web/shared/"
```

(Le script `test` ne change pas : `shared/*.test.js` prend déjà le nouveau fichier.) `deadline.js` n'existe qu'après la tâche 2 : lancer `npm run ext` à la fin de la tâche 2.

- [ ] **Étape 7 : commit**

```bash
git add shared/lines.js shared/lines.test.js shared/fixtures package.json
git commit -m "feat(lignes): choix et pastilles des lignes de transport d'un point de retrait (Overpass)"
```

---

### Tâche 2 : échéance (`shared/deadline.js`)

**Fichiers :** créer `shared/deadline.js`, `shared/deadline.test.js`, `shared/copies.test.js` ; générer `web/shared/`.

**Interfaces :**
- Produit : `closesLabel(closesAt, { now?, locale?, timeZone? }) → { hours: number } | { date: string }` ; `payDeadline(duesAt) → Date|null` ; `dateBounds(now?: Date) → { min, def, max }` (chaînes `AAAA-MM-JJ`) ; `PAY_HOURS = 6`.

- [ ] **Étape 1 : tests qui échouent**

`shared/deadline.test.js` :

```js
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
```

`shared/copies.test.js` :

```js
// Le site est déployé tel quel : ses copies de shared/ doivent être à jour (npm run ext).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('web/shared à jour', () => {
  for (const f of ['lines.js', 'deadline.js']) {
    assert.equal(readFileSync(new URL(`../web/shared/${f}`, import.meta.url), 'utf8'),
      readFileSync(new URL(`./${f}`, import.meta.url), 'utf8'), `${f} : lancer npm run ext`);
  }
});
```

- [ ] **Étape 2 : vérifier l'échec**

Run : `node --test shared/deadline.test.js shared/copies.test.js`
Attendu : FAIL (`deadline.js` introuvable, `web/shared/lines.js` introuvable).

- [ ] **Étape 3 : implémenter**

`shared/deadline.js` :

```js
// Échéance des commandes (spec 2026-12-11 §2) : clôture à une date choisie, paiement 6 h après les montants.
const H = 3600e3;
export const PAY_HOURS = 6;

// Au-delà de 48 h : la date (« ven. 18 déc. ») ; en deçà : les heures restantes, au moins 1.
export function closesLabel(closesAt, { now = Date.now(), locale = 'en-GB', timeZone } = {}) {
  const ms = new Date(closesAt).getTime() - now;
  if (ms <= 48 * H) return { hours: Math.max(1, Math.ceil(ms / H)) };
  return { date: new Date(closesAt).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone }) };
}

// Limite de paiement : 6 h après que les montants sont connus (dues_at), pas après la clôture.
export const payDeadline = duesAt => (duesAt ? new Date(new Date(duesAt).getTime() + PAY_HOURS * H) : null);

// Bornes de <input type="date"> à l'ouverture, dans le fuseau du navigateur : demain, J+7 (défaut), J+30.
export function dateBounds(now = new Date()) {
  const day = n => { const d = new Date(now); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
  return { min: day(1), def: day(7), max: day(30) };
}
```

- [ ] **Étape 4 : générer les copies et vérifier**

Run : `npm run ext && node --test shared/deadline.test.js shared/copies.test.js shared/lines.test.js`
Attendu : PASS.

- [ ] **Étape 5 : commit**

```bash
git add shared/deadline.js shared/deadline.test.js shared/copies.test.js web/shared
git commit -m "feat(échéance): libellé de clôture, délai de paiement depuis dues_at, bornes du calendrier"
```

---

### Tâche 3 : migration 0015 et tests SQL

**Fichiers :** créer `supabase/migrations/0015_closes_at_lines.sql`, `supabase/tests/0003_deadline.sql` ; modifier `supabase/README.md`.

**Interfaces :**
- Consomme : format `lines` de la tâche 1.
- Produit (RPC) :
  - `open_order(p jsonb)` lit en plus `close_date` (`AAAA-MM-JJ`), `tz` (IANA), `lines` (tableau) ; erreurs `closes_at_out_of_range`, `bad_tz`.
  - `postpone_order(p_order uuid, p_date date) → open_orders` ; erreurs `not_allowed`, `already_postponed`, `closes_at_out_of_range`.
  - `close_order(...)` accepte aussi une commande `closed` sans `dues_at` ; pose `dues_at = now()`.
  - `order_view` renvoie en plus `closes_at`, `postponed`, `dues_at`, `lines`, `tz`.
  - `nearby_orders` renvoie en plus `closes_at`, `lines`.
  - `auto_close_orders() → void` (appelée par `pg_cron`).
  - Colonnes `open_orders` : `closes_at`, `tz`, `postponed`, `dues_at`, `lines`, `reminded_at`, `dues_reminded_at`.

- [ ] **Étape 1 : écrire le test SQL**

`supabase/tests/0003_deadline.sql` :

```sql
-- Échéance, report, clôture automatique, lignes (migration 0015). SQL Editor ; tout est annulé à la fin.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'org3@test.local'),
  ('00000000-0000-0000-0000-0000000000e2', 'member3@test.local');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
select upsert_profile('{"discogs_username":"org3_test","discogs_since":"2017-01-01","rating":99,"rating_count":200,"lat":48.8531,"lng":2.3691,"postcode":"75011"}');

-- a. date hors bornes refusée, fuseau inconnu refusé
do $$ begin
  perform open_order(jsonb_build_object('seller','s','station','Bastille','postcode','75011','lat',48.85,'lng',2.36,
    'close_date', current_date::text, 'tz','Europe/Paris'));
  raise exception 'FAIL a1: date du jour acceptée';
exception when others then if sqlerrm <> 'closes_at_out_of_range' then raise; end if;
end $$;
do $$ begin
  perform open_order(jsonb_build_object('seller','s','station','Bastille','postcode','75011','lat',48.85,'lng',2.36,
    'close_date', (current_date + 3)::text, 'tz','Mars/Olympus'));
  raise exception 'FAIL a2: fuseau inconnu accepté';
exception when others then if sqlerrm <> 'bad_tz' then raise; end if;
end $$;

-- b. ouverture : 23:59:59 heure de New York, lignes nettoyées (couleur invalide retirée, bus ignoré)
select set_config('t.code', code, true), set_config('t.oid', id::text, true)
from open_order(jsonb_build_object('seller','wax-shop','station','Bastille','postcode','75011','lat',48.8531,'lng',2.3691,
  'close_date', ((now() at time zone 'America/New_York')::date + 5)::text, 'tz','America/New_York',
  'lines', '[{"mode":"subway","ref":"1","colour":"#FFBE00"},{"mode":"subway","ref":"5","colour":"javascript:x"},{"mode":"bus","ref":"86"}]'::jsonb,
  'records', '[{"listing_id":"1","title":"A","price_cents":1000}]'::jsonb));
do $$ declare v jsonb := order_view(current_setting('t.code')); begin
  if (v->>'closes_at')::timestamptz <> ((((now() at time zone 'America/New_York')::date + 5) + time '23:59:59') at time zone 'America/New_York') then
    raise exception 'FAIL b1: %', v->>'closes_at';
  end if;
  if v->'lines' <> '[{"mode":"subway","ref":"1","colour":"#FFBE00"},{"mode":"subway","ref":"5","colour":null}]'::jsonb then
    raise exception 'FAIL b2: %', v->'lines';
  end if;
end $$;

-- c. report : une fois, au plus 7 jours après l'échéance actuelle
do $$ begin
  perform postpone_order(current_setting('t.oid')::uuid, ((now() at time zone 'America/New_York')::date + 13));
  raise exception 'FAIL c1: report de 8 jours accepté';
exception when others then if sqlerrm <> 'closes_at_out_of_range' then raise; end if;
end $$;
select postpone_order(current_setting('t.oid')::uuid, ((now() at time zone 'America/New_York')::date + 12));
do $$ begin
  if not (order_view(current_setting('t.code'))->>'postponed')::boolean then raise exception 'FAIL c2: report non noté'; end if;
  perform postpone_order(current_setting('t.oid')::uuid, ((now() at time zone 'America/New_York')::date + 13));
  raise exception 'FAIL c3: deuxième report accepté';
exception when others then if sqlerrm <> 'already_postponed' then raise; end if;
end $$;

-- d. un participant demande, un autre est accepté ; l'échéance passe
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', true);
select upsert_profile('{"discogs_username":"member3_test","discogs_since":"2020-01-01","lat":48.85,"lng":2.36,"postcode":"75011"}');
select add_record(current_setting('t.code'), '{"listing_id":"21","title":"B","price_cents":900}');
do $$ begin
  if (nearby_orders()->0->>'closes_at') is null or jsonb_array_length(nearby_orders()->0->'lines') <> 2 then
    raise exception 'FAIL d0: nearby_orders sans échéance ou lignes';
  end if;
end $$;
reset role;
update open_orders set closes_at = now() - interval '1 minute' where id = current_setting('t.oid')::uuid;
select auto_close_orders();
do $$ declare o open_orders; begin
  select * into o from open_orders where id = current_setting('t.oid')::uuid;
  if o.status <> 'closed' or o.closed_at is null or o.dues_at is not null then raise exception 'FAIL d1: % % %', o.status, o.closed_at, o.dues_at; end if;
  if exists (select 1 from participations where order_id = o.id and status = 'requested') then raise exception 'FAIL d2: demande restée en attente'; end if;
end $$;

-- e. l'organisateur calcule les parts après la clôture automatique : dues_at posé
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
select close_order(current_setting('t.oid')::uuid, 800, 0, (select jsonb_agg(jsonb_build_object('participation_id', m->>'id', 'ship_cents', 800, 'tax_cents', 0, 'due_cents', 1800))
  from jsonb_array_elements(order_view(current_setting('t.code'))->'members') m where m->>'status' = 'accepted'));
do $$ begin
  if (order_view(current_setting('t.code'))->>'dues_at') is null then raise exception 'FAIL e: dues_at absent'; end if;
end $$;

-- f. sans montants 96 h après la clôture : annulée ; 48 h : rappel marqué
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
update open_orders set dues_at = null, closed_at = now() - interval '49 hours' where id = current_setting('t.oid')::uuid;
select auto_close_orders();
do $$ begin
  if (select dues_reminded_at from open_orders where id = current_setting('t.oid')::uuid) is null then raise exception 'FAIL f1: pas de rappel à 48 h'; end if;
end $$;
update open_orders set closed_at = now() - interval '97 hours' where id = current_setting('t.oid')::uuid;
select auto_close_orders();
do $$ begin
  if (select status from open_orders where id = current_setting('t.oid')::uuid) <> 'cancelled' then raise exception 'FAIL f2: pas annulée à 96 h'; end if;
end $$;

-- g. rappel J-1 : marqué une seule fois
update open_orders set status = 'open', closed_at = null, closes_at = now() + interval '20 hours', reminded_at = null where id = current_setting('t.oid')::uuid;
select auto_close_orders();
select set_config('t.r1', (select reminded_at::text from open_orders where id = current_setting('t.oid')::uuid), true);
select auto_close_orders();
do $$ begin
  if current_setting('t.r1') = '' or (select reminded_at::text from open_orders where id = current_setting('t.oid')::uuid) <> current_setting('t.r1') then
    raise exception 'FAIL g: rappel J-1 absent ou répété';
  end if;
end $$;

select 'ALL DEADLINE CHECKS PASSED' as result;
rollback;
```

- [ ] **Étape 2 : écrire la migration**

`supabase/migrations/0015_closes_at_lines.sql`. Les fonctions `order_view` et `nearby_orders` sont des copies de `0014_add_record.sql` avec quelques lignes en plus : **copier le corps de 0014 tel quel** puis ajouter exactement les lignes indiquées.

```sql
-- Échéance, report, clôture automatique, lignes de transport (spec 2026-12-11).
-- closes_at : 23:59:59 du jour choisi, heure de l'organisateur (tz). dues_at : montants connus (début des 6 h de paiement).
-- La clôture automatique fige la commande ; les montants viennent du panier Discogs de l'organisateur (close_order).
create extension if not exists pg_cron;

alter table open_orders
  add column if not exists closes_at timestamptz,
  add column if not exists tz text not null default 'Europe/Paris',
  add column if not exists postponed boolean not null default false,
  add column if not exists dues_at timestamptz,
  add column if not exists lines jsonb not null default '[]',
  add column if not exists reminded_at timestamptz,
  add column if not exists dues_reminded_at timestamptz;

-- Commandes existantes : échéance à J+7 ; celles déjà clôturées avaient leurs montants à la clôture.
update open_orders set closes_at = now() + interval '7 days' where closes_at is null and status = 'open';
update open_orders set dues_at = closed_at where dues_at is null and closed_at is not null and status <> 'open';

create or replace function closes_at_of(p_date date, p_tz text) returns timestamptz
language plpgsql stable set search_path = public, extensions as $$
declare today date;
begin
  begin today := (now() at time zone p_tz)::date; exception when others then raise exception 'bad_tz'; end;
  if p_date is null or p_date < today + 1 or p_date > today + 30 then raise exception 'closes_at_out_of_range'; end if;
  return (p_date + time '23:59:59') at time zone p_tz;
end $$;

-- Lignes envoyées par l'extension : modes connus, ref courte, couleur hexadécimale ou rien (affichée dans un style).
create or replace function clean_lines(p jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object('mode', l->>'mode', 'ref', left(l->>'ref', 12),
    'colour', case when l->>'colour' ~* '^#([0-9a-f]{3}|[0-9a-f]{6})$' then l->>'colour' end)), '[]')
  from (select l from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]' end) l
        where l->>'mode' in ('subway','light_rail','monorail','tram','train') and coalesce(l->>'ref', '') <> ''
        limit 12) s
$$;

create or replace function open_order(p jsonb) returns open_orders
language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; o open_orders; pa participations; v_tz text := coalesce(nullif(p->>'tz', ''), 'Europe/Paris');
begin
  select * into me from profiles where id = auth.uid();
  if me.id is null then raise exception 'not_signed_in'; end if;
  if me.discogs_since is null or me.discogs_since > current_date - interval '1 year'
     or coalesce(me.rating_count, 0) < 10 or coalesce(me.rating, 0) < 90 then
    raise exception 'not_eligible_organiser';
  end if;
  if coalesce(trim(p->>'station'), '') = '' then raise exception 'station_required'; end if;
  insert into open_orders (organiser, seller, seller_country, postcode, location, station, slots, handover_details,
                           group_link, free_shipping_threshold_cents, currency, open_ship_cents, open_records,
                           closes_at, tz, lines)
  values (me.id, p->>'seller', p->>'seller_country', p->>'postcode',
          point_of((p->>'lat')::float8, (p->>'lng')::float8), trim(p->>'station'), nullif(trim(p->>'slots'), ''),
          nullif(trim(p->>'handover_details'), ''),
          case when p->>'group_link' ~ '^https://' then p->>'group_link' end, (p->>'free_shipping_threshold_cents')::int, coalesce(p->>'currency', 'EUR'),
          (p->>'open_ship_cents')::int, jsonb_array_length(coalesce(p->'records', '[]')),
          closes_at_of((p->>'close_date')::date, v_tz), v_tz, clean_lines(p->'lines'))
  returning * into o;
  insert into participations (order_id, member, is_organiser, status, records, cart_added_at, accepted_at)
  values (o.id, me.id, true, 'accepted', coalesce(p->'records', '[]'), now(), now())
  returning * into pa;
  insert into handover_codes (participation_id) values (pa.id);
  return o;
end $$;
```

Avant d'écrire `open_order`, comparer avec `sed -n '/function open_order/,/^end \$\$;/p' supabase/migrations/0013_savings.sql` : la seule différence attendue est l'ajout de `closes_at, tz, lines` et de `v_tz`. Si 0013 contient une ligne absente ci-dessus, la reprendre.

Suite du fichier :

```sql
create or replace function postpone_order(p_order uuid, p_date date) returns open_orders
language plpgsql security definer set search_path = public, extensions as $$
declare o open_orders; v_new timestamptz;
begin
  select * into o from open_orders where id = p_order and organiser = auth.uid() and status = 'open' for update;
  if o.id is null then raise exception 'not_allowed'; end if;
  if o.postponed then raise exception 'already_postponed'; end if;
  v_new := (p_date + time '23:59:59') at time zone o.tz;
  -- 1 h de marge : un changement d'heure dans la semaine ne doit pas refuser J+7.
  if v_new <= o.closes_at or v_new > o.closes_at + interval '7 days 1 hour' then raise exception 'closes_at_out_of_range'; end if;
  update open_orders set closes_at = v_new, postponed = true, reminded_at = null where id = p_order returning * into o;
  return o;
end $$;
```

`close_order` : copier la version de `0014_add_record.sql` (lignes 120-149) avec deux changements :

```sql
-- ligne « select * into o … » : accepter aussi une commande figée par la clôture automatique
  select * into o from open_orders where id = p_order and organiser = auth.uid()
    and (status = 'open' or (status = 'closed' and dues_at is null)) for update;
-- dernière mise à jour : garder closed_at s'il existe, poser dues_at
  update open_orders set status = 'closed', closed_at = coalesce(closed_at, now()), dues_at = now(),
    shipping_cents = p_shipping_cents, tax_cents = p_tax_cents
  where id = p_order returning * into o;
```

`set_order_status` et `pending_cart_removals` : copier les versions de `0001_init.sql` et remplacer `o.closed_at + interval '6 hours'` par `o.dues_at + interval '6 hours'` (deux occurrences). Dans `set_order_status`, la branche `ordered` exige en plus `o.dues_at is not null` :

```sql
  if p_status = 'ordered' and o.status = 'closed' and o.dues_at is not null
     and (now() >= o.dues_at + interval '6 hours'
          or not exists (select 1 from participations where order_id = p_order and status = 'accepted')) then
```

`order_view` : copier la version de `0014_add_record.sql` (lignes 152-191) et, après la ligne `'closed_at', o.closed_at, 'arrived_at', o.arrived_at, 'is_organiser', is_org,`, ajouter :

```sql
    'closes_at', o.closes_at, 'postponed', o.postponed, 'dues_at', o.dues_at, 'lines', o.lines, 'tz', o.tz,
```

`nearby_orders` : copier la version de `0014_add_record.sql` (lignes 194-212) et, après `'threshold_cents', o.free_shipping_threshold_cents,`, ajouter :

```sql
      'closes_at', o.closes_at, 'lines', o.lines,
```

Fin du fichier :

```sql
-- Toutes les 10 min : rappel J-1, clôture à l'échéance, rappel à 48 h sans montants, annulation à 96 h.
-- Les colonnes *_at déclenchent les e-mails via le webhook notify (UPDATE sur open_orders).
create or replace function auto_close_orders() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  update open_orders set reminded_at = now()
  where status = 'open' and reminded_at is null and closes_at <= now() + interval '24 hours' and closes_at > now();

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

select cron.unschedule('wenyl-auto-close') where exists (select 1 from cron.job where jobname = 'wenyl-auto-close');
select cron.schedule('wenyl-auto-close', '*/10 * * * *', 'select public.auto_close_orders()');

revoke execute on function postpone_order(uuid, date) from public, anon;
grant execute on function postpone_order(uuid, date) to authenticated;
```

- [ ] **Étape 3 : README**

Dans `supabase/README.md`, étape 3, remplacer `` `0010_station.sql` à `0014_add_record.sql` dans l'ordre `` par `` `0010_station.sql` à `0015_closes_at_lines.sql` dans l'ordre `` ; étape 4, ajouter après le test 0002 : `` puis `tests/0003_deadline.sql` par `ALL DEADLINE CHECKS PASSED` ``. Ajouter à la fin :

```markdown
## Clôture automatique
`0015` planifie `wenyl-auto-close` (pg_cron, toutes les 10 min). Vérifier : `select jobname, schedule from cron.job;`
et, après un passage, `select status, return_message from cron.job_run_details order by start_time desc limit 3;`.
```

- [ ] **Étape 4 : faire appliquer et tester par LM**

Le MCP n'a pas le droit d'écriture. Donner à LM le contenu complet de `0015_closes_at_lines.sql` **dans le message** (pas seulement le chemin), puis celui de `tests/0003_deadline.sql`, à coller dans le SQL Editor du **projet test**. Attendu : `ALL DEADLINE CHECKS PASSED`, et `tests/0001_rls.sql` / `0002_records.sql` toujours verts. Ajouter `notify pgrst, 'reload schema';` en fin de migration dans le message.

- [ ] **Étape 5 : commit**

```bash
git add supabase/migrations/0015_closes_at_lines.sql supabase/tests/0003_deadline.sql supabase/README.md
git commit -m "feat(sql): échéance, report unique, clôture automatique en deux temps, lignes de transport (0015)"
```

---

### Tâche 4 : e-mails de l'échéance (`notify`)

**Fichiers :** modifier `supabase/functions/notify/email.js`, `index.ts`, `email.test.js`.

**Interfaces :**
- Consomme : colonnes `reminded_at`, `dues_reminded_at`, `dues_at`, `postponed`, `closes_at`, `tz` (tâche 3).
- Produit : types d'e-mail `reminder`, `autoClosed`, `duesReminder`, `postponed`, `cancelled` ; `closed` part quand `dues_at` passe de vide à rempli.

- [ ] **Étape 1 : test qui échoue**

Dans `email.test.js`, remplacer la liste des types du premier test :

```js
  for (const lang of LANGS) for (const k of ['request', 'accepted', 'closed', 'arrived', 'message', 'nearby', 'reminder', 'autoClosed', 'duesReminder', 'postponed', 'cancelled']) {
```

et ajouter :

```js
test('report : la nouvelle date apparaît', () => {
  assert.ok(notifyEmail('postponed', 'fr', { ...v, time: 'sam. 26 déc.' }).html.includes('sam. 26 déc.'));
});
```

Run : `node --test supabase/functions/notify/email.test.js` → FAIL (`Cannot read properties of undefined (reading 'kicker')`).

- [ ] **Étape 2 : textes**

Dans `COPY` de `email.js`, ajouter à chaque langue (après `message`). `{time}` est la date formatée.

`fr` :

```js
    reminder: { subject: 'Ta commande chez {seller} se clôture demain', kicker: 'Clôture demain', title: 'Dernière ligne droite',
      paras: ['Ta commande chez **{seller}** se clôture automatiquement {time}.', 'Besoin de quelques jours de plus pour réunir du monde ? Tu peux reporter la clôture une fois, de 7 jours au plus, depuis ton panier Discogs.'], cta: 'Voir la commande' },
    autoClosed: { subject: 'Commande chez {seller} clôturée : calcule les parts', kicker: 'Commande clôturée', title: 'À toi de jouer',
      paras: ['La commande chez **{seller}** est arrivée à échéance : plus personne ne peut la rejoindre.', 'Ouvre ton panier Discogs : l’extension lit le port réel et envoie à chacun le montant exact. Le délai de paiement de 6 heures démarre à ce moment-là.'], cta: 'Ouvrir mon panier Discogs' },
    duesReminder: { subject: 'Tes participants attendent leur montant · {seller}', kicker: 'Rappel', title: 'Les parts ne sont pas encore calculées',
      paras: ['Ta commande chez **{seller}** est clôturée depuis deux jours, mais personne ne connaît encore son montant.', 'Ouvre ton panier Discogs pour calculer les parts. Sans ça, la commande sera annulée dans deux jours.'], cta: 'Ouvrir mon panier Discogs' },
    postponed: { subject: 'Commande chez {seller} : clôture reportée', kicker: 'Clôture reportée', title: 'Un peu plus de temps',
      paras: ['L’organisateur de la commande chez **{seller}** a reporté la clôture au **{time}**.', 'Rien ne change pour toi : tu peux encore ajouter ou retirer des disques jusque-là.'], cta: 'Voir la commande' },
    cancelled: { subject: 'Commande chez {seller} annulée', kicker: 'Commande annulée', title: 'Cette commande n’aura pas lieu',
      paras: ['La commande chez **{seller}** a été annulée. Tu n’avais rien payé : il n’y a rien à faire de ton côté.', 'D’autres commandes passent peut-être près de chez toi : l’extension te prévient dès qu’une s’ouvre.'], cta: 'Voir les commandes' },
```

`en` :

```js
    reminder: { subject: 'Your order from {seller} closes tomorrow', kicker: 'Closing tomorrow', title: 'Final stretch',
      paras: ['Your order from **{seller}** closes automatically on {time}.', 'Need a few more days to bring people in? You can push the closing date back once, by up to 7 days, from your Discogs cart.'], cta: 'View the order' },
    autoClosed: { subject: 'Order from {seller} closed: work out the shares', kicker: 'Order closed', title: 'Your move',
      paras: ['Your order from **{seller}** has reached its closing date: nobody else can join.', 'Open your Discogs cart: the extension reads the real shipping cost and sends everyone their exact amount. The 6-hour payment window starts then.'], cta: 'Open my Discogs cart' },
    duesReminder: { subject: 'Your participants are waiting for their amount · {seller}', kicker: 'Reminder', title: 'The shares haven’t been worked out yet',
      paras: ['Your order from **{seller}** closed two days ago, but nobody knows their amount yet.', 'Open your Discogs cart to work out the shares. Otherwise the order will be cancelled in two days.'], cta: 'Open my Discogs cart' },
    postponed: { subject: 'Order from {seller}: closing date pushed back', kicker: 'Closing pushed back', title: 'A little more time',
      paras: ['The organiser of the order from **{seller}** has moved the closing date to **{time}**.', 'Nothing changes for you: you can still add or remove records until then.'], cta: 'View the order' },
    cancelled: { subject: 'Order from {seller} cancelled', kicker: 'Order cancelled', title: 'This order won’t go ahead',
      paras: ['The order from **{seller}** has been cancelled. You hadn’t paid anything, so there’s nothing for you to do.', 'Other orders may be leaving near you: the extension lets you know as soon as one opens.'], cta: 'See orders' },
```

`de` :

```js
    reminder: { subject: 'Deine Bestellung bei {seller} schließt morgen', kicker: 'Schluss morgen', title: 'Endspurt',
      paras: ['Deine Bestellung bei **{seller}** schließt automatisch am {time}.', 'Brauchst du ein paar Tage mehr, um Leute zu finden? Du kannst den Schluss einmal um bis zu 7 Tage verschieben, direkt in deinem Discogs-Warenkorb.'], cta: 'Bestellung ansehen' },
    autoClosed: { subject: 'Bestellung bei {seller} geschlossen: Anteile berechnen', kicker: 'Bestellung geschlossen', title: 'Du bist dran',
      paras: ['Deine Bestellung bei **{seller}** hat ihr Enddatum erreicht: Niemand kann mehr beitreten.', 'Öffne deinen Discogs-Warenkorb: Die Erweiterung liest die echten Versandkosten und schickt allen ihren genauen Betrag. Ab dann laufen die 6 Stunden zum Bezahlen.'], cta: 'Discogs-Warenkorb öffnen' },
    duesReminder: { subject: 'Deine Teilnehmer warten auf ihren Betrag · {seller}', kicker: 'Erinnerung', title: 'Die Anteile sind noch nicht berechnet',
      paras: ['Deine Bestellung bei **{seller}** ist seit zwei Tagen geschlossen, aber noch niemand kennt seinen Betrag.', 'Öffne deinen Discogs-Warenkorb, um die Anteile zu berechnen. Sonst wird die Bestellung in zwei Tagen storniert.'], cta: 'Discogs-Warenkorb öffnen' },
    postponed: { subject: 'Bestellung bei {seller}: Schluss verschoben', kicker: 'Schluss verschoben', title: 'Etwas mehr Zeit',
      paras: ['Der Organisator der Bestellung bei **{seller}** hat den Schluss auf **{time}** verschoben.', 'Für dich ändert sich nichts: Bis dahin kannst du noch Platten hinzufügen oder entfernen.'], cta: 'Bestellung ansehen' },
    cancelled: { subject: 'Bestellung bei {seller} storniert', kicker: 'Bestellung storniert', title: 'Diese Bestellung findet nicht statt',
      paras: ['Die Bestellung bei **{seller}** wurde storniert. Du hattest nichts bezahlt, es gibt also nichts zu tun.', 'Vielleicht gehen andere Bestellungen in deiner Nähe raus: Die Erweiterung sagt dir Bescheid, sobald eine öffnet.'], cta: 'Bestellungen ansehen' },
```

`es` :

```js
    reminder: { subject: 'Tu pedido a {seller} se cierra mañana', kicker: 'Cierre mañana', title: 'Recta final',
      paras: ['Tu pedido a **{seller}** se cierra automáticamente el {time}.', '¿Necesitas unos días más para sumar gente? Puedes aplazar el cierre una vez, hasta 7 días, desde tu carrito de Discogs.'], cta: 'Ver el pedido' },
    autoClosed: { subject: 'Pedido a {seller} cerrado: calcula las partes', kicker: 'Pedido cerrado', title: 'Te toca',
      paras: ['Tu pedido a **{seller}** ha llegado a su fecha de cierre: ya nadie puede unirse.', 'Abre tu carrito de Discogs: la extensión lee el envío real y envía a cada uno su importe exacto. Las 6 horas para pagar empiezan entonces.'], cta: 'Abrir mi carrito de Discogs' },
    duesReminder: { subject: 'Tus participantes esperan su importe · {seller}', kicker: 'Recordatorio', title: 'Las partes aún no están calculadas',
      paras: ['Tu pedido a **{seller}** se cerró hace dos días, pero nadie conoce aún su importe.', 'Abre tu carrito de Discogs para calcular las partes. Si no, el pedido se cancelará en dos días.'], cta: 'Abrir mi carrito de Discogs' },
    postponed: { subject: 'Pedido a {seller}: cierre aplazado', kicker: 'Cierre aplazado', title: 'Un poco más de tiempo',
      paras: ['El organizador del pedido a **{seller}** ha aplazado el cierre al **{time}**.', 'Para ti no cambia nada: hasta entonces puedes añadir o quitar discos.'], cta: 'Ver el pedido' },
    cancelled: { subject: 'Pedido a {seller} cancelado', kicker: 'Pedido cancelado', title: 'Este pedido no se hará',
      paras: ['El pedido a **{seller}** se ha cancelado. No habías pagado nada, así que no tienes que hacer nada.', 'Puede que salgan otros pedidos cerca de ti: la extensión te avisa en cuanto se abra uno.'], cta: 'Ver pedidos' },
```

- [ ] **Étape 3 : envois dans `index.ts`**

Étendre le type `Order` et la sélection :

```ts
type Order = { station?: string | null; id: string; organiser: string; seller: string; code: string; currency: string; status: string;
  closed_at: string | null; dues_at: string | null; closes_at: string | null; tz: string | null };
const orderById = async (id: string) =>
  (await sb.from('open_orders').select('id, organiser, seller, code, currency, status, closed_at, dues_at, closes_at, tz, station').eq('id', id).single()).data as Order | null;
```

Dans `send`, l'heure de paiement part de `dues_at` dans le fuseau de la commande, et `{time}` vaut la date de clôture pour `reminder` et `postponed` ; l'URL des e-mails organisateur `autoClosed`/`duesReminder` pointe vers le panier Discogs :

```ts
  if (kind === 'closed' && due?.due_cents != null && order.dues_at) {
    amount = fmt(due.due_cents);
    time = new Date(new Date(order.dues_at).getTime() + 6 * 3600e3)
      .toLocaleString(loc, { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: order.tz ?? 'Europe/Paris' });
  }
  if (['reminder', 'postponed'].includes(kind) && order.closes_at) {
    time = new Date(order.closes_at).toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short', timeZone: order.tz ?? 'Europe/Paris' });
  }
  const url = ['autoClosed', 'duesReminder'].includes(kind) ? `https://www.discogs.com/sell/cart/#wenyl=${order.code}`
    : kind === 'cancelled' ? WEB : `${WEB}/o/${order.code}`;
  const { subject, html, text } = notifyEmail(kind, lang, { seller: order.seller, url, home: WEB, amount, time, station: order.station, solo, saved });
```

(remplacer l'ancien bloc `if (kind === 'closed' && due?.due_cents != null && order.closed_at)` et l'ancien appel `notifyEmail`).

Remplacer le dernier bloc `open_orders`/`UPDATE` par :

```ts
    if (table === 'open_orders' && type === 'UPDATE') {
      const o = await orderById(record.id);
      if (!o) return new Response('ok');
      const became = (k: string) => !old_record?.[k] && record[k];
      const members = async (statuses: string[]) => ((await sb.from('participations').select('member, due_cents, ship_cents, solo_ship_cents')
        .eq('order_id', o.id).in('status', statuses).eq('is_organiser', false)).data ?? []);
      if (became('reminded_at')) await sendAll([send(o.organiser, 'reminder', o)]);
      if (became('dues_reminded_at')) await sendAll([send(o.organiser, 'duesReminder', o)]);
      // Clôture automatique : l'organisateur doit calculer les parts (les participants l'apprendront avec leur montant).
      if (old_record?.status === 'open' && record.status === 'closed' && !record.dues_at) await sendAll([send(o.organiser, 'autoClosed', o)]);
      // Montants connus (clôture à la main ou après la clôture automatique) : « à toi de payer ».
      if (became('dues_at')) await sendAll((await members(['accepted'])).map(m => send(m.member, 'closed', o, m)));
      if (!old_record?.postponed && record.postponed) await sendAll((await members(['requested', 'accepted'])).map(m => send(m.member, 'postponed', o)));
      if (old_record?.status !== 'cancelled' && record.status === 'cancelled') await sendAll((await members(['requested', 'accepted'])).map(m => send(m.member, 'cancelled', o)));
      if (old_record?.status !== 'arrived' && record.status === 'arrived') await sendAll((await members(['paid'])).map(m => send(m.member, 'arrived', o, m)));
    }
```

- [ ] **Étape 4 : vérifier**

Run : `node --test supabase/functions/notify/email.test.js`
Attendu : PASS. Puis `npm run emails` pour régénérer `docs/emails-preview.html` et l'ouvrir pour relire les 5 nouveaux e-mails en fr.

- [ ] **Étape 5 : commit**

```bash
git add supabase/functions/notify docs/emails-preview.html
git commit -m "feat(notify): rappel J-1, clôture automatique, rappel des parts, report, annulation ; « à payer » à dues_at"
```

LM déploie ensuite : `supabase functions deploy notify --project-ref <ref> --no-verify-jwt`.

---

### Tâche 5 : libellés (extension et site)

**Fichiers :** modifier `extension/_locales/{en,de,es,fr}/messages.json`, `web/i18n/{en,de,es,fr}.json`.

**Interfaces :** produit les clés utilisées par les tâches 6 à 9. Format extension : `{ "message": "…$N$…", "placeholders": { "n": { "content": "$1" } } }` ; format site : `"clé": "… {var} …"`.

- [ ] **Étape 1 : clés de l'extension**

Ajouter dans chaque `messages.json` (placeholders : `$1` puis `$2` dans l'ordre des `$…$`). Valeurs :

| Clé | en | fr | de | es |
|---|---|---|---|---|
| `closesOn` ($DATE$) | Closes $DATE$ | Clôture le $DATE$ | Schluss am $DATE$ | Cierre el $DATE$ |
| `closesIn` ($N$) | Closes in $N$ h | Clôture dans $N$ h | Schluss in $N$ Std. | Cierre en $N$ h |
| `closeDateTitle` | Closing date | Date de clôture | Schlussdatum | Fecha de cierre |
| `closeDateHint` | Closes automatically at 23:59. You can push it back once. | Clôture automatique à 23:59. Tu pourras la reporter une fois. | Schließt automatisch um 23:59. Einmal verschiebbar. | Cierre automático a las 23:59. Podrás aplazarlo una vez. |
| `postpone` | Push back | Reporter | Verschieben | Aplazar |
| `postponeHint` | Once only, up to 7 days | Une seule fois, 7 jours au plus | Nur einmal, bis zu 7 Tage | Una sola vez, hasta 7 días |
| `postponedOnce` | pushed back | reportée | verschoben | aplazado |
| `duesPending` | Closed · amounts being worked out | Clôturée · montants en cours de calcul | Geschlossen · Beträge werden berechnet | Cerrado · importes en cálculo |
| `computeShares` | Work out the shares | Calculer les parts | Anteile berechnen | Calcular las partes |
| `orgSaving` ($SOLO$, $NOW$) | Your shipping: $SOLO$ alone → $NOW$ now | Ton port : $SOLO$ seul → $NOW$ aujourd'hui | Dein Versand: allein $SOLO$ → jetzt $NOW$ | Tu envío: solo $SOLO$ → ahora $NOW$ |
| `panelPickHint` | Tick your records with “＋ Group order” on this seller’s listings. | Coche tes disques avec « ＋ Commande groupée » sur les annonces de ce vendeur. | Wähle deine Platten mit „＋ Sammelbestellung“ in den Angeboten dieses Verkäufers. | Marca tus discos con «＋ Pedido conjunto» en los anuncios de este vendedor. |
| `pickWants` | My wantlist at this seller | Ma wantlist chez ce vendeur | Meine Wantlist bei diesem Verkäufer | Mi wantlist en este vendedor |
| `pickShop` | The whole shop | Toute la boutique | Der ganze Shop | Toda la tienda |
| `myRecords` | My records | Mes disques | Meine Platten | Mis discos |
| `waiting` | waiting | en attente | wartet | en espera |
| `removeRecord` | Remove | Retirer | Entfernen | Quitar |
| `withdraw` | Drop out | Me retirer | Aussteigen | Salirme |
| `zeroNow` | Nothing to pay now · free to drop out until closing | Rien à payer maintenant · retrait libre jusqu'à la clôture | Jetzt nichts zu zahlen · Ausstieg bis zum Schluss frei | Nada que pagar ahora · puedes salirte hasta el cierre |
| `records` | Records | Disques | Platten | Discos |
| `shipping` | Shipping | Port | Versand | Envío |
| `tax` | Tax | Taxes | Steuern | Impuestos |
| `payBefore` ($NAME$, $TIME$) | Pay $NAME$ before $TIME$ | Payer $NAME$ avant $TIME$ | Zahle $NAME$ vor $TIME$ | Paga a $NAME$ antes de $TIME$ |
| `copy` | Copy | Copier | Kopieren | Copiar |
| `phone` | Phone | Téléphone | Telefon | Teléfono |
| `stepOpen` | Open | Ouverte | Offen | Abierto |
| `stepClosed` | Payment | Paiement | Zahlung | Pago |
| `stepOrdered` | Ordered | Commandée | Bestellt | Pedido |
| `stepArrived` | Arrived | Arrivée | Angekommen | Llegado |
| `stepDone` | Done | Terminée | Fertig | Terminado |
| `myHandoverCode` | My handover code | Mon code de remise | Mein Übergabecode | Mi código de entrega |
| `openOnWenyl` | Messages and full page on Wenyl | Messages et page complète sur Wenyl | Nachrichten und ganze Seite auf Wenyl | Mensajes y página completa en Wenyl |
| `accept` | Accept | Accepter | Annehmen | Aceptar |
| `decline` | Decline | Refuser | Ablehnen | Rechazar |
| `wantsToAdd` ($NAME$) | $NAME$ wants to add | $NAME$ veut ajouter | $NAME$ möchte hinzufügen | $NAME$ quiere añadir |
| `markPaid` | Paid | Payé | Bezahlt | Pagado |
| `orderId` | Discogs order number | Numéro de commande Discogs | Discogs-Bestellnummer | Número de pedido de Discogs |
| `saveOrderId` | Mark as ordered | Marquer commandée | Als bestellt markieren | Marcar como pedido |
| `orderAfter` ($TIME$) | You can mark it ordered from $TIME$ | Tu pourras la marquer commandée à partir de $TIME$ | Ab $TIME$ als bestellt markierbar | Podrás marcarlo como pedido a partir de $TIME$ |
| `markArrived` | Parcel arrived | Colis arrivé | Paket angekommen | Paquete llegado |
| `handoverOnPhone` | Handovers happen on Wenyl, on your phone | Les remises se font sur Wenyl, sur ton téléphone | Übergaben laufen über Wenyl, auf deinem Handy | Las entregas se hacen en Wenyl, en tu móvil |
| `closeInCart` | Close from your Discogs cart | Clôture depuis ton panier Discogs | Schließen aus deinem Discogs-Warenkorb | Cierra desde tu carrito de Discogs |
| `openCart` | Open my cart | Ouvrir mon panier | Warenkorb öffnen | Abrir mi carrito |

Les clés existantes `recordsOne`, `recordsMany`, `participantsOne`, `participantsMany`, `requested`, `accepted`, `paid`, `withdrawn`, `removed`, `handedOver`, `copied`, `genericError`, `nearbyClose`, `groupOrderAt`, `nearbyOpen`, `me` sont réutilisées. Si l'une d'elles manque (`grep -c '"clé"'`), l'ajouter avec ses 4 traductions.

- [ ] **Étape 2 : clés du site**

Ajouter dans chaque `web/i18n/*.json` :

| Clé | en | fr | de | es |
|---|---|---|---|---|
| `closesOn` | Closes {date} | Clôture le {date} | Schluss am {date} | Cierre el {date} |
| `closesIn` | Closes in {n} h | Clôture dans {n} h | Schluss in {n} Std. | Cierre en {n} h |
| `duesPending` | Closed · amounts being worked out | Clôturée · montants en cours de calcul | Geschlossen · Beträge werden berechnet | Cerrado · importes en cálculo |
| `computeSharesInCart` | Open your Discogs cart to work out the shares | Ouvre ton panier Discogs pour calculer les parts | Öffne deinen Discogs-Warenkorb, um die Anteile zu berechnen | Abre tu carrito de Discogs para calcular las partes |

- [ ] **Étape 3 : vérifier**

Run : `npm run i18n && node --test extension/test/i18n-keys.node.test.js`
Attendu : `i18n: complete`, PASS.

- [ ] **Étape 4 : commit**

```bash
git add extension/_locales web/i18n
git commit -m "i18n: échéance, report, panneau Discogs (en, de, es, fr)"
```

---

### Tâche 6 : ouverture avec date et lignes (`cart.js`)

**Fichiers :** créer `extension/lib/overpass.js` ; modifier `extension/content/cart.js`, `extension/lib/format.js`, `extension/ui.css`.

**Interfaces :**
- Consomme : `pickLines` (tâche 1), `dateBounds`, `closesLabel` (tâche 2), RPC `open_order` (tâche 3), clés de la tâche 5.
- Produit : `fetchLines(lat, lng) → Promise<lines[]>` (jamais d'exception) ; `closesText(closesAt) → string` dans `format.js`.

- [ ] **Étape 1 : `extension/lib/overpass.js`**

```js
// Lignes autour d'une station, lues une fois à l'ouverture (spec 2026-12-11 §4). Overpass public : souvent saturé,
// d'où deux serveurs et 8 s chacun ; en cas d'échec, la commande s'ouvre avec le nom seul.
// ponytail: serveurs publics sans garantie ; héberger un Overpass ou passer par un service payant si le volume grandit.
import { pickLines } from '../shared/lines.js';

const SERVERS = ['https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter'];
const query = (lat, lng) => `[out:json][timeout:15];
(node(around:150,${lat},${lng})[public_transport~"stop_position|platform"];way(around:150,${lat},${lng})[public_transport=platform];)->.s;
(rel(bn.s)[type=route][route~"^(subway|light_rail|tram|monorail|train)$"];rel(bw.s)[type=route][route~"^(subway|light_rail|tram|monorail|train)$"];);
out tags;`;

export async function fetchLines(lat, lng) {
  for (const url of SERVERS) {
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query(lat, lng) }), signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      return pickLines((await res.json()).elements);
    } catch (e) { console.warn('[wenyl] overpass', url, e.message); }
  }
  return [];
}
```

- [ ] **Étape 2 : `closesText` dans `extension/lib/format.js`**

Ajouter en haut `import { closesLabel } from '../shared/deadline.js';` et à la fin :

```js
// « Clôture le ven. 18 déc. » ou, à moins de 48 h, « Clôture dans 14 h ».
export function closesText(closesAt) {
  if (!closesAt) return '';
  const l = closesLabel(closesAt, { locale: LOCALES[uiLang()] });
  return l.hours != null ? t('closesIn', l.hours) : t('closesOn', l.date);
}
```

- [ ] **Étape 3 : suggestions de station avec coordonnées**

Dans `cart.js`, fonction `suggest` : chaque élément garde ses coordonnées et `onPick` reçoit l'élément entier.

```js
          .map(f => ({ name: f.properties.name, kind: f.properties.osm_value, km: kmBetween([lng, lat], f.geometry.coordinates),
            lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1],
            where: [f.properties.postcode, f.properties.city ?? f.properties.county].filter(Boolean).join(' ') }))
```

et `const pick = i => { input.value = items[i].label; onPick(items[i]); close(); input.focus(); };`

- [ ] **Étape 4 : formulaire d'ouverture**

Dans `formPanel`, en haut, `const bounds = dateBounds();` (importer `dateBounds` depuis `../shared/deadline.js` et `fetchLines` depuis `../lib/overpass.js`, `linePills` depuis `../shared/lines.js`). Le champset 2 devient :

```js
    <fieldset data-step="2" class="wy-step" hidden>
      <b>${t('whenTitle')}</b>
      <input type="text" name="slots" placeholder="${esc(t('slotsPh'))}">
      <b>${t('closeDateTitle')}</b>
      <input type="date" name="close_date" min="${bounds.min}" max="${bounds.max}" value="${bounds.def}" required>
      <span class="wy-muted">${t('closeDateHint')}</span>
    </fieldset>
```

Sous l'input de station (champset 1), ajouter `<span class="wy-lines" data-lines></span>`. Remplacer l'appel à `suggest` :

```js
  let lines = Promise.resolve([]);
  suggest(p.querySelector('.wy-ac'), profile, it => {
    const box = p.querySelector('[data-lines]');
    box.innerHTML = '';
    if (!it) { delete p.dataset.station; lines = Promise.resolve([]); return; }
    p.dataset.station = it.label;
    // Lecture lancée au choix ; on l'attend au plus à la publication (le nom seul suffit si elle échoue).
    lines = fetchLines(it.lat, it.lng);
    lines.then(l => { if (p.dataset.station === it.label) box.innerHTML = linePills(l); });
  });
```

Dans `p.onsubmit`, avant `rpc('open_order', …)` : contrôle de la date puis ajout des champs.

```js
    const closeDate = String(f.get('close_date') ?? '');
    if (!closeDate || closeDate < bounds.min || closeDate > bounds.max) return err(t('closeDateHint'));
```

et dans l'objet `p` envoyé à `open_order` :

```js
        close_date: closeDate, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, lines: await lines,
```

Remplacer `<span class="wy-muted">${t('closeFree')}</span>` du formulaire par rien (la date est expliquée par `closeDateHint`). Ajouter dans `ERRORS` : `closes_at_out_of_range: 'closeDateHint', bad_tz: 'genericError'`.

- [ ] **Étape 5 : CSS des pastilles**

`extension/ui.css`, à la fin :

```css
.wy-line{display:inline-block;min-width:18px;padding:1px 5px;margin:0 2px 2px 0;border-radius:9px;font:800 11px/16px "Helvetica Neue",Arial,sans-serif;text-align:center;vertical-align:middle}
.wy-lines{display:block;min-height:18px}
.wy input[type=date]{font:inherit;color:inherit;border:2px solid var(--ink);border-radius:0;padding:8px;background:#fff}
```

- [ ] **Étape 6 : vérifier**

Run : `npm run ext && npm test`
Attendu : PASS. Test manuel (projet test, extension rechargée) : dans le panier Discogs, ouvrir une commande, taper « Bastille », choisir la station → pastilles 1, 5, 8 en couleurs sous le champ ; étape 2 → calendrier pré-rempli à J+7, J+31 refusé. Publier, puis dans le SQL Editor : `select closes_at, tz, lines from open_orders order by created_at desc limit 1;` → 23:59:59 locale, lignes présentes.

- [ ] **Étape 7 : commit**

```bash
git add extension/lib/overpass.js extension/lib/format.js extension/content/cart.js extension/ui.css
git commit -m "feat(ouverture): date de clôture et lignes de métro de la station"
```

---

### Tâche 7 : le panneau dans Discogs (`panel.js`)

**Fichiers :** créer `extension/content/panel.js` ; modifier `extension/content/boot.js`, `extension/ui.css`.

**Interfaces :**
- Consomme : RPC `order_view`, `remove_record`, `set_participation_status`, `decide_record`, `set_order_status` ; `onOrder`, `ping` (`lib/api.js`) ; `closesText`, `money`, `t` (`lib/format.js`) ; `linePills` ; `payDeadline`.
- Produit : `start()` qui ouvre le panneau pour `#wenyl=<code>` (au chargement et sur `hashchange`).

- [ ] **Étape 1 : écrire `panel.js`**

```js
// Panneau Wenyl dans Discogs (spec 2026-12-11 §1) : voir, rejoindre et suivre une commande sans quitter Discogs.
// S'ouvre sur #wenyl=<code> (liens de l'extension, popup, notifications). Le site garde le code de remise et la messagerie.
import { rpc, onOrder, ping } from '../lib/api.js';
import { money, t, uiLang, closesText } from '../lib/format.js';
import { WEB_URL } from '../lib/config.js';
import { linePills } from '../shared/lines.js';
import { payDeadline } from '../shared/deadline.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LOCALES = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' };
const STEPS = ['open', 'closed', 'ordered', 'arrived', 'done'];
const STEP_KEYS = ['stepOpen', 'stepClosed', 'stepOrdered', 'stepArrived', 'stepDone'];
const ERR = { order_not_open: 'orderNotOpenShort', not_allowed: 'genericError' };
const codeFromHash = () => location.hash.match(/^#wenyl=([A-Z0-9]+)$/i)?.[1]?.toUpperCase() ?? null;
const when = d => new Date(d).toLocaleString(LOCALES[uiLang()], { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const shop = (v, path) => `https://www.discogs.com/seller/${encodeURIComponent(v.seller)}${path}?wenyl=${v.code}#wenyl=${v.code}`;
const n = (one, many, k) => k === 1 ? t(one) : t(many, k);

let host = null;
const listening = new Set();

function frame() {
  if (host) return host;
  host = document.createElement('div');
  host.id = 'wy-panel';
  host.style.cssText = 'position:fixed;top:0;right:0;bottom:0;width:min(400px,100vw);z-index:2147483001';
  host.attachShadow({ mode: 'open' });
  document.body.append(host);
  return host;
}

function close() {
  if (host) host.hidden = true;
  history.replaceState(null, '', location.pathname + location.search);
}

const steps = status => `<ol class="wy-steps">${STEP_KEYS.map((k, i) => {
  const at = STEPS.indexOf(status);
  return `<li class="${i === at ? 'on' : i < at ? 'done' : ''}">${t(k)}</li>`;
}).join('')}</ol>`;

const place = v => `<div class="wy-place">
  <span>Ⓜ <b>${esc(v.station)}</b> ${linePills(v.lines)}</span>
  ${v.slots ? `<span class="wy-muted">${esc(v.slots)}</span>` : ''}
  ${v.status === 'open' ? `<span class="wy-hot">${closesText(v.closes_at)}${v.postponed ? ' · ' + t('postponedOnce') : ''}</span>` : ''}
  <span class="wy-muted">${n('participantsOne', 'participantsMany', v.counts.members)} · ${n('recordsOne', 'recordsMany', v.counts.records)}</span></div>`;

function amounts(v) {
  const me = v.me, goods = (me.records ?? []).reduce((s, r) => s + (r.price_cents ?? 0), 0);
  const m = c => money(c ?? 0, v.currency);
  const methods = (v.organiser.payment_methods ?? []).map(p => `<div><span>${esc(p.type)}${p.preferred ? ' ★' : ''}</span>
    <span>${esc(p.handle)} <button class="wy-btn sec wy-sm" type="button" data-copy="${esc(p.handle)}">${t('copy')}</button></span></div>`).join('');
  return `<div class="wy-list">
      <div><span>${t('records')}</span><span>${m(goods)}</span></div>
      <div><span>${t('shipping')}</span><span>${m(me.ship_cents)}</span></div>
      ${me.tax_cents ? `<div><span>${t('tax')}</span><span>${m(me.tax_cents)}</span></div>` : ''}</div>
    <p class="wy-big">${m(me.due_cents)}</p>
    <span class="wy-hot">${t('payBefore', esc(v.organiser.username ?? ''), when(payDeadline(v.dues_at)))}</span>
    <div class="wy-list">${methods}${v.organiser.phone ? `<div><span>${t('phone')}</span><span>${esc(v.organiser.phone)}</span></div>` : ''}</div>`;
}

function member(v) {
  const me = v.me;
  const inside = me && ['requested', 'accepted', 'paid', 'handed'].includes(me.status);
  if (v.status === 'open' && !inside) {
    return `<p>${t('panelPickHint')}</p>
      <a class="wy-btn" href="${shop(v, '/mywants')}">${t('pickWants')}</a>
      <a class="wy-btn sec" href="${shop(v, '/profile')}">${t('pickShop')}</a>
      <span class="wy-muted">${t('zeroNow')}</span>`;
  }
  if (v.status === 'open') {
    const recs = (me.records ?? []).map(r => `<div><span>${esc(r.title)}${r.pending ? ` <i class="wy-chip wait">${t('waiting')}</i>` : ''}</span>
      <span>${r.price_cents ? money(r.price_cents, v.currency) : ''}${me.status === 'requested' || r.pending
        ? ` <button class="wy-btn sec wy-sm" type="button" data-unrec="${esc(r.listing_id)}">${t('removeRecord')}</button>` : ''}</span></div>`).join('');
    return `<b>${t('myRecords')}</b><div class="wy-list">${recs}</div>
      <span>${t(me.status)}</span>
      <a class="wy-btn sec" href="${shop(v, '/mywants')}">${t('pickWants')}</a>
      <button class="wy-btn sec" type="button" data-withdraw>${t('withdraw')}</button>
      <span class="wy-muted">${t('zeroNow')}</span>`;
  }
  if (v.status === 'closed' && me?.status === 'accepted') return v.dues_at ? amounts(v) : `<p>${t('duesPending')}</p>`;
  if (v.status === 'arrived' && me?.status === 'paid') return `<a class="wy-btn" href="${WEB_URL}/o/${v.code}" target="_blank" rel="noopener">${t('myHandoverCode')}</a>`;
  return me ? `<p>${t(me.status === 'handed' ? 'handedOver' : me.status)}</p>` : '';
}

function organiser(v) {
  const others = (v.members ?? []).filter(m => !m.is_organiser && ['requested', 'accepted', 'paid', 'handed'].includes(m.status));
  const rows = others.map(m => {
    let act = '';
    if (v.status === 'open' && m.status === 'requested') act = `<button class="wy-btn wy-sm" data-accept="${m.id}">${t('accept')}</button>
      <button class="wy-btn sec wy-sm" data-decline="${m.id}">${t('decline')}</button>`;
    if (v.status === 'closed' && v.dues_at && m.status === 'accepted') act = `<button class="wy-btn wy-sm" data-paid="${m.id}">${t('markPaid')}</button>`;
    const adds = v.status === 'open' && m.status === 'accepted' ? m.records.filter(r => r.pending).map(r =>
      `<div><span>${t('wantsToAdd', esc(m.username))} <b>${esc(r.title)}</b></span><span>
        <button class="wy-btn wy-sm" data-okrec="${m.id}|${esc(r.listing_id)}">${t('accept')}</button>
        <button class="wy-btn sec wy-sm" data-norec="${m.id}|${esc(r.listing_id)}">${t('decline')}</button></span></div>`).join('') : '';
    const k = m.records.filter(r => !r.pending).length;
    return `<div><span>${esc(m.username)}</span><span>${n('recordsOne', 'recordsMany', k)}${m.due_cents != null ? ' · ' + money(m.due_cents, v.currency) : ''} · ${t(m.status === 'handed' ? 'handedOver' : m.status)} ${act}</span></div>${adds}`;
  }).join('');
  let next = '';
  if (v.status === 'open') next = `<a class="wy-btn sec" href="/sell/cart/">${t('closeInCart')}</a>`;
  if (v.status === 'closed' && !v.dues_at) next = `<a class="wy-btn" href="/sell/cart/">${t('computeShares')}</a>`;
  if (v.status === 'closed' && v.dues_at) {
    const canOrder = Date.now() >= payDeadline(v.dues_at).getTime() || !v.members.some(m => m.status === 'accepted');
    next = canOrder ? `<label class="wy-muted">${t('orderId')}<input type="text" data-oid></label><button class="wy-btn" type="button" data-ordered>${t('saveOrderId')}</button>`
      : `<span class="wy-muted">${t('orderAfter', when(payDeadline(v.dues_at)))}</span>`;
  }
  if (v.status === 'ordered') next = `<button class="wy-btn" type="button" data-arrived>${t('markArrived')}</button>`;
  if (v.status === 'arrived') next = `<a class="wy-btn" href="${WEB_URL}/o/${v.code}" target="_blank" rel="noopener">${t('handoverOnPhone')}</a>`;
  return `<div class="wy-list">${rows}</div>${next}`;
}

async function draw(code) {
  const root = frame().shadowRoot;
  frame().hidden = false;
  const v = await rpc('order_view', { p_code: code }).catch(() => null);
  root.innerHTML = `<link rel="stylesheet" href="${chrome.runtime.getURL('ui.css')}">
    <aside class="wy wy-panel"><div class="wy-h"><b>Wenyl</b><button class="wy-x" type="button" aria-label="${t('nearbyClose')}">×</button></div>
    ${v ? `<div class="wy-seller"><small>${t('groupOrderAt')}</small><b>${esc(v.seller)}</b></div>` : ''}
    <div class="wy-b">${!v ? `<p>${t('genericError')}</p>` : `${steps(v.status)}${place(v)}${v.is_organiser ? organiser(v) : member(v)}
      <a class="wy-muted" href="${WEB_URL}/o/${v.code}" target="_blank" rel="noopener">${t('openOnWenyl')}</a>`}
      <span class="wy-mark-err" data-err hidden></span></div></aside>`;
  root.querySelector('.wy-x').onclick = close;
  if (v) bind(root, v);
}

function bind(root, v) {
  const err = root.querySelector('[data-err]');
  const on = (sel, fn) => root.querySelectorAll(sel).forEach(b => {
    b.onclick = async () => {
      b.disabled = true;
      try { await fn(b); ping(v.code); await draw(v.code); }
      catch (e) { b.disabled = false; err.textContent = t(ERR[e.message] ?? 'genericError'); err.hidden = false; }
    };
  });
  root.querySelectorAll('[data-copy]').forEach(b => {
    b.onclick = async () => { await navigator.clipboard.writeText(b.dataset.copy).catch(() => {}); b.textContent = t('copied'); };
  });
  on('[data-unrec]', b => rpc('remove_record', { p_code: v.code, p_listing_id: b.dataset.unrec }));
  on('[data-withdraw]', () => rpc('set_participation_status', { p_id: v.me.id, p_status: 'withdrawn' }));
  on('[data-accept]', b => rpc('set_participation_status', { p_id: b.dataset.accept, p_status: 'accepted' }));
  on('[data-decline]', b => rpc('set_participation_status', { p_id: b.dataset.decline, p_status: 'removed' }));
  on('[data-paid]', b => rpc('set_participation_status', { p_id: b.dataset.paid, p_status: 'paid' }));
  const decide = ok => b => { const [p, l] = (ok ? b.dataset.okrec : b.dataset.norec).split('|'); return rpc('decide_record', { p_participation: p, p_listing_id: l, p_accept: ok }); };
  on('[data-okrec]', decide(true));
  on('[data-norec]', decide(false));
  on('[data-ordered]', () => rpc('set_order_status', { p_order: v.id, p_status: 'ordered', p_discogs_order_id: root.querySelector('[data-oid]').value.trim() }));
  on('[data-arrived]', () => rpc('set_order_status', { p_order: v.id, p_status: 'arrived' }));
}

async function openFromHash() {
  const code = codeFromHash();
  if (!code) return;
  if (!listening.has(code)) {
    listening.add(code);
    // Mise à jour en direct si le panneau montre toujours cette commande.
    onOrder(code, () => { if (host && !host.hidden && codeFromHash() === code) draw(code).catch(() => {}); });
  }
  await draw(code);
}

export function start() {
  openFromHash().catch(e => console.warn('[wenyl] panel', e.message));
  addEventListener('hashchange', () => openFromHash().catch(e => console.warn('[wenyl] panel', e.message)));
}
```

- [ ] **Étape 2 : CSS du panneau**

`extension/ui.css`, à la fin :

```css
.wy-panel{height:100%;overflow-y:auto;margin:0;box-shadow:-6px 0 0 var(--ink)}
.wy-place{display:flex;flex-direction:column;gap:4px}
.wy-steps{display:flex;gap:4px;margin:0;padding:0;list-style:none;font-size:11px;font-weight:700;text-transform:uppercase}
.wy-steps li{flex:1;border-top:4px solid var(--rule);padding-top:4px;color:var(--grey)}
.wy-steps li.done{border-color:var(--ink);color:var(--ink)}
.wy-steps li.on{border-color:var(--hot);color:var(--ink)}
.wy-btn.wy-sm{display:inline-block;width:auto;padding:2px 8px;font-size:12px}
.wy-big{font:900 28px/1.1 "Helvetica Neue",Arial,sans-serif;margin:4px 0}
```

Vérifier que `.wy-hot`, `.wy-chip.wait` et `.wy-mark-err` existent déjà dans `ui.css` (`grep -n "wy-hot\|wy-chip\|wy-mark-err" extension/ui.css`) ; sinon ajouter `.wy-hot{color:var(--hot);font-weight:700}`.

- [ ] **Étape 3 : chargement**

`extension/content/boot.js`, juste après `sync();` :

```js
  // Panneau #wenyl=<code>, sur toute page Discogs.
  (await load('content/panel.js')).start();
```

- [ ] **Étape 4 : vérifier**

Run : `npm run ext && npm test` → PASS. Manuel, projet test, compte participant : ouvrir `https://www.discogs.com/#wenyl=<code d'une commande ouverte>` → panneau à droite avec étapes, station + pastilles, « Clôture le … », boutons wantlist/boutique ; cliquer « Ma wantlist » → page du vendeur avec le panneau ouvert ; ajouter un disque par « ＋ Commande groupée » → le panneau montre le disque dans « Mes disques » (temps réel) ; « Retirer » → disparaît ; × ferme et retire l'ancre. Compte organisateur sur la même ancre : demande visible, « Accepter » fonctionne.

- [ ] **Étape 5 : commit**

```bash
git add extension/content/panel.js extension/content/boot.js extension/ui.css
git commit -m "feat(panneau): rejoindre et suivre une commande dans Discogs (#wenyl=<code>)"
```

---

### Tâche 8 : liens, échéance et pastilles partout dans l'extension

**Fichiers :** modifier `extension/content/nearby.js`, `listings.js`, `cart.js`, `extension/popup/popup.js`, `extension/background.js`.

**Interfaces :** consomme `linePills`, `closesText`, le panneau (tâche 7) via `#wenyl=`.

- [ ] **Étape 1 : pastille de proximité (`nearby.js`)**

Importer `closesText` depuis `../lib/format.js` et `linePills` depuis `../shared/lines.js` ; supprimer l'import de `WEB_URL`. Dans `row` :

```js
    ${o.station ? `<span>Ⓜ ${esc(o.station)} ${linePills(o.lines)}</span>` : ''}
    ${o.closes_at ? `<span class="wy-hot">${closesText(o.closes_at)}</span>` : ''}
```

et le lien : `<a class="wy-btn" href="#wenyl=${esc(o.code)}">${t('nearbyOpen')}</a>` (sans `target`). Après un clic sur ce lien, refermer la liste : `root.querySelectorAll('a[href^="#wenyl="]').forEach(a => a.addEventListener('click', () => open(false)));` juste après la définition de `open`.

- [ ] **Étape 2 : marqueurs et bandeau (`listings.js`)**

Supprimer l'import de `WEB_URL`, importer `closesText` et `linePills`. Remplacer `where` :

```js
const where = o => [o.station && `Ⓜ ${esc(o.station)} ${linePills(o.lines)}`, o.km != null && `${o.km} km`, o.closes_at && closesText(o.closes_at)]
  .filter(Boolean).join(' · ');
```

Dans `markHtml` et `banner`, remplacer `href="${WEB_URL}/o/${esc(o.code)}" target="_blank" rel="noopener"` par `href="#wenyl=${esc(o.code)}"`. Dans `orders()`, les épingles `?wenyl=` gardent aussi `lines: v.lines, closes_at: v.closes_at`.

- [ ] **Étape 3 : panier (`cart.js`)**

Importer `closesText` (avec `money, t, uiLang`) depuis `../lib/format.js` ; `linePills` est déjà importé (tâche 6).

`joinPanel` : en-tête `head(sc.seller, \`${o.station ? 'Ⓜ ' + esc(o.station) + ' ' + linePills(o.lines) + ' · ' : ''}${o.km} km\`)`, ajouter sous le texte `${o.closes_at ? \`<span class="wy-hot">${closesText(o.closes_at)}</span>\` : ''}` et le lien devient `<a class="wy-muted" href="#wenyl=${esc(o.code)}">${t('nearbyOpen')}</a>`. `managePanel` : le bouton `manageOnWenyl` devient `<a class="wy-btn" href="#wenyl=${esc(code)}">${t('manageOnWenyl')}</a>` (le lien copié par « Copier le lien » reste l'adresse du site, pour les personnes sans extension).

- [ ] **Étape 4 : popup et notifications**

`popup.js`, dans `nearbyList` : `a.href = \`https://www.discogs.com/#wenyl=${o.code}\`;` et le texte de `span` ajoute la date : `` `${o.station ? 'Ⓜ ' + o.station + ' · ' : ''}${o.km} km${o.closes_at ? ' · ' + closesText(o.closes_at) : ''}` `` (importer `closesText`). Si `WEB_URL` n'est plus utilisé que pour la connexion, le garder.

`background.js`, clic sur notification :

```js
chrome.notifications.onClicked.addListener(id => {
  if (id.startsWith('wy-')) chrome.tabs.create({ url: `https://www.discogs.com/#wenyl=${id.slice(3).split('-')[0]}` });
  chrome.notifications.clear(id);
});
```

`WEB_URL` n'est plus utilisé dans `background.js` : retirer l'import.

- [ ] **Étape 5 : vérifier**

Run : `npm run ext && npm test` → PASS ; `grep -rn "WEB_URL}/o/" extension/` → seules restent les lignes de `cart.js` (lien copié) et `panel.js` (code de remise, messagerie). Manuel : pastille en bas à droite → « Voir la commande » ouvre le panneau sans nouvel onglet ; marqueur d'annonce et bandeau idem ; popup → onglet Discogs avec panneau ; les lignes et la date apparaissent dans la pastille, le marqueur et le bandeau.

- [ ] **Étape 6 : commit**

```bash
git add extension/content/nearby.js extension/content/listings.js extension/content/cart.js extension/popup/popup.js extension/background.js
git commit -m "feat(extension): « Voir la commande » ouvre le panneau Discogs ; lignes et échéance partout"
```

---

### Tâche 9 : organisateur dans le panier (report, parts après clôture auto, économie)

**Fichiers :** modifier `extension/content/cart.js`.

**Interfaces :** consomme `postpone_order`, `close_order` élargi (tâche 3), `closesText`, `shares` (inchangé).

- [ ] **Étape 1 : la clôture marche aussi sur une commande figée**

`managePanel` : le bouton de clôture est actif si `v.status === 'open' || (v.status === 'closed' && !v.dues_at)`. Remplacer l'attribut et le libellé :

```js
  const canClose = v.status === 'open' || (v.status === 'closed' && !v.dues_at);
  // …
    <button class="wy-btn" type="button" data-act="close" ${!canClose || shipOf(sc) === null ? 'disabled' : ''}>${
      v.status === 'open' ? t('closeOrder') : canClose ? t('computeShares') : t('closed')}</button>
```

`start()` : `my_open_orders` renvoie déjà les commandes `closed` ; rien d'autre à changer.

- [ ] **Étape 2 : échéance et report**

Dans le HTML de `managePanel`, après `${gauge(sc)}` :

```js
    ${v.status === 'open' ? `<div class="wy-row"><span class="wy-hot">${closesText(v.closes_at)}${v.postponed ? ' · ' + t('postponedOnce') : ''}</span></div>
      ${v.postponed ? '' : `<details><summary class="wy-muted">${t('postpone')} · ${t('postponeHint')}</summary>
        <div class="wy-row"><input type="date" data-pdate min="${dayAfter(v.closes_at, 1, v.tz)}" max="${dayAfter(v.closes_at, 7, v.tz)}" value="${dayAfter(v.closes_at, 7, v.tz)}">
        <button class="wy-btn sec" type="button" data-act="postpone">${t('postpone')}</button></div></details>`}` : ''}
```

avec, en haut du fichier :

```js
// Date (AAAA-MM-JJ) n jours après l'échéance, dans le fuseau de la commande : bornes du report.
const dayAfter = (closesAt, n, tz) => new Date(new Date(closesAt).getTime() + n * 864e5).toLocaleDateString('sv-SE', { timeZone: tz });
```

Après la définition de `cp.onclick` :

```js
  const pb = p.querySelector('[data-act=postpone]');
  if (pb) pb.onclick = async () => {
    pb.disabled = true;
    try {
      await rpc('postpone_order', { p_order: v.id, p_date: p.querySelector('[data-pdate]').value });
      ping(code);
      p.replaceWith(await managePanel(sc, order));
    } catch (e) { pb.disabled = false; errEl.textContent = t(e.message === 'closes_at_out_of_range' ? 'postponeHint' : 'genericError'); }
  };
```

(`errEl` est défini plus bas dans la fonction : déplacer sa déclaration `const errEl = p.querySelector('[data-err]');` juste après la création de `p`.)

- [ ] **Étape 3 : économie en cours de l'organisateur**

Dans `managePanel`, après `rows`, calculer sa part au prorata avec le panier actuel :

```js
  const ship = shipOf(sc);
  const mineCount = sc.records.filter(r => !taken.has(String(r.listingId))).length;
  const myShare = ship != null && sc.records.length ? Math.floor((ship * mineCount) / sc.records.length) : null;
  const saving = order.open_ship_cents != null && myShare != null && myShare < order.open_ship_cents
    ? `<p class="wy-good">${t('orgSaving', money(order.open_ship_cents, sc.currency), money(myShare, sc.currency))}</p>` : '';
```

et insérer `${saving}` juste avant `${gauge(sc)}`. (Les centimes d'arrondi vont à l'organisateur dans `shares` ; l'écart d'un centime est sans importance à l'affichage.)

- [ ] **Étape 4 : vérifier**

Run : `npm run ext && npm test` → PASS. Manuel, projet test :
1. Commande ouverte avec 1 participant accepté : le panier montre « Ton port : X seul → Y aujourd'hui », la date, « Reporter ». Reporter de 7 jours → date mise à jour, plus de bouton.
2. Dans le SQL Editor : `update open_orders set closes_at = now() - interval '1 minute' where code = '<code>'; select auto_close_orders();` → e-mail « clôturée : calcule les parts » à l'organisateur ; le participant voit « Clôturée · montants en cours de calcul » dans le panneau.
3. Organisateur ouvre son panier : bouton « Calculer les parts » → montants envoyés (e-mail « à toi de payer »), le panneau du participant montre le montant, la limite = maintenant + 6 h.

- [ ] **Étape 5 : commit**

```bash
git add extension/content/cart.js
git commit -m "feat(panier): report unique, calcul des parts après clôture automatique, économie de l'organisateur"
```

---

### Tâche 10 : le site (`web/o/app.js`)

**Fichiers :** modifier `web/o/app.js`, `web/style.css`.

**Interfaces :** consomme `web/shared/lines.js`, `web/shared/deadline.js` (tâches 1-2), `order_view` élargi (tâche 3), clés de la tâche 5.

- [ ] **Étape 1 : imports et helpers**

En haut de `app.js` :

```js
import { linePills } from '../shared/lines.js';
import { closesLabel, payDeadline } from '../shared/deadline.js';
```

Remplacer `deadline` :

```js
// Limite de paiement : 6 h après les montants (dues_at).
const deadline = duesAt => payDeadline(duesAt).toLocaleString(LANGS[lang], { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const closesText = at => { if (!at) return ''; const l = closesLabel(at, { locale: LANGS[lang] }); return l.hours != null ? t('closesIn', { n: l.hours }) : t('closesOn', { date: l.date }); };
```

- [ ] **Étape 2 : lieu, échéance, paiement**

`placeCard` : `<b>Ⓜ ${esc(v.station)}</b> ${linePills(v.lines)}` et, si `v.status === 'open'`, ajouter `<span class="good">${closesText(v.closes_at)}</span>` après les créneaux.

`payCard` : `deadline(v.dues_at)` au lieu de `deadline(v.closed_at)`.

`memberView`, branche `v.status === 'closed' && me.status === 'accepted'` : si `!v.dues_at`, renvoyer `<div class="card"><span>${t('duesPending')}</span></div>` au lieu des montants.

`organiserView` :

```js
  const canOrder = !!v.dues_at && (Date.now() >= payDeadline(v.dues_at).getTime() || !v.members.some(m => m.status === 'accepted'));
  if (v.status === 'closed') step = !v.dues_at
    ? `<div class="card"><span>${t('computeSharesInCart')}</span><a class="btn" href="https://www.discogs.com/sell/cart/#wenyl=${esc(v.code)}" target="_blank" rel="noopener">Discogs</a></div>`
    : canOrder
      ? `<div class="card"><label class="muted" for="oid">${t('orderId')}</label><input id="oid"><button id="ordered">${t('saveOrderId')}</button></div>`
      : `<div class="card"><span class="muted">${t('orderAfter', { time: deadline(v.dues_at) })}</span></div>`;
```

et le bouton « Payé » n'apparaît que si `v.dues_at` : `if (v.status === 'closed' && v.dues_at && m.status === 'accepted') act = …`.

- [ ] **Étape 3 : style**

`web/style.css`, à la fin (même rendu que l'extension) :

```css
.wy-line{display:inline-block;min-width:18px;padding:1px 5px;margin:0 2px 2px 0;border-radius:9px;font:800 11px/16px "Helvetica Neue",Arial,sans-serif;text-align:center;vertical-align:middle}
```

- [ ] **Étape 4 : vérifier**

Run : `npm test` → PASS. Manuel : `npx serve web` (ou l'aperçu Vercel du projet test), ouvrir `/o/<code>` : pastilles et « Clôture le … » ; sur une commande figée, le participant voit « montants en cours de calcul », l'organisateur le lien vers son panier.

- [ ] **Étape 5 : commit**

```bash
git add web/o/app.js web/style.css
git commit -m "feat(site): lignes, échéance, paiement 6 h après les montants, commande figée"
```

---

### Tâche 11 : version, parcours complet, mémo

**Fichiers :** modifier `extension/manifest.json`.

- [ ] **Étape 1 : version**

`extension/manifest.json` : `"version":"0.5.0"`.

- [ ] **Étape 2 : tests**

Run : `npm run ext && npm test && npm run i18n`
Attendu : tout PASS, `i18n: complete`.

- [ ] **Étape 3 : parcours complet sur le projet test (avec LM)**

Comptes : organisateur `KERCIABELOI`, participant `hteur` (dans `test_accounts`). Tout se fait **dans Discogs**, sauf le code de remise :
1. Organisateur : panier → ouvrir une commande (station avec lignes, date J+2).
2. Participant : pastille → « Voir la commande » → panneau → « Ma wantlist » → « ＋ Commande groupée » sur 1 disque.
3. Organisateur : panneau → « Accepter » ; le disque arrive au panier.
4. SQL Editor : `update open_orders set closes_at = now() - interval '1 minute' where code = '<code>'; select auto_close_orders();`
5. Organisateur : panier → « Calculer les parts ». Participant : panneau → montant, moyens de paiement, limite +6 h.
6. Organisateur : panneau → « Payé », puis (le participant ayant payé) numéro de commande → « Marquer commandée » → « Colis arrivé ».
7. Participant : panneau → « Mon code de remise » ouvre le site ; organisateur saisit le code sur le site → terminé.
8. Vérifier les e-mails reçus : rappel J-1 (forcer `closes_at = now() + interval '20 hours'` puis `auto_close_orders()` sur une 2e commande), clôture auto, « à toi de payer », report (2e commande), annulation (forcer `closed_at` à −97 h sur une commande figée).

Noter chaque écart dans le compte rendu.

- [ ] **Étape 4 : commit**

```bash
git add extension/manifest.json
git commit -m "chore(extension): 0.5.0"
```

---

## Ordre et dépendances

1 → 2 → 3 → 4 (e-mails, indépendante de l'extension) ; 5 avant 6-10 ; 6 → 7 → 8 → 9 ; 10 après 2, 3 et 5 ; 11 en dernier. LM applique la migration (tâche 3, étape 4) avant les tests manuels des tâches 6 à 11 et déploie `notify` après la tâche 4.
