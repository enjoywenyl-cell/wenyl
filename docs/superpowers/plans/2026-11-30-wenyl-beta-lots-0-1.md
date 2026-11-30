# Wenyl beta — lots 0 et 1 — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Une beta utilisable de bout en bout par l'organisateur et des participants invités par lien : ouvrir une commande depuis le panier Discogs, rejoindre, ajout automatique au panier, clôture avec partage du port au prorata, paiement entre personnes, remise par code.

**Architecture:** Extension Chrome Manifest V3 en JavaScript sans build (modules ES), qui lit et agit sur les pages Discogs de l'utilisateur. Supabase (Postgres + PostGIS + Auth par code email + Row Level Security + une Edge Function) comme seul serveur. Une page web statique (`/o/<code>`) sur Vercel pour la page de commande, utilisable sans extension. Toute la logique de calcul vit dans `shared/`, testée avec `node:test`.

**Tech Stack:** JavaScript ES2022 sans bundler, Chrome MV3, `@supabase/supabase-js` 2.45.4 (UMD embarqué dans l'extension, ESM via CDN pour le web), Supabase (Postgres 15, PostGIS), Deno pour l'Edge Function, Resend pour les emails, Vercel (site statique), Node 24 (`~/.local/bin/node`) pour les tests.

**Hors de ce plan (plans suivants) :** lot 2 (alerte sur la liste de souhaits, bandeau vendeur, notifications, page de ville, commandes de démonstration, traductions DE/ES/FR complètes, publication non répertoriée) et lot 3 (pass, Paddle, garantie, compteur d'économies).

## Global Constraints

- Langue de base anglais. Aucun texte visible en dur : extension via `chrome.i18n.getMessage(clé)`, web via `t(clé)`. Les quatre fichiers (`en`, `de`, `es`, `fr`) ont les mêmes clés ; en lot 1, `de`/`es`/`fr` peuvent reprendre le texte anglais.
- Libellés et chiffres, pas de phrases dans l'interface (ex. « 0 € now · Free to drop out »).
- Montants stockés en centimes entiers ; affichage via `Intl.NumberFormat` selon la langue.
- Port : `port réel × disques du membre ÷ disques totaux`, organisateur compris. Centimes d'arrondi à la charge de l'organisateur.
- Aucune API Discogs. Lecture des pages de l'utilisateur seulement ; sélecteurs Discogs uniquement dans `extension/lib/discogs-dom.js`, jamais de texte visible comme repère.
- Pas de durée minimale, pas de nombre de places. L'organisateur clôture quand il veut.
- Délai de paiement après clôture : 6 h. Retrait libre avant clôture.
- Organiser : compte Discogs ≥ 1 an, ≥ 10 évaluations, ≥ 98 %. Rejoindre : compte ≥ 3 mois.
- Plafond 60 € (6 000 centimes) par participant, port compris, tant que l'organisateur a < 3 commandes terminées.
- Code de remise à 4 chiffres, visible du seul participant, saisi par l'organisateur.
- Téléphone et moyens de paiement visibles seulement des membres acceptés d'une même commande.
- Coordonnées arrondies au kilomètre (2 décimales) avant envoi au serveur.
- Design utilitaire : fond neutre, une couleur d'accent (`#1660D8`), vert pour l'économie (`#0D7A4E`), police système / Inter, chiffres tabulaires.
- Mention obligatoire dans la fenêtre de l'extension et en pied de page web : « Wenyl is not affiliated with Discogs. "Discogs" is a trademark of Zink Media, LLC. »

---

## Structure des fichiers

```
wenyl/
  shared/
    split.js              calcul des parts (port, taxes, total), jauge de livraison offerte
    split.test.js
    i18n-check.js         compare les clés de traduction
    i18n-check.test.js
  scripts/
    check-i18n.mjs        lance la comparaison sur les vrais fichiers (exit 1 si clé manquante)
    load-postcodes.mjs    charge les codes postaux GeoNames dans Supabase
  supabase/
    migrations/0001_init.sql
    tests/0001_rls.sql    assertions SQL exécutées sur le projet de test
    functions/notify/index.ts
  extension/
    manifest.json
    _locales/{en,de,es,fr}/messages.json
    vendor/supabase.js    UMD supabase-js 2.45.4
    lib/config.js         URL et clé publique Supabase (une par environnement)
    lib/api.js            client Supabase + appels RPC
    lib/discogs-dom.js    tous les sélecteurs Discogs
    lib/format.js         money(cents, currency, lang)
    content/cart.js       panneau dans le panier : ouvrir, clôturer
    content/sync.js       sur toute page Discogs : ajoute au panier les disques acceptés, lit le profil
    popup/popup.html      connexion, localisation, profil de paiement
    popup/popup.js
    ui.css                styles du panneau injecté et de la fenêtre
    test/discogs-dom.html page de test à ouvrir dans Chrome (fixtures + assertions)
    test/fixtures/*.html  extraits anonymisés des pages Discogs (lot 0)
  web/
    o/index.html          page de commande
    o/app.js
    i18n/{en,de,es,fr}.json
    style.css
    vercel.json
  docs/validation-lot0.md résultats des vérifications du lot 0
  package.json            "type": "module", scripts test et i18n
```

---

### Task 1: Lot 0 — vérifications sur Discogs ✅ faite le 30/11/2026 (voir `docs/validation-lot0.md`), sauf langue allemande et TVA

But : confirmer ce que le reste du plan suppose, et capturer les fixtures HTML. Rien n'est codé tant que ce n'est pas fait. À exécuter par LM dans son Chrome connecté à Discogs, avec DevTools (Console).

**Files:**
- Create: `docs/validation-lot0.md`
- Create: `extension/test/fixtures/cart.html`, `extension/test/fixtures/seller-mywants.html`, `extension/test/fixtures/profile.html`

- [ ] **Step 1: Capturer le panier.** Mettre 2 disques d'un même vendeur dans le panier, ouvrir `https://www.discogs.com/sell/cart/`, puis dans la Console :

```js
copy([...document.querySelectorAll('table.order_list_table')].map(t => t.closest('section, form, div').outerHTML).join('\n<!-- ---- -->\n'))
```

Coller dans `extension/test/fixtures/cart.html`. Remplacer à la main pseudo, adresse et nom par `buyer_example`, `1 Example Street`, `Example Buyer`.

- [ ] **Step 2: Noter dans le fichier capturé** l'élément qui porte : le nom du vendeur, chaque annonce (lien `/sell/item/<id>`), le prix de chaque annonce, la ligne de port, le seuil de livraison offerte s'il existe, la devise. Écrire le sélecteur CSS trouvé pour chacun dans `docs/validation-lot0.md`, section « Sélecteurs panier ».

- [ ] **Step 3: Tester l'ajout au panier par lien.** Choisir une annonce d'un autre vendeur `<ID>` (bouton « Add to Cart » → l'identifiant est dans `?add=`). Dans la Console sur une page discogs.com :

```js
const r = await fetch('/sell/cart/?add=<ID>', { credentials: 'include' }); r.status
```

Recharger `/sell/cart/` : le disque doit y être, et le port du vendeur recalculé. Noter le résultat (statut, présent oui/non, port avant/après). Puis le retirer du panier à la main.

- [ ] **Step 4: Tester la relecture du panier sans le recharger.**

```js
const html = await (await fetch('/sell/cart/', { credentials: 'include' })).text();
new DOMParser().parseFromString(html, 'text/html').querySelectorAll('table.order_list_table').length
```

Attendu : le nombre de vendeurs du panier. Sinon (panier rendu en JavaScript), noter « panier non lisible par fetch » : le plan bascule alors sur la lecture du DOM de l'onglet ouvert uniquement (Task 6 le gère déjà).

- [ ] **Step 5: Capturer une page « vendeur × ma liste »** (`/seller/<vendeur>/mywants`) dans `extension/test/fixtures/seller-mywants.html` avec la même commande `copy(...)` sur `document.querySelector('table.mpitems, table').outerHTML`. Sert au lot 2.

- [ ] **Step 6: Lire son propre profil.** Sur `https://www.discogs.com/user/<pseudo>`, noter où se trouvent la date d'inscription (« Joined »), le nombre d'évaluations et le pourcentage. Capturer dans `extension/test/fixtures/profile.html`. Noter aussi l'élément de l'en-tête qui porte le pseudo de l'utilisateur connecté (menu utilisateur).

- [ ] **Step 7: Langue.** Passer Discogs en allemand (paramètres du compte), refaire les étapes 1 et 4 : les sélecteurs notés doivent toujours trouver les mêmes éléments. Noter oui/non. Remettre la langue.

- [ ] **Step 8: Paiement à la commande.** Noter quel bouton le panier affiche pour chaque vendeur (« Place order and pay now » ou « Go to Checkout »), et si la TVA à l'import apparaît dans le panier ou seulement au paiement.

- [ ] **Step 9: Écrire `docs/validation-lot0.md`** avec ce gabarit rempli :

```markdown
# Validation lot 0 — <date>

| Vérification | Résultat | Détail |
|---|---|---|
| Ajout au panier par `/sell/cart/?add=<id>` | oui / non | statut HTTP, port avant → après |
| Relecture du panier par fetch + DOMParser | oui / non | |
| Sélecteurs stables en allemand | oui / non | |
| Pseudo lisible dans l'en-tête | oui / non | sélecteur |
| Profil public : date d'inscription, avis, % | oui / non | sélecteurs |
| Seuil de livraison offerte lisible | oui / non | où |
| TVA visible dans le panier | oui / non | |

## Sélecteurs panier
- bloc vendeur : `...`
- nom du vendeur : `...`
- annonce : `...`
- prix d'une annonce : `...`
- port : `...`
- seuil livraison offerte : `...`
- devise : `...`

## Sélecteurs profil
- pseudo connecté : `...`
- inscription : `...`
- nombre d'avis : `...`
- pourcentage : `...`
```

- [ ] **Step 10: Décision.** Si l'ajout au panier par lien échoue (step 3), arrêter et revenir vers la spec : l'ajout se fera à la main par l'organisateur depuis la page de commande (liens « Add to Cart » listés). Sinon continuer.

- [ ] **Step 11: Commit**

```bash
git add docs/validation-lot0.md extension/test/fixtures
git commit -m "docs: résultats du lot 0 et fixtures Discogs"
```

---

### Task 2: Calcul des parts (`shared/split.js`)

**Files:**
- Create: `package.json`
- Create: `shared/split.js`
- Test: `shared/split.test.js`

**Interfaces:**
- Produces:
  - `shares({ shippingCents: number, taxCents?: number, members: Array<{ id: string, organiser?: boolean, records: Array<{ priceCents: number }> }> }) => Array<{ id: string, records: number, goods: number, ship: number, tax: number, total: number }>` — même ordre que `members`.
  - `freeShippingLeft({ goodsCents: number, thresholdCents: number|null }) => number|null`
  - `estimateShare({ shippingCents: number, totalRecords: number, myRecords: number }) => number`

- [ ] **Step 1: Créer `package.json`**

```json
{
  "name": "wenyl",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test shared/",
    "i18n": "node scripts/check-i18n.mjs"
  }
}
```

- [ ] **Step 2: Écrire le test qui échoue** — `shared/split.test.js`

```js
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
```

- [ ] **Step 3: Lancer le test, il doit échouer**

Run: `~/.local/bin/node --test shared/`
Expected: FAIL, `Cannot find module '.../shared/split.js'`

- [ ] **Step 4: Écrire `shared/split.js`**

```js
// Montants en centimes entiers. Port au prorata du nombre de disques,
// taxes au prorata de la valeur des disques. Les centimes d'arrondi vont à
// l'organisateur, qui paie la commande au vendeur de toute façon.

export function shares({ shippingCents, taxCents = 0, members }) {
  const totalRecords = members.reduce((n, m) => n + m.records.length, 0);
  if (totalRecords === 0) return [];
  const goodsOf = m => m.records.reduce((s, r) => s + r.priceCents, 0);
  const totalGoods = members.reduce((s, m) => s + goodsOf(m), 0);

  const out = members.map(m => {
    const goods = goodsOf(m);
    return {
      id: m.id,
      records: m.records.length,
      goods,
      ship: Math.floor((shippingCents * m.records.length) / totalRecords),
      tax: totalGoods ? Math.floor((taxCents * goods) / totalGoods) : 0,
    };
  });

  const orgIndex = Math.max(0, members.findIndex(m => m.organiser));
  out[orgIndex].ship += shippingCents - out.reduce((s, x) => s + x.ship, 0);
  out[orgIndex].tax += taxCents - out.reduce((s, x) => s + x.tax, 0);
  for (const x of out) x.total = x.goods + x.ship + x.tax;
  return out;
}

export function freeShippingLeft({ goodsCents, thresholdCents }) {
  if (thresholdCents == null) return null;
  return Math.max(0, thresholdCents - goodsCents);
}

export function estimateShare({ shippingCents, totalRecords, myRecords }) {
  if (!totalRecords) return 0;
  return Math.round((shippingCents * myRecords) / totalRecords);
}
```

- [ ] **Step 5: Lancer le test, il doit passer**

Run: `~/.local/bin/node --test shared/`
Expected: `# pass 7`, `# fail 0`

- [ ] **Step 6: Commit**

```bash
git add package.json shared/split.js shared/split.test.js
git commit -m "feat: calcul des parts de port et de taxes"
```

---

### Task 3: Traductions — fichiers et contrôle de complétude

**Files:**
- Create: `shared/i18n-check.js`, `shared/i18n-check.test.js`, `scripts/check-i18n.mjs`
- Create: `extension/_locales/{en,de,es,fr}/messages.json`
- Create: `web/i18n/{en,de,es,fr}.json`

**Interfaces:**
- Produces: `missingKeys(base: object, other: object) => string[]` (clés de `base` absentes de `other`, triées). Clés de traduction utilisées par les tasks suivantes : voir les fichiers `en` ci-dessous (référence unique).

- [ ] **Step 1: Test qui échoue** — `shared/i18n-check.test.js`

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingKeys } from './i18n-check.js';

test('liste les clés absentes, triées', () => {
  assert.deepEqual(missingKeys({ b: 1, a: 1, c: 1 }, { c: 1 }), ['a', 'b']);
});
test('rien ne manque', () => {
  assert.deepEqual(missingKeys({ a: 1 }, { a: 2, z: 3 }), []);
});
```

- [ ] **Step 2: Lancer, échec attendu**

Run: `~/.local/bin/node --test shared/`
Expected: FAIL sur `i18n-check.js` introuvable.

- [ ] **Step 3: Implémenter `shared/i18n-check.js`**

```js
export function missingKeys(base, other) {
  return Object.keys(base).filter(k => !(k in other)).sort();
}
```

- [ ] **Step 4: Écrire `scripts/check-i18n.mjs`**

```js
import { readFileSync } from 'node:fs';
import { missingKeys } from '../shared/i18n-check.js';

const LANGS = ['de', 'es', 'fr'];
const sets = [
  l => `extension/_locales/${l}/messages.json`,
  l => `web/i18n/${l}.json`,
];
let failed = false;
for (const path of sets) {
  const base = JSON.parse(readFileSync(path('en'), 'utf8'));
  for (const l of LANGS) {
    const miss = missingKeys(base, JSON.parse(readFileSync(path(l), 'utf8')));
    if (miss.length) { failed = true; console.error(`${path(l)}: ${miss.join(', ')}`); }
  }
}
if (failed) process.exit(1);
console.log('i18n: complete');
```

- [ ] **Step 5: Créer `extension/_locales/en/messages.json`**

```json
{
  "extName": { "message": "Wenyl" },
  "extDescription": { "message": "Split Discogs shipping with collectors near you." },
  "notAffiliated": { "message": "Wenyl is not affiliated with Discogs. \"Discogs\" is a trademark of Zink Media, LLC." },
  "signIn": { "message": "Sign in" },
  "email": { "message": "Email" },
  "sendCode": { "message": "Send code" },
  "code": { "message": "Code" },
  "verify": { "message": "Verify" },
  "signOut": { "message": "Sign out" },
  "whereTitle": { "message": "Where do you pick up records?" },
  "useMyLocation": { "message": "Use my location" },
  "or": { "message": "or" },
  "country": { "message": "Country" },
  "postcode": { "message": "Postcode" },
  "radius": { "message": "Up to" },
  "alertsWithin": { "message": "Alerts within $KM$ km of $PC$", "placeholders": { "km": { "content": "$1" }, "pc": { "content": "$2" } } },
  "locationPrivacy": { "message": "Rounded to 1 km · never shown" },
  "phone": { "message": "Phone" },
  "paymentMethods": { "message": "Payment methods" },
  "preferred": { "message": "Preferred" },
  "save": { "message": "Save" },
  "saved": { "message": "Saved" },
  "peopleInRange": { "message": "$N$ people in range", "placeholders": { "n": { "content": "$1" } } },
  "freeFrom": { "message": "Free shipping from $AMOUNT$", "placeholders": { "amount": { "content": "$1" } } },
  "missing": { "message": "$AMOUNT$ to go", "placeholders": { "amount": { "content": "$1" } } },
  "openOrder": { "message": "Open my order" },
  "handoverPlace": { "message": "Pickup place" },
  "publicPostcodeOnly": { "message": "Public: postcode only" },
  "slots": { "message": "My time slots" },
  "groupLink": { "message": "Group chat (optional)" },
  "publish": { "message": "Publish" },
  "linkCopied": { "message": "Link copied" },
  "closeFree": { "message": "Close any time · Reminder at 7 days" },
  "members": { "message": "Members" },
  "closeOrder": { "message": "Close order" },
  "closed": { "message": "Closed" },
  "addingToCart": { "message": "Adding to cart" },
  "addFailed": { "message": "Not added · sold?" },
  "notEligibleOrganiser": { "message": "Organising needs a Discogs account ≥ 1 year, ≥ 10 ratings, ≥ 98%" },
  "openSettings": { "message": "Settings" }
}
```

- [ ] **Step 6: Copier ce fichier en `de`, `es`, `fr`** (même contenu en lot 1, traduits au lot 2) :

```bash
for l in de es fr; do mkdir -p extension/_locales/$l && cp extension/_locales/en/messages.json extension/_locales/$l/messages.json; done
```

- [ ] **Step 7: Créer `web/i18n/en.json`**

```json
{
  "title": "Group order",
  "organisedBy": "Organised by {name}",
  "membersCount": "{n} members",
  "tabOpen": "Open",
  "tabPay": "To pay",
  "tabOrdered": "Ordered",
  "tabArrived": "Arrived",
  "tabDone": "Done",
  "freeShippingLeft": "Free shipping {amount} away",
  "freeShippingReached": "Free shipping for everyone",
  "records": "Records",
  "shipping": "Shipping",
  "shippingEstimated": "Shipping (estimate)",
  "tax": "Import tax",
  "total": "Total",
  "payBefore": "Pay {name} before {time}",
  "reference": "Reference {ref}",
  "copy": "Copy",
  "copied": "Copied",
  "markPaid": "Received",
  "paid": "Paid",
  "orderNumber": "Discogs order {id}",
  "arrived": "Arrived",
  "markArrived": "Parcel arrived",
  "yourCode": "Your handover code",
  "enterCode": "Code",
  "confirmHandover": "Confirm",
  "handedOver": "Handed over",
  "pickupBefore": "Pick up before {date}",
  "accept": "Accept",
  "decline": "Decline",
  "withdraw": "Drop out",
  "requested": "Requested",
  "accepted": "Accepted",
  "groupChat": "Group chat",
  "signIn": "Sign in",
  "email": "Email",
  "sendCode": "Send code",
  "code": "Code",
  "verify": "Verify",
  "join": "Join",
  "pasteListing": "Discogs listing links",
  "zeroNow": "0 now · Free to drop out",
  "orderId": "Discogs order number",
  "saveOrderId": "Save",
  "notFound": "Order not found",
  "notAffiliated": "Wenyl is not affiliated with Discogs. \"Discogs\" is a trademark of Zink Media, LLC."
}
```

- [ ] **Step 8: Copier en `de`, `es`, `fr`**

```bash
for l in de es fr; do cp web/i18n/en.json web/i18n/$l.json; done
```

- [ ] **Step 9: Lancer les tests et le contrôle**

Run: `~/.local/bin/node --test shared/ && ~/.local/bin/node scripts/check-i18n.mjs`
Expected: `# fail 0` puis `i18n: complete`

- [ ] **Step 10: Commit**

```bash
git add shared/i18n-check.js shared/i18n-check.test.js scripts/check-i18n.mjs extension/_locales web/i18n
git commit -m "feat: fichiers de traduction et contrôle de complétude"
```

---

### Task 4: Base de données Supabase

Deux projets Supabase à créer par LM dans son compte (gratuit) : `wenyl-test` et `wenyl-beta`, région Europe. Activer l'authentification par email avec **code à 6 chiffres** (Authentication → Providers → Email → « Email OTP »), sans lien magique.

**Files:**
- Create: `supabase/migrations/0001_init.sql`
- Test: `supabase/tests/0001_rls.sql`
- Create: `scripts/load-postcodes.mjs`

**Interfaces:**
- Produces (tables) : `profiles`, `open_orders`, `participations`, `handover_codes`, `reports`, `postcodes`.
- Produces (RPC, appelées via `supabase.rpc(nom, args)`) :
  - `locate_postcode(p_country text, p_postcode text) returns table(lat float8, lng float8)`
  - `upsert_profile(p jsonb) returns profiles` — champs acceptés : `discogs_username, discogs_since, rating, rating_count, country, postcode, lat, lng, radius_km, phone, payment_methods, lang`
  - `open_order(p jsonb) returns open_orders` — `seller, seller_country, postcode, lat, lng, handover_details, group_link, free_shipping_threshold_cents, currency, records` (disques de l'organisateur, même format que `participations.records`)
  - `request_join(p_code text, p_records jsonb) returns participations`
  - `set_participation_status(p_id uuid, p_status text) returns participations` — organisateur : `accepted`, `removed`, `paid` ; participant : `withdrawn` (avant clôture)
  - `mark_cart_added(p_id uuid) returns void`
  - `close_order(p_order uuid, p_shipping_cents int, p_tax_cents int, p_dues jsonb) returns open_orders` — `p_dues` : `[{ "participation_id": uuid, "ship_cents": int, "tax_cents": int, "due_cents": int }]`
  - `set_order_status(p_order uuid, p_status text, p_discogs_order_id text default null) returns open_orders` — `ordered`, `arrived`, `cancelled`
  - `confirm_handover(p_participation uuid, p_code text) returns boolean`
  - `order_view(p_code text) returns jsonb` — tout ce que la page de commande affiche pour l'utilisateur connecté.

- [ ] **Step 1: Écrire `supabase/migrations/0001_init.sql`**

```sql
create extension if not exists postgis;

create table postcodes (
  country text not null,
  postcode text not null,
  lat float8 not null,
  lng float8 not null,
  primary key (country, postcode)
);

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  discogs_username text unique,
  discogs_since date,
  rating numeric(5,2),
  rating_count int,
  country text,
  postcode text,
  location geography(point),
  radius_km int not null default 10 check (radius_km between 1 and 50),
  phone text unique,
  payment_methods jsonb not null default '[]',
  lang text not null default 'en' check (lang in ('en','de','es','fr')),
  free_join_used boolean not null default false,
  pass_until timestamptz,
  created_at timestamptz not null default now()
);

create table open_orders (
  id uuid primary key default gen_random_uuid(),
  code text unique not null default upper(substr(md5(gen_random_uuid()::text), 1, 5)),
  organiser uuid not null references profiles on delete cascade,
  seller text not null,
  seller_country text,
  postcode text not null,
  location geography(point) not null,
  handover_details text,
  group_link text,
  free_shipping_threshold_cents int,
  currency text not null default 'EUR',
  status text not null default 'open'
    check (status in ('open','closed','ordered','arrived','done','cancelled')),
  shipping_cents int,
  tax_cents int,
  discogs_order_id text,
  closed_at timestamptz,
  arrived_at timestamptz,
  created_at timestamptz not null default now()
);

create table participations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references open_orders on delete cascade,
  member uuid not null references profiles on delete cascade,
  is_organiser boolean not null default false,
  status text not null default 'requested'
    check (status in ('requested','accepted','paid','handed','withdrawn','removed','not_collected')),
  records jsonb not null, -- [{listing_id, title, media, sleeve, price_cents}]
  cart_added_at timestamptz,
  ship_cents int,
  tax_cents int,
  due_cents int,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  paid_at timestamptz,
  handed_at timestamptz,
  unique (order_id, member)
);

create table handover_codes (
  participation_id uuid primary key references participations on delete cascade,
  code text not null default lpad((floor(random() * 10000))::int::text, 4, '0')
);

create table reports (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references profiles default auth.uid(),
  target uuid references profiles,
  order_id uuid references open_orders,
  body text not null,
  created_at timestamptz not null default now()
);

-- Lecture directe interdite partout ; tout passe par les RPC ci-dessous (security definer).
alter table postcodes enable row level security;
alter table profiles enable row level security;
alter table open_orders enable row level security;
alter table participations enable row level security;
alter table handover_codes enable row level security;
alter table reports enable row level security;

create policy own_profile_read on profiles for select using (id = auth.uid());
create policy insert_report on reports for insert with check (author = auth.uid());

-- Aides ------------------------------------------------------------------

create function point_of(lat float8, lng float8) returns geography
language sql immutable as $$
  select st_setsrid(st_makepoint(round(lng::numeric, 2)::float8, round(lat::numeric, 2)::float8), 4326)::geography
$$;

create function done_orders_count(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from open_orders where organiser = p_user and status = 'done'
$$;

create function handovers_count(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from participations pa join open_orders o on o.id = pa.order_id
  where o.organiser = p_user and pa.status = 'handed' and not pa.is_organiser
$$;

-- RPC --------------------------------------------------------------------

create function locate_postcode(p_country text, p_postcode text)
returns table(lat float8, lng float8)
language sql stable security definer set search_path = public as $$
  select lat, lng from postcodes where country = upper(p_country) and postcode = upper(replace(p_postcode, ' ', ''))
$$;

create function upsert_profile(p jsonb) returns profiles
language plpgsql security definer set search_path = public as $$
declare r profiles;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  insert into profiles (id) values (auth.uid()) on conflict (id) do nothing;
  update profiles set
    discogs_username = coalesce(p->>'discogs_username', discogs_username),
    discogs_since    = coalesce((p->>'discogs_since')::date, discogs_since),
    rating           = coalesce((p->>'rating')::numeric, rating),
    rating_count     = coalesce((p->>'rating_count')::int, rating_count),
    country          = coalesce(p->>'country', country),
    postcode         = coalesce(p->>'postcode', postcode),
    location         = case when p ? 'lat' then point_of((p->>'lat')::float8, (p->>'lng')::float8) else location end,
    radius_km        = coalesce((p->>'radius_km')::int, radius_km),
    phone            = coalesce(p->>'phone', phone),
    payment_methods  = coalesce(p->'payment_methods', payment_methods),
    lang             = coalesce(p->>'lang', lang)
  where id = auth.uid()
  returning * into r;
  return r;
end $$;

create function open_order(p jsonb) returns open_orders
language plpgsql security definer set search_path = public as $$
declare me profiles; o open_orders; pa participations;
begin
  select * into me from profiles where id = auth.uid();
  if me.id is null then raise exception 'not_signed_in'; end if;
  if me.discogs_since is null or me.discogs_since > current_date - interval '1 year'
     or coalesce(me.rating_count, 0) < 10 or coalesce(me.rating, 0) < 98 then
    raise exception 'not_eligible_organiser';
  end if;
  insert into open_orders (organiser, seller, seller_country, postcode, location, handover_details,
                           group_link, free_shipping_threshold_cents, currency)
  values (me.id, p->>'seller', p->>'seller_country', p->>'postcode',
          point_of((p->>'lat')::float8, (p->>'lng')::float8), p->>'handover_details',
          nullif(p->>'group_link', ''), (p->>'free_shipping_threshold_cents')::int, coalesce(p->>'currency', 'EUR'))
  returning * into o;
  insert into participations (order_id, member, is_organiser, status, records, cart_added_at, accepted_at)
  values (o.id, me.id, true, 'accepted', coalesce(p->'records', '[]'), now(), now())
  returning * into pa;
  insert into handover_codes (participation_id) values (pa.id);
  return o;
end $$;

create function request_join(p_code text, p_records jsonb) returns participations
language plpgsql security definer set search_path = public as $$
declare me profiles; o open_orders; pa participations; goods int;
begin
  select * into me from profiles where id = auth.uid();
  if me.id is null then raise exception 'not_signed_in'; end if;
  if me.discogs_since is null or me.discogs_since > current_date - interval '3 months' then
    raise exception 'account_too_new';
  end if;
  select * into o from open_orders where code = upper(p_code);
  if o.id is null or o.status <> 'open' then raise exception 'order_not_open'; end if;
  select coalesce(sum((r->>'price_cents')::int), 0) into goods from jsonb_array_elements(p_records) r;
  if done_orders_count(o.organiser) < 3 and goods > 6000 then raise exception 'over_cap'; end if;
  -- ponytail: quota du pass contrôlé au lot 3 ; en beta tout est gratuit.
  insert into participations (order_id, member, records) values (o.id, me.id, p_records)
  on conflict (order_id, member) do update set records = excluded.records, status = 'requested', cart_added_at = null
  returning * into pa;
  insert into handover_codes (participation_id) values (pa.id) on conflict do nothing;
  return pa;
end $$;

create function set_participation_status(p_id uuid, p_status text) returns participations
language plpgsql security definer set search_path = public as $$
declare pa participations; o open_orders;
begin
  select * into pa from participations where id = p_id;
  select * into o from open_orders where id = pa.order_id;
  if o.organiser = auth.uid() and p_status in ('accepted','removed') and o.status = 'open' then
    update participations set status = p_status, accepted_at = case when p_status = 'accepted' then now() end
    where id = p_id returning * into pa;
  elsif o.organiser = auth.uid() and p_status = 'paid' and o.status = 'closed' and pa.status = 'accepted' then
    update participations set status = 'paid', paid_at = now() where id = p_id returning * into pa;
    update profiles set free_join_used = true where id = pa.member;
  elsif pa.member = auth.uid() and p_status = 'withdrawn' and o.status = 'open' and not pa.is_organiser then
    update participations set status = 'withdrawn' where id = p_id returning * into pa;
  else
    raise exception 'not_allowed';
  end if;
  return pa;
end $$;

create function mark_cart_added(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update participations pa set cart_added_at = now()
  from open_orders o where pa.id = p_id and o.id = pa.order_id and o.organiser = auth.uid()
$$;

create function close_order(p_order uuid, p_shipping_cents int, p_tax_cents int, p_dues jsonb) returns open_orders
language plpgsql security definer set search_path = public as $$
declare o open_orders; d jsonb;
begin
  select * into o from open_orders where id = p_order and organiser = auth.uid() and status = 'open';
  if o.id is null then raise exception 'not_allowed'; end if;
  -- ponytail: parts calculées par l'extension de l'organisateur (shared/split.js) ;
  -- chaque membre voit le port total et son nombre de disques pour vérifier.
  for d in select * from jsonb_array_elements(p_dues) loop
    update participations set ship_cents = (d->>'ship_cents')::int, tax_cents = (d->>'tax_cents')::int,
      due_cents = (d->>'due_cents')::int
    where id = (d->>'participation_id')::uuid and order_id = p_order and status = 'accepted';
  end loop;
  update participations set status = 'removed' where order_id = p_order and status = 'requested';
  update participations set status = 'paid', paid_at = now() where order_id = p_order and is_organiser;
  update open_orders set status = 'closed', closed_at = now(), shipping_cents = p_shipping_cents, tax_cents = p_tax_cents
  where id = p_order returning * into o;
  return o;
end $$;

create function set_order_status(p_order uuid, p_status text, p_discogs_order_id text default null) returns open_orders
language plpgsql security definer set search_path = public as $$
declare o open_orders;
begin
  select * into o from open_orders where id = p_order and organiser = auth.uid();
  if o.id is null then raise exception 'not_allowed'; end if;
  if p_status = 'ordered' and o.status = 'closed' then
    update participations set status = 'removed' where order_id = p_order and status = 'accepted';
    update open_orders set status = 'ordered', discogs_order_id = p_discogs_order_id where id = p_order returning * into o;
  elsif p_status = 'arrived' and o.status = 'ordered' then
    update open_orders set status = 'arrived', arrived_at = now() where id = p_order returning * into o;
  elsif p_status = 'cancelled' and o.status in ('open','closed') then
    update open_orders set status = 'cancelled' where id = p_order returning * into o;
  else
    raise exception 'not_allowed';
  end if;
  return o;
end $$;

create function confirm_handover(p_participation uuid, p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  select exists (
    select 1 from participations pa
    join open_orders o on o.id = pa.order_id
    join handover_codes h on h.participation_id = pa.id
    where pa.id = p_participation and o.organiser = auth.uid() and o.status = 'arrived'
      and pa.status = 'paid' and h.code = p_code
  ) into ok;
  if ok then
    update participations set status = 'handed', handed_at = now() where id = p_participation;
    update open_orders o set status = 'done' where o.id = (select order_id from participations where id = p_participation)
      and not exists (select 1 from participations where order_id = o.id and status = 'paid' and not is_organiser);
  end if;
  return ok;
end $$;

create function order_view(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o open_orders; me participations; is_org boolean; org profiles; res jsonb;
begin
  select * into o from open_orders where code = upper(p_code);
  if o.id is null then return null; end if;
  is_org := o.organiser = auth.uid();
  select * into me from participations where order_id = o.id and member = auth.uid();
  select * into org from profiles where id = o.organiser;
  res := jsonb_build_object(
    'id', o.id, 'code', o.code, 'seller', o.seller, 'status', o.status, 'currency', o.currency,
    'postcode', o.postcode, 'free_shipping_threshold_cents', o.free_shipping_threshold_cents,
    'shipping_cents', o.shipping_cents, 'tax_cents', o.tax_cents, 'discogs_order_id', o.discogs_order_id,
    'closed_at', o.closed_at, 'arrived_at', o.arrived_at, 'is_organiser', is_org,
    'organiser', jsonb_build_object(
      'since', org.discogs_since, 'rating', org.rating, 'rating_count', org.rating_count,
      'handovers', handovers_count(o.organiser),
      -- identité et moyens de paiement seulement pour l'organisateur lui-même et les membres ayant demandé
      'username', case when is_org or me.id is not null then org.discogs_username end,
      'phone', case when is_org or me.status in ('accepted','paid','handed') then org.phone end,
      'payment_methods', case when is_org or me.status in ('accepted','paid','handed') then org.payment_methods end),
    'group_link', case when is_org or me.status in ('accepted','paid','handed') then o.group_link end,
    'handover_details', case when is_org or me.status in ('accepted','paid','handed') then o.handover_details end,
    'counts', (select jsonb_build_object('members', count(*), 'records', coalesce(sum(jsonb_array_length(records)), 0),
                 'goods_cents', coalesce(sum((select sum((r->>'price_cents')::int) from jsonb_array_elements(records) r)), 0))
               from participations where order_id = o.id and status in ('accepted','paid','handed')),
    'me', case when me.id is null then null else jsonb_build_object(
      'id', me.id, 'status', me.status, 'records', me.records, 'ship_cents', me.ship_cents,
      'tax_cents', me.tax_cents, 'due_cents', me.due_cents,
      'code', (select code from handover_codes where participation_id = me.id and not me.is_organiser)) end,
    'members', case when is_org then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', pa.id, 'username', p.discogs_username, 'status', pa.status, 'records', pa.records,
        'is_organiser', pa.is_organiser, 'cart_added_at', pa.cart_added_at, 'due_cents', pa.due_cents)
        order by pa.created_at), '[]')
      from participations pa join profiles p on p.id = pa.member where pa.order_id = o.id) end
  );
  return res;
end $$;

-- Participations acceptées dont les disques ne sont pas encore dans le panier de l'organisateur.
create function pending_cart_adds() returns table(participation_id uuid, records jsonb)
language sql stable security definer set search_path = public as $$
  select pa.id, pa.records from participations pa join open_orders o on o.id = pa.order_id
  where o.organiser = auth.uid() and o.status = 'open' and pa.status = 'accepted' and pa.cart_added_at is null
$$;

-- Commandes ouvertes de l'utilisateur en tant qu'organisateur, pour le panneau du panier.
create function my_open_orders() returns setof open_orders
language sql stable security definer set search_path = public as $$
  select * from open_orders where organiser = auth.uid() and status = 'open'
$$;

revoke all on function point_of, done_orders_count, handovers_count from public, anon;
```

- [ ] **Step 2: Appliquer la migration au projet de test**

Dans l'éditeur SQL du projet `wenyl-test` (ou via le connecteur Supabase : `apply_migration`, nom `0001_init`), exécuter le fichier entier.
Expected: aucune erreur. `select count(*) from pg_proc where proname = 'order_view'` renvoie 1.

- [ ] **Step 3: Écrire le test RLS** — `supabase/tests/0001_rls.sql`

Ce script s'exécute dans une transaction annulée à la fin ; il simule deux utilisateurs.

```sql
begin;
-- deux utilisateurs factices ; les variables passent par set_config, car psql
-- ne substitue pas :'var' à l'intérieur des blocs DO $$ … $$.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'org@test.local'),
  ('00000000-0000-0000-0000-00000000000b', 'member@test.local');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select upsert_profile('{"discogs_username":"org_test","discogs_since":"2017-01-01","rating":99.6,"rating_count":214,"lat":48.8641,"lng":2.3780,"postcode":"75011","phone":"+33600000001","payment_methods":[{"type":"wero","handle":"+33600000001","preferred":true}]}');
select set_config('t.code', code, true)
from open_order('{"seller":"brooklyn-wax","postcode":"75011","lat":48.86,"lng":2.37,"free_shipping_threshold_cents":15000,"records":[{"listing_id":"1","title":"A","price_cents":2400}]}');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select upsert_profile('{"discogs_username":"member_test","discogs_since":"2020-01-01","lat":48.85,"lng":2.36,"postcode":"75011"}');

-- 1. un membre ne lit aucune table directement
do $$ begin
  if (select count(*) from open_orders) <> 0 then raise exception 'FAIL: lecture directe de open_orders'; end if;
  if (select count(*) from profiles) <> 1 then raise exception 'FAIL: un membre voit d''autres profils'; end if;
end $$;

-- 2. avant demande : pas de pseudo ni de téléphone de l'organisateur
do $$ declare v jsonb := order_view(current_setting('t.code')); begin
  if v->'organiser'->>'username' is not null then raise exception 'FAIL: pseudo visible avant demande'; end if;
  if v->'organiser'->>'phone' is not null then raise exception 'FAIL: téléphone visible avant demande'; end if;
end $$;

-- 3. plafond de 60 €
do $$ begin
  perform request_join(current_setting('t.code'), '[{"listing_id":"9","title":"Z","price_cents":7000}]');
  raise exception 'FAIL: plafond non appliqué';
exception when others then
  if sqlerrm <> 'over_cap' then raise; end if;
end $$;

-- 4. demande valide : pseudo visible, téléphone pas encore, code de remise présent
select set_config('t.pid', id::text, true)
from request_join(current_setting('t.code'), '[{"listing_id":"2","title":"B","price_cents":1800}]');
do $$ declare v jsonb := order_view(current_setting('t.code')); begin
  if v->'organiser'->>'username' is distinct from 'org_test' then raise exception 'FAIL: pseudo absent après demande'; end if;
  if v->'organiser'->>'phone' is not null then raise exception 'FAIL: téléphone visible avant acceptation'; end if;
  if coalesce(v->'me'->>'code', '') !~ '^\d{4}$' then raise exception 'FAIL: code de remise absent pour le membre'; end if;
end $$;

-- 5. l'organisateur accepte ; aucun code de remise dans ce qu'il reçoit
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select set_participation_status(current_setting('t.pid')::uuid, 'accepted');
do $$ declare v jsonb := order_view(current_setting('t.code')); begin
  if jsonb_path_exists(v, '$.members[*].code') or v->'me'->>'code' is not null then
    raise exception 'FAIL: code de remise visible par l''organisateur';
  end if;
end $$;

-- 6. le membre voit maintenant le téléphone
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
do $$ begin
  if order_view(current_setting('t.code'))->'organiser'->>'phone' is distinct from '+33600000001' then
    raise exception 'FAIL: téléphone absent après acceptation';
  end if;
end $$;

select 'ALL RLS CHECKS PASSED' as result;
rollback;
```

- [ ] **Step 4: Exécuter le test** avec `psql` sur la chaîne de connexion du projet de test (Settings → Database → Connection string) :

Run: `psql "$WENYL_TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/0001_rls.sql`
Expected: dernière ligne `ALL RLS CHECKS PASSED`, aucune ligne `FAIL`.

Si `psql` n'est pas installé : coller le script tel quel dans l'éditeur SQL du projet de test (même résultat attendu).

- [ ] **Step 5: Écrire `scripts/load-postcodes.mjs`**

GeoNames publie un fichier par pays (`https://download.geonames.org/export/zip/FR.zip`, `DE.zip`, `ES.zip`, `GB_full.csv.zip`), licence CC BY 4.0 (citer GeoNames dans les mentions légales). Télécharger et dézipper à la main dans `data/postcodes/` (non commité), puis :

```js
// Usage : SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/load-postcodes.mjs data/postcodes/FR.txt ...
import { readFileSync } from 'node:fs';

const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis'); process.exit(1); }

for (const file of process.argv.slice(2)) {
  const seen = new Map();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const c = line.split('\t'); // pays, code, lieu, ..., lat (9), lng (10)
    if (c.length < 11) continue;
    const k = c[0] + '|' + c[1].replace(/\s/g, '').toUpperCase();
    if (!seen.has(k)) seen.set(k, { country: c[0], postcode: c[1].replace(/\s/g, '').toUpperCase(), lat: +c[9], lng: +c[10] });
  }
  const rows = [...seen.values()];
  for (let i = 0; i < rows.length; i += 1000) {
    const res = await fetch(`${url}/rest/v1/postcodes`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates' },
      body: JSON.stringify(rows.slice(i, i + 1000)),
    });
    if (!res.ok) { console.error(file, i, res.status, await res.text()); process.exit(1); }
  }
  console.log(`${file}: ${rows.length} codes`);
}
```

- [ ] **Step 6: Charger FR et vérifier**

Run: `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... ~/.local/bin/node scripts/load-postcodes.mjs data/postcodes/FR.txt`
Expected: `data/postcodes/FR.txt: <n> codes` avec n > 6000. Puis dans l'éditeur SQL : `select * from locate_postcode('FR','75011')` → une ligne, lat ≈ 48.86.

La clé `service_role` ne doit jamais être commitée ni mise dans l'extension. Charger ensuite DE, ES, GB.

- [ ] **Step 7: Commit**

```bash
echo "data/" >> .gitignore
git add .gitignore supabase/migrations/0001_init.sql supabase/tests/0001_rls.sql scripts/load-postcodes.mjs
git commit -m "feat: schéma Supabase, RPC et test des droits"
```

---

### Task 5: Squelette de l'extension, lecture de Discogs

**Files:**
- Create: `extension/manifest.json`, `extension/lib/config.js`, `extension/lib/format.js`, `extension/lib/discogs-dom.js`, `extension/vendor/supabase.js`, `extension/ui.css`
- Test: `extension/test/discogs-dom.html`, `extension/test/discogs-dom.test.js`

**Interfaces:**
- Consumes: fixtures `extension/test/fixtures/{cart,profile,page-with-datalayer}.html` et sélecteurs de `docs/validation-lot0.md` (Task 1, faite le 30/11/2026).
- Produces:
  - `readCart(doc: Document) => Array<{ seller: string, currency: string, shippingCents: number|null, thresholdCents: number|null, records: Array<{ listingId: string, title: string, priceCents: number }>, block: Element }>`
  - `readMe(doc: Document) => string|null` (pseudo connecté)
  - `readProfile(doc: Document) => { since: string|null, rating: number|null, ratingCount: number|null }`
  - `parseMoney(text: string) => { cents: number, currency: string }|null`
  - `money(cents: number, currency: string, lang: string) => string` (dans `format.js`)
  - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `WEB_URL` (dans `config.js`)

- [ ] **Step 1: `extension/manifest.json`**

```json
{
  "manifest_version": 3,
  "name": "__MSG_extName__",
  "description": "__MSG_extDescription__",
  "version": "0.1.0",
  "default_locale": "en",
  "permissions": ["storage", "geolocation"],
  "host_permissions": ["https://www.discogs.com/*"],
  "action": { "default_popup": "popup/popup.html" },
  "content_scripts": [
    {
      "matches": ["https://www.discogs.com/*"],
      "js": ["vendor/supabase.js", "content/boot.js"],
      "css": ["ui.css"],
      "run_at": "document_idle"
    }
  ],
  "web_accessible_resources": [
    { "resources": ["lib/*.js", "content/*.js", "shared/*.js"], "matches": ["https://www.discogs.com/*"] }
  ]
}
```

Les scripts de contenu MV3 ne sont pas des modules ; `content/boot.js` charge les modules par `import()` :

`extension/content/boot.js`

```js
(async () => {
  const load = p => import(chrome.runtime.getURL(p));
  const { start: sync } = await load('content/sync.js');
  sync();
  if (location.pathname.startsWith('/sell/cart')) {
    const { start: cart } = await load('content/cart.js');
    cart();
  }
})();
```

`shared/split.js` doit être accessible à l'extension : le copier au moment du chargement (pas de lien symbolique dans les extensions Chrome) :

```json
// package.json, ajouter dans "scripts"
"ext": "mkdir -p extension/shared && cp shared/split.js extension/shared/split.js"
```

et `extension/shared/` dans `.gitignore`.

- [ ] **Step 2: Embarquer supabase-js**

```bash
mkdir -p extension/vendor
curl -sSfL https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js -o extension/vendor/supabase.js
head -c 80 extension/vendor/supabase.js
```

Expected: début d'un fichier JavaScript minifié (pas de `<html`). Le fichier définit `globalThis.supabase`.

- [ ] **Step 3: `extension/lib/config.js`** (valeurs du projet `wenyl-test` ; clé publique « anon », jamais la clé service_role)

```js
export const SUPABASE_URL = 'https://<projet-test>.supabase.co';
export const SUPABASE_ANON_KEY = '<clé anon du projet test>';
export const WEB_URL = 'https://wenyl-test.vercel.app';
```

- [ ] **Step 4: `extension/lib/format.js`**

```js
const LOCALES = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' };

export function uiLang() {
  const l = chrome.i18n.getUILanguage().slice(0, 2);
  return LOCALES[l] ? l : 'en';
}

export function money(cents, currency, lang = uiLang()) {
  return new Intl.NumberFormat(LOCALES[lang], { style: 'currency', currency, maximumFractionDigits: cents % 100 ? 2 : 0 })
    .format(cents / 100);
}

export const t = (key, ...subs) => chrome.i18n.getMessage(key, subs.map(String));
```

- [ ] **Step 5: Écrire le test qui échoue** — `extension/test/discogs-dom.test.js` (exécuté dans Chrome par la page de test, car il faut un vrai `DOMParser`)

```js
import { readCart, parseMoney, readProfile, readMe } from '../lib/discogs-dom.js';

const results = [];
const check = (name, cond) => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}`);
const load = async f => new DOMParser().parseFromString(await (await fetch(`fixtures/${f}`)).text(), 'text/html');

const cart = readCart(await load('cart.html'));
check('deux vendeurs', cart.length === 2);
check('nom du vendeur', cart[0]?.seller === 'example-seller');
check('annonces dédoublonnées', cart[0]?.records.map(r => r.listingId).join() === '1111111111,2222222222');
check('titre', cart[0]?.records[0].title === 'Artist A - Title A (12")');
check('prix en centimes', cart[0]?.records.map(r => r.priceCents).join() === '2400,2000');
check('port lu dans le menu', cart[0]?.shippingCents === 1800);
check('seuil de livraison offerte', cart[0]?.thresholdCents === 15000);
check('devise EUR', cart[0]?.currency === 'EUR');
check('vendeur US : USD, port 29 $, pas de seuil', cart[1]?.currency === 'USD' && cart[1].shippingCents === 2900 && cart[1].thresholdCents === null);

check('parseMoney €24.00 EUR', parseMoney('€24.00 EUR')?.cents === 2400 && parseMoney('€24.00 EUR').currency === 'EUR');
check('parseMoney £1,234.50', parseMoney('£1,234.50')?.cents === 123450);
check('parseMoney 24,00 €', parseMoney('24,00 €')?.cents === 2400);
check('parseMoney dernier montant', parseMoney('Standard - Normal - €18.00')?.cents === 1800);

const prof = readProfile(await load('profile.html'));
check('profil : inscription', prof.since === '2018-09-08');
check('profil : avis vendeur + acheteur', prof.ratingCount === 8836);
check('profil : pourcentage', prof.rating === 100);

check('pseudo depuis le dataLayer', readMe(await load('page-with-datalayer.html')) === 'example-user');

document.body.innerHTML = `<pre>${results.join('\n')}</pre>`;
document.title = results.some(r => r.startsWith('FAIL')) ? 'FAIL' : 'PASS';
```

`extension/test/discogs-dom.html`

```html
<!doctype html><meta charset="utf-8"><title>…</title>
<script type="module" src="discogs-dom.test.js"></script>
```

- [ ] **Step 6: Lancer le test, il doit échouer**

Run: charger l'extension non empaquetée (`chrome://extensions` → mode développeur → « Charger l'extension non empaquetée » → dossier `extension/`), puis ouvrir `chrome-extension://<id>/test/discogs-dom.html`.
Expected: erreur de module introuvable `discogs-dom.js` dans la console, titre « … ».

- [ ] **Step 7: Écrire `extension/lib/discogs-dom.js`** — remplacer chaque valeur de `SEL` par le sélecteur noté au lot 0 si différent.

```js
// Seul fichier qui connaît la structure des pages Discogs (relevée le 30/11/2026,
// docs/validation-lot0.md). Aucun repère textuel sauf « Joined on », voir readProfile.
export const SEL = {
  cartBlock: 'div.order_container[id^="cart-order-"]',
  cartSellerLink: '.user_thumbnail_with_username a[href*="/seller/"]',
  cartItemRow: 'tr.order_row',
  cartItemLink: 'a[href*="/sell/item/"]',
  cartItemPrice: 'td.price',
  cartShipping: 'select.shipping_method',
  cartFreeShipping: '.order_free_shipping',
  profileSellerFeedback: 'a[href*="/sell/seller_feedback/"]',
  profileBuyerFeedback: 'a[href*="/sell/buyer_feedback/"]',
};

const SYMBOLS = { '€': 'EUR', '£': 'GBP', 'CA$': 'CAD', 'A$': 'AUD', 'MX$': 'MXN', '$': 'USD', '¥': 'JPY', 'CHF': 'CHF' };

// Montant d'un texte Discogs (« €24.00 EUR », « $1,234.50 », « 24,00 € »). Prend le dernier montant du texte.
export function parseMoney(text) {
  if (!text) return null;
  const s = text.replace(/\s+/g, ' ').trim();
  const code = s.match(/\b(EUR|GBP|USD|JPY|CHF|CAD|AUD|MXN)\b/)?.[1];
  const sym = Object.keys(SYMBOLS).find(k => s.includes(k));
  const nums = s.match(/\d[\d.,]*/g);
  if (!nums || !(code || sym)) return null;
  const n = nums[nums.length - 1];
  const m = n.match(/^(.*)[.,](\d{2})$/);
  const units = (m ? m[1] : n).replace(/[.,]/g, '');
  const cents = Number(units) * 100 + (m ? Number(m[2]) : 0);
  return Number.isFinite(cents) ? { cents, currency: code ?? SYMBOLS[sym] } : null;
}

const listingId = a => a?.getAttribute('href')?.match(/\/sell\/item\/(\d+)/)?.[1] ?? null;

export function readCart(doc) {
  return [...doc.querySelectorAll(SEL.cartBlock)].map(block => {
    const seller = block.querySelector(SEL.cartSellerLink)?.getAttribute('href')?.match(/\/seller\/([^/?#]+)/)?.[1] ?? '';
    const records = [...block.querySelectorAll(SEL.cartItemRow)].map(row => {
      const link = [...row.querySelectorAll(SEL.cartItemLink)].find(a => a.textContent.trim()) ?? row.querySelector(SEL.cartItemLink);
      const price = parseMoney(row.querySelector(SEL.cartItemPrice)?.textContent);
      return { listingId: listingId(link), title: link?.textContent.trim() ?? '', priceCents: price?.cents ?? 0, currency: price?.currency };
    }).filter(r => r.listingId);
    const shipSel = block.querySelector(SEL.cartShipping);
    const ship = parseMoney(shipSel?.selectedOptions?.[0]?.textContent ?? shipSel?.querySelector('option[selected]')?.textContent);
    const free = parseMoney(block.querySelector(SEL.cartFreeShipping)?.textContent);
    return {
      seller: decodeURIComponent(seller),
      currency: records[0]?.currency ?? ship?.currency ?? 'EUR',
      shippingCents: ship?.cents ?? null,
      thresholdCents: free?.cents ?? null,
      records: records.map(({ currency, ...r }) => r),
      block,
    };
  }).filter(b => b.seller);
}

// Le pseudo n'est pas dans le DOM de l'en-tête mais dans le dataLayer (script inline).
export function readMe(doc) {
  for (const s of doc.querySelectorAll('script:not([src])')) {
    const m = s.textContent.match(/"username"\s*:\s*"([^"]+)"/);
    if (m) return m[1];
  }
  return null;
}

const count = el => (el ? Number(el.textContent.replace(/[^\d]/g, '')) || 0 : 0);

export function readProfile(doc) {
  // ponytail: « Joined on <date> » n'existe qu'en anglais ; dans une autre langue, since = null
  // et l'organisateur est refusé (message). Chercher un attribut daté si Discogs en ajoute un.
  const joined = [...doc.querySelectorAll('li')].map(li => li.textContent.trim()).find(t => /^Joined on /.test(t));
  const ts = joined ? Date.parse(joined.replace(/^Joined on /, '') + ' UTC') : NaN;
  const pct = [...doc.querySelectorAll('strong')].map(e => e.textContent.trim()).find(t => /^\d{1,3}(?:\.\d+)?%$/.test(t));
  return {
    since: Number.isNaN(ts) ? null : new Date(ts).toISOString().slice(0, 10),
    ratingCount: count(doc.querySelector(SEL.profileSellerFeedback)) + count(doc.querySelector(SEL.profileBuyerFeedback)),
    rating: pct ? Number(pct.replace('%', '')) : null,
  };
}
```

- [ ] **Step 8: Relancer la page de test**

Run: recharger l'extension, rouvrir `chrome-extension://<id>/test/discogs-dom.html`.
Expected: titre `PASS`, 17 lignes `PASS`.

- [ ] **Step 9: `extension/ui.css`** (panneau injecté, design utilitaire)

```css
.wy{all:revert;font:14px/1.45 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:#101318;
  border:1.5px solid #1660D8;border-radius:8px;background:#fff;margin:12px 0;overflow:hidden;font-variant-numeric:tabular-nums}
.wy *{box-sizing:border-box}
.wy-h{display:flex;justify-content:space-between;gap:8px;padding:8px 12px;background:#EAF1FD;font-size:12px;color:#5D6570}
.wy-h b{color:#1660D8}
.wy-b{padding:12px;display:flex;flex-direction:column;gap:10px}
.wy-btn{appearance:none;border:1px solid #1660D8;border-radius:8px;background:#1660D8;color:#fff;font:600 13.5px inherit;padding:9px 14px;cursor:pointer}
.wy-btn:disabled{opacity:.45;cursor:not-allowed}
.wy-btn.sec{background:#fff;color:#101318;border-color:#C4C9D2}
.wy-bar{height:8px;border-radius:4px;background:#EEF0F3;overflow:hidden}
.wy-bar i{display:block;height:100%;background:#0D7A4E}
.wy-good{color:#0D7A4E;font-weight:600}
.wy-muted{color:#5D6570;font-size:12.5px}
.wy-row{display:flex;justify-content:space-between;gap:10px}
.wy input[type=text]{font:inherit;border:1px solid #C4C9D2;border-radius:8px;padding:7px 9px;width:100%}
.wy label{display:flex;flex-direction:column;gap:4px;font-size:12.5px;font-weight:500}
.wy-list{border:1px solid #DCDFE5;border-radius:8px}
.wy-list>div{display:flex;justify-content:space-between;gap:8px;padding:8px 10px;border-bottom:1px solid #DCDFE5;font-size:13px}
.wy-list>div:last-child{border-bottom:0}
```

- [ ] **Step 10: Commit**

```bash
git add extension/manifest.json extension/content/boot.js extension/lib extension/vendor extension/ui.css extension/test package.json .gitignore
git commit -m "feat: squelette de l'extension et lecture des pages Discogs"
```

---

### Task 6: Connexion, profil et localisation (fenêtre de l'extension)

**Files:**
- Create: `extension/lib/api.js`, `extension/popup/popup.html`, `extension/popup/popup.js`
- Create: `extension/content/sync.js` (partie lecture du profil Discogs ; l'ajout au panier vient en Task 8)

**Interfaces:**
- Consumes: `SUPABASE_URL`, `SUPABASE_ANON_KEY` (Task 5) ; RPC `upsert_profile`, `locate_postcode` (Task 4).
- Produces:
  - `api()` → client Supabase partagé (session stockée dans `chrome.storage.local`)
  - `rpc(name: string, args?: object) => Promise<any>` (lève une `Error(message)` avec le code SQL, ex. `not_eligible_organiser`)
  - `getProfile() => Promise<object|null>`

- [ ] **Step 1: `extension/lib/api.js`**

```js
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const storage = {
  getItem: async k => (await chrome.storage.local.get(k))[k] ?? null,
  setItem: (k, v) => chrome.storage.local.set({ [k]: v }),
  removeItem: k => chrome.storage.local.remove(k),
};

let client;
export function api() {
  client ??= globalThis.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  return client;
}

export async function rpc(name, args = {}) {
  const { data, error } = await api().rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

export async function getProfile() {
  const { data } = await api().from('profiles').select('*').maybeSingle();
  return data;
}
```

Dans la fenêtre (popup), `supabase.js` est chargé par une balise `<script>` avant le module.

- [ ] **Step 2: `extension/popup/popup.html`**

```html
<!doctype html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="../ui.css">
<style>
  body{margin:0;width:340px;font:14px/1.45 Inter,system-ui,sans-serif;color:#101318;background:#fff}
  main{padding:12px;display:flex;flex-direction:column;gap:12px}
  section{display:flex;flex-direction:column;gap:8px}
  h2{font-size:14px;margin:0}
  .pm{display:grid;grid-template-columns:auto 1fr auto;gap:6px;align-items:center}
  .pm input[type=text]{grid-column:2 / 4}
  footer{font-size:11px;color:#8A919B;padding:8px 12px;border-top:1px solid #DCDFE5}
  [hidden]{display:none!important}
</style>
</head><body class="wy">
<main>
  <section id="signin">
    <h2 data-i18n="signIn"></h2>
    <label><span data-i18n="email"></span><input type="text" id="email" autocomplete="email"></label>
    <button class="wy-btn" id="send" data-i18n="sendCode"></button>
    <label hidden id="codeRow"><span data-i18n="code"></span><input type="text" id="code" inputmode="numeric" maxlength="6"></label>
    <button class="wy-btn" id="verify" hidden data-i18n="verify"></button>
    <p class="wy-muted" id="authMsg"></p>
  </section>

  <section id="where" hidden>
    <h2 data-i18n="whereTitle"></h2>
    <button class="wy-btn sec" id="geo" data-i18n="useMyLocation"></button>
    <div class="wy-row">
      <label style="width:110px"><span data-i18n="country"></span>
        <select id="country"><option>FR</option><option>DE</option><option>ES</option><option>GB</option></select></label>
      <label style="flex:1"><span data-i18n="postcode"></span><input type="text" id="postcode"></label>
    </div>
    <label><span><span data-i18n="radius"></span> <b id="radiusOut"></b></span>
      <input type="range" id="radius" min="1" max="50" value="10"></label>
    <p class="wy-muted" id="whereSum"></p>
    <p class="wy-muted" data-i18n="locationPrivacy"></p>
  </section>

  <section id="pay" hidden>
    <label><span data-i18n="phone"></span><input type="text" id="phone" autocomplete="tel"></label>
    <h2 data-i18n="paymentMethods"></h2>
    <div class="pm"><input type="checkbox" id="pm-wero"><span>Wero</span><label><input type="radio" name="pref" value="wero"></label><input type="text" id="h-wero"></div>
    <div class="pm"><input type="checkbox" id="pm-revolut"><span>Revolut</span><label><input type="radio" name="pref" value="revolut"></label><input type="text" id="h-revolut"></div>
    <div class="pm"><input type="checkbox" id="pm-paypal"><span>PayPal</span><label><input type="radio" name="pref" value="paypal"></label><input type="text" id="h-paypal"></div>
    <button class="wy-btn" id="save" data-i18n="save"></button>
    <button class="wy-btn sec" id="signout" data-i18n="signOut"></button>
  </section>
</main>
<footer data-i18n="notAffiliated"></footer>
<script src="../vendor/supabase.js"></script>
<script type="module" src="popup.js"></script>
</body></html>
```

- [ ] **Step 3: `extension/popup/popup.js`**

```js
import { api, rpc, getProfile } from '../lib/api.js';
import { t } from '../lib/format.js';

const $ = id => document.getElementById(id);
document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
const METHODS = ['wero', 'revolut', 'paypal'];
let point = null; // { lat, lng } arrondi au km

async function show() {
  const { data: { session } } = await api().auth.getSession();
  $('signin').hidden = !!session;
  $('where').hidden = $('pay').hidden = !session;
  if (!session) return;
  const p = (await getProfile()) ?? {};
  $('country').value = p.country ?? 'FR';
  $('postcode').value = p.postcode ?? '';
  $('radius').value = p.radius_km ?? 10;
  $('phone').value = p.phone ?? '';
  for (const m of METHODS) {
    const pm = (p.payment_methods ?? []).find(x => x.type === m);
    $('pm-' + m).checked = !!pm;
    $('h-' + m).value = pm?.handle ?? '';
    if (pm?.preferred) document.querySelector(`input[name=pref][value=${m}]`).checked = true;
  }
  summary();
}

function summary() {
  $('radiusOut').textContent = $('radius').value + ' km';
  $('whereSum').textContent = t('alertsWithin', $('radius').value, $('postcode').value || '…');
}

$('send').onclick = async () => {
  const { error } = await api().auth.signInWithOtp({ email: $('email').value.trim(), options: { shouldCreateUser: true } });
  $('authMsg').textContent = error ? error.message : '';
  if (!error) { $('codeRow').hidden = false; $('verify').hidden = false; }
};
$('verify').onclick = async () => {
  const { error } = await api().auth.verifyOtp({ email: $('email').value.trim(), token: $('code').value.trim(), type: 'email' });
  $('authMsg').textContent = error ? error.message : '';
  if (!error) show();
};
$('signout').onclick = async () => { await api().auth.signOut(); show(); };

$('radius').oninput = summary;
$('postcode').oninput = () => { point = null; summary(); };
$('geo').onclick = () => navigator.geolocation.getCurrentPosition(
  pos => { point = { lat: +pos.coords.latitude.toFixed(2), lng: +pos.coords.longitude.toFixed(2) }; $('postcode').placeholder = '✓'; },
  err => { $('whereSum').textContent = err.message; },
);

$('save').onclick = async () => {
  let where = point;
  if (!where && $('postcode').value) {
    const [row] = await rpc('locate_postcode', { p_country: $('country').value, p_postcode: $('postcode').value });
    if (!row) { $('whereSum').textContent = '?'; return; }
    where = { lat: +row.lat.toFixed(2), lng: +row.lng.toFixed(2) };
  }
  const pref = document.querySelector('input[name=pref]:checked')?.value;
  const payment_methods = METHODS.filter(m => $('pm-' + m).checked && $('h-' + m).value.trim())
    .map(m => ({ type: m, handle: $('h-' + m).value.trim(), preferred: m === pref }));
  await rpc('upsert_profile', { p: {
    country: $('country').value, postcode: $('postcode').value.replace(/\s/g, '').toUpperCase(),
    ...(where ?? {}), radius_km: +$('radius').value, phone: $('phone').value.trim() || null,
    payment_methods, lang: chrome.i18n.getUILanguage().slice(0, 2),
  } });
  $('save').textContent = t('saved');
};

show();
```

- [ ] **Step 4: `extension/content/sync.js` — lecture du pseudo et du profil Discogs**

```js
import { api, rpc, getProfile } from '../lib/api.js';
import { readMe, readProfile } from '../lib/discogs-dom.js';

const DAY = 86400000;

// Met à jour pseudo, ancienneté et avis au plus une fois par jour.
async function syncProfile() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return;
  const me = readMe(document);
  if (!me) return;
  const { lastProfileSync = 0 } = await chrome.storage.local.get('lastProfileSync');
  const profile = await getProfile();
  if (profile?.discogs_username === me && Date.now() - lastProfileSync < DAY) return;
  const html = await (await fetch(`/user/${encodeURIComponent(me)}`, { credentials: 'include' })).text();
  const p = readProfile(new DOMParser().parseFromString(html, 'text/html'));
  // ponytail: valeurs déclarées par l'extension, falsifiables par un utilisateur technique ;
  // le participant les vérifie sur le profil Discogs une fois le pseudo révélé. OAuth Discogs si accord écrit.
  await rpc('upsert_profile', { p: { discogs_username: me, discogs_since: p.since, rating: p.rating, rating_count: p.ratingCount } });
  await chrome.storage.local.set({ lastProfileSync: Date.now() });
}

export async function start() {
  await syncProfile().catch(e => console.warn('[wenyl] profile', e.message));
}
```

Les scripts de contenu chargés par `import()` n'ont pas `globalThis.supabase` de la page mais celui du monde isolé de l'extension : `vendor/supabase.js` est bien listé avant `boot.js` dans le manifeste, donc défini.

- [ ] **Step 5: Vérifier à la main** (pas de logique pure nouvelle à tester unitairement)

1. Recharger l'extension, ouvrir la fenêtre : écran de connexion en anglais (navigateur en anglais) ou dans la langue du navigateur.
2. Saisir son email → recevoir le code → « Verify » : l'écran passe à la localisation.
3. Code postal `75011`, rayon 12 km, téléphone, Wero coché et préféré → « Save » affiche « Saved ».
4. Dans l'éditeur SQL du projet test : `select postcode, radius_km, st_astext(location::geometry), payment_methods from profiles;` → `75011`, `12`, `POINT(2.38 48.86)` (2 décimales), un moyen `wero` préféré.
5. Ouvrir une page discogs.com connecté : dans les 2 secondes, `select discogs_username, discogs_since, rating, rating_count from profiles;` est rempli.

- [ ] **Step 6: Commit**

```bash
git add extension/lib/api.js extension/popup extension/content/sync.js
git commit -m "feat: connexion par code, profil, localisation et rayon"
```

---

### Task 7: Ouvrir et clôturer depuis le panier

**Files:**
- Create: `extension/content/cart.js`

**Interfaces:**
- Consumes: `readCart` (Task 5) ; `rpc`, `getProfile` (Task 6) ; `shares`, `freeShippingLeft` (Task 2, copié dans `extension/shared/split.js` par `npm run ext`) ; RPC `open_order`, `my_open_orders`, `order_view`, `close_order` (Task 4) ; `WEB_URL` (Task 5).
- Produces: panneau `.wy` sous chaque bloc vendeur du panier.

- [ ] **Step 1: Écrire `extension/content/cart.js`**

```js
import { readCart } from '../lib/discogs-dom.js';
import { rpc, getProfile, api } from '../lib/api.js';
import { money, t } from '../lib/format.js';
import { shares, freeShippingLeft } from '../shared/split.js';
import { WEB_URL } from '../lib/config.js';

const el = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const goods = recs => recs.reduce((s, r) => s + r.priceCents, 0);
const toRecord = r => ({ listing_id: r.listingId, title: r.title, price_cents: r.priceCents });

function gauge(sellerCart) {
  const left = freeShippingLeft({ goodsCents: goods(sellerCart.records), thresholdCents: sellerCart.thresholdCents });
  if (left === null) return '';
  const pct = Math.min(100, (goods(sellerCart.records) / sellerCart.thresholdCents) * 100);
  return `<div class="wy-row"><span>${t('freeFrom', money(sellerCart.thresholdCents, sellerCart.currency))}</span>
    <b>${money(goods(sellerCart.records), sellerCart.currency)} / ${money(sellerCart.thresholdCents, sellerCart.currency)}</b></div>
    <div class="wy-bar"><i style="width:${pct}%"></i></div>
    ${left > 0 ? `<span class="wy-good">${t('missing', money(left, sellerCart.currency))}</span>` : ''}`;
}

function openPanel(sc, profile) {
  const p = el(`<div class="wy"><div class="wy-h"><b>Wenyl</b><span>${esc(sc.seller)}</span></div>
    <div class="wy-b">${gauge(sc)}<button class="wy-btn" data-act="form">${t('openOrder')}</button></div></div>`);
  p.querySelector('[data-act=form]').onclick = () => p.replaceWith(formPanel(sc, profile));
  return p;
}

function formPanel(sc, profile) {
  const p = el(`<form class="wy"><div class="wy-h"><b>Wenyl</b><span>${esc(sc.seller)}</span></div><div class="wy-b">
    <label>${t('handoverPlace')}<input type="text" name="place" value="${esc(profile.postcode)}">
      <span class="wy-muted">${t('publicPostcodeOnly')}</span></label>
    <label>${t('slots')}<input type="text" name="slots"></label>
    <label>${t('groupLink')}<input type="text" name="group"></label>
    <button class="wy-btn" type="submit">${t('publish')}</button>
    <span class="wy-muted">${t('closeFree')}</span><span class="wy-muted" data-err></span></div></form>`);
  p.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(p);
    try {
      const [lng, lat] = profileLngLat(profile);
      const o = await rpc('open_order', { p: {
        seller: sc.seller, postcode: profile.postcode, lat, lng,
        handover_details: [f.get('place'), f.get('slots')].filter(Boolean).join(' · '),
        group_link: f.get('group'), free_shipping_threshold_cents: sc.thresholdCents, currency: sc.currency,
        records: sc.records.map(toRecord),
      } });
      const link = `${WEB_URL}/o/${o.code}`;
      await navigator.clipboard.writeText(link).catch(() => {});
      p.replaceWith(await managePanel(sc, o.code));
    } catch (err) {
      p.querySelector('[data-err]').textContent = err.message === 'not_eligible_organiser' ? t('notEligibleOrganiser') : err.message;
    }
  };
  return p;
}

// La position du profil est stockée en geography ; on la relit en texte via PostgREST.
function profileLngLat(profile) {
  const m = String(profile.location_text ?? '').match(/POINT\(([-\d.]+) ([-\d.]+)\)/);
  if (!m) throw new Error('location_missing');
  return [Number(m[1]), Number(m[2])];
}

async function managePanel(sc, code) {
  const v = await rpc('order_view', { p_code: code });
  const accepted = (v.members ?? []).filter(m => m.status === 'accepted');
  const rows = (v.members ?? []).map(m => `<div><span>${esc(m.username)}${m.is_organiser ? ' ★' : ''}</span>
    <span>${m.records.length} · ${m.status === 'accepted' && !m.cart_added_at ? t('addingToCart') : esc(m.status)}</span></div>`).join('');
  const p = el(`<div class="wy"><div class="wy-h"><b>Wenyl</b><span>${esc(sc.seller)} · ${esc(code)}</span></div><div class="wy-b">
    ${gauge(sc)}
    <div class="wy-row"><span>${t('members')}</span><b>${accepted.length}</b></div>
    <div class="wy-list">${rows}</div>
    <div class="wy-row"><a href="${WEB_URL}/o/${esc(code)}" target="_blank" rel="noopener">${WEB_URL.replace(/^https:\/\//, '')}/o/${esc(code)}</a></div>
    <button class="wy-btn" data-act="close" ${sc.shippingCents === null ? 'disabled' : ''}>${t('closeOrder')}</button>
    <span class="wy-muted" data-err></span></div></div>`);
  p.querySelector('[data-act=close]').onclick = async () => {
    // Le port lu maintenant inclut tous les disques acceptés, ajoutés au panier par sync.js.
    if (accepted.some(m => !m.cart_added_at)) { p.querySelector('[data-err]').textContent = t('addingToCart'); return; }
    const parts = shares({
      shippingCents: sc.shippingCents,
      members: accepted.map(m => ({ id: m.id, organiser: m.is_organiser, records: m.records.map(r => ({ priceCents: r.price_cents })) })),
    });
    await rpc('close_order', {
      p_order: v.id, p_shipping_cents: sc.shippingCents, p_tax_cents: 0,
      p_dues: parts.map(x => ({ participation_id: x.id, ship_cents: x.ship, tax_cents: x.tax, due_cents: x.total })),
    });
    p.querySelector('[data-act=close]').textContent = t('closed');
    p.querySelector('[data-act=close]').disabled = true;
  };
  return p;
}

export async function start() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return;
  const profile = await getProfile();
  const { data: loc } = await api().rpc('my_location_text');
  profile.location_text = loc;
  const open = await rpc('my_open_orders');
  for (const sc of readCart(document)) {
    const mine = open.find(o => o.seller === sc.seller);
    const panel = mine ? await managePanel(sc, mine.code) : openPanel(sc, profile);
    sc.block.after(panel);
  }
}
```

- [ ] **Step 2: Ajouter la RPC `my_location_text`** (lue par `start()`) — `supabase/migrations/0002_location_text.sql`

```sql
create function my_location_text() returns text
language sql stable security definer set search_path = public as $$
  select st_astext(location::geometry) from profiles where id = auth.uid()
$$;
```

Appliquer au projet test. Expected : `select my_location_text()` en tant qu'utilisateur renvoie `POINT(2.38 48.86)`.

- [ ] **Step 3: Vérifier à la main**

1. `~/.local/bin/npm run ext`, recharger l'extension.
2. Avec un compte Discogs éligible, mettre 2 disques d'un vendeur dans le panier : un panneau Wenyl apparaît sous ce vendeur, avec la jauge si le vendeur a un seuil.
3. « Open my order » → formulaire → « Publish » : le panneau passe en gestion, avec le code et le lien ; le lien est dans le presse-papiers.
4. SQL : `select seller, status, postcode from open_orders;` → une ligne `open`. `select is_organiser, status, jsonb_array_length(records) from participations;` → `true, paid? non : accepted, 2`.
5. Avec un compte Discogs de moins d'un an : le message `notEligibleOrganiser` s'affiche, rien n'est créé.

- [ ] **Step 4: Commit**

```bash
git add extension/content/cart.js supabase/migrations/0002_location_text.sql
git commit -m "feat: ouvrir et clôturer une commande depuis le panier"
```

---

### Task 8: Ajout automatique au panier de l'organisateur

**Files:**
- Modify: `extension/content/sync.js` (ajouter `syncCart` et l'appeler dans `start`)

**Interfaces:**
- Consumes: RPC `pending_cart_adds`, `mark_cart_added` (Task 4).
- Produces: les disques des participants acceptés sont dans le panier Discogs de l'organisateur ; `participations.cart_added_at` renseigné.

- [ ] **Step 1: Ajouter dans `extension/content/sync.js`**

```js
// Ajoute au panier les disques des participants acceptés. Tourne sur toute page Discogs
// ouverte par l'organisateur (le lot 0 a vérifié que /sell/cart/?add=<id> fonctionne).
async function syncCart() {
  const { data: { session } } = await api().auth.getSession();
  if (!session) return;
  const pending = await rpc('pending_cart_adds');
  for (const p of pending) {
    let ok = true;
    for (const r of p.records) {
      const res = await fetch(`/sell/cart/?add=${encodeURIComponent(r.listing_id)}`, { credentials: 'include' });
      ok &&= res.ok;
    }
    if (ok) await rpc('mark_cart_added', { p_id: p.participation_id });
  }
  if (pending.length && location.pathname.startsWith('/sell/cart')) location.reload();
}
```

et remplacer `start` par :

```js
export async function start() {
  await syncProfile().catch(e => console.warn('[wenyl] profile', e.message));
  await syncCart().catch(e => console.warn('[wenyl] cart', e.message));
}
```

- [ ] **Step 2: Vérifier à la main** avec deux comptes (organisateur dans Chrome A, membre dans un autre profil Chrome B)

1. B rejoint la commande depuis la page web (Task 9) — ou, avant Task 9, dans l'éditeur SQL en tant que B : `select request_join('<CODE>', '[{"listing_id":"<ID réel>","title":"T","price_cents":1500}]');`
2. A accepte depuis la page web (Task 9) — ou SQL en tant que A : `select set_participation_status('<pid>','accepted');`
3. A ouvre n'importe quelle page discogs.com : le disque de B apparaît dans le panier de A ; sur la page panier, rechargement automatique et la ligne de B passe de « Adding to cart » à « accepted ».
4. SQL : `select cart_added_at from participations where id = '<pid>';` non nul.
5. Annonce déjà vendue : mettre un identifiant inexistant → `cart_added_at` reste nul, le panneau affiche « Adding to cart » et « Close order » refuse de clôturer.

- [ ] **Step 3: Commit**

```bash
git add extension/content/sync.js
git commit -m "feat: ajout automatique au panier des disques acceptés"
```

---

### Task 9: Page de commande web (`/o/<code>`)

**Files:**
- Create: `web/o/index.html`, `web/o/app.js`, `web/style.css`, `web/vercel.json`, `web/config.js`

**Interfaces:**
- Consumes: RPC `order_view`, `request_join`, `set_participation_status`, `set_order_status`, `confirm_handover` (Task 4) ; `web/i18n/*.json` (Task 3) ; `shares` n'est pas nécessaire ici (montants calculés à la clôture), `estimateShare` et `freeShippingLeft` importés depuis `/shared/split.js` (copié par le déploiement, Step 5).
- Produces: page publique par code, utilisable sur mobile, avec les actions de l'organisateur et du participant.

- [ ] **Step 1: `web/vercel.json`**

```json
{
  "cleanUrls": true,
  "rewrites": [{ "source": "/o/:code", "destination": "/o/index.html" }]
}
```

- [ ] **Step 2: `web/config.js`**

```js
export const SUPABASE_URL = 'https://<projet-test>.supabase.co';
export const SUPABASE_ANON_KEY = '<clé anon du projet test>';
```

- [ ] **Step 3: `web/o/index.html`**

```html
<!doctype html>
<html><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Wenyl</title>
<link rel="stylesheet" href="/style.css">
</head><body>
<main id="app" aria-live="polite"></main>
<footer id="foot"></footer>
<script type="module" src="/o/app.js"></script>
</body></html>
```

- [ ] **Step 4: `web/style.css`**

```css
:root{--bg:#F5F6F8;--surface:#fff;--sunken:#EEF0F3;--line:#DCDFE5;--fg:#101318;--muted:#5D6570;--accent:#1660D8;--accent-soft:#EAF1FD;--good:#0D7A4E;--good-soft:#E4F4EC}
@media (prefers-color-scheme: dark){:root{--bg:#0F1216;--surface:#171B21;--sunken:#1E232B;--line:#2B313B;--fg:#E9EDF2;--muted:#9AA3AE;--accent:#5B9BFF;--accent-soft:#16253D;--good:#4CD195;--good-soft:#12301F;color-scheme:dark}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:460px;margin:0 auto;padding:20px max(16px,env(safe-area-inset-left,0px)) 40px max(16px,env(safe-area-inset-right,0px));display:flex;flex-direction:column;gap:12px}
h1{font-size:18px;margin:0}
.muted{color:var(--muted);font-size:13px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:12px;display:flex;flex-direction:column;gap:6px}
.card.em{border-color:var(--accent);background:var(--accent-soft)}
.kv{display:flex;justify-content:space-between;gap:10px}
.big{font-size:28px;font-weight:700}
.code{font:500 32px ui-monospace,Menlo,monospace;letter-spacing:.3em}
.tabs{display:grid;grid-template-columns:repeat(5,1fr);gap:2px;background:var(--sunken);border-radius:8px;padding:2px;font-size:12px;text-align:center}
.tabs span{padding:6px 2px;border-radius:6px;color:var(--muted)}
.tabs span.on{background:var(--surface);color:var(--fg);font-weight:600}
.tabs span.done{color:var(--good)}
button{appearance:none;border:1px solid var(--accent);border-radius:8px;background:var(--accent);color:#fff;font:600 14px inherit;padding:10px 14px;cursor:pointer}
button.sec{background:var(--surface);color:var(--fg);border-color:var(--line)}
button:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
input,textarea{font:inherit;color:var(--fg);background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:9px 10px;width:100%}
.bar{height:8px;border-radius:4px;background:var(--sunken);overflow:hidden}.bar i{display:block;height:100%;background:var(--good)}
.good{color:var(--good);font-weight:600}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
footer{max-width:460px;margin:0 auto;padding:0 16px 24px;font-size:11px;color:var(--muted)}
```

- [ ] **Step 5: `web/o/app.js`**

```js
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import { estimateShare, freeShippingLeft } from '../shared/split.js';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const LANGS = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' };
const lang = LANGS[navigator.language.slice(0, 2)] ? navigator.language.slice(0, 2) : 'en';
const dict = await (await fetch(`/i18n/${lang}.json`)).json();
const t = (k, vars = {}) => (dict[k] ?? k).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? '');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const code = location.pathname.split('/').pop();
const app = document.getElementById('app');
document.getElementById('foot').textContent = t('notAffiliated');
document.documentElement.lang = lang;

let currency = 'EUR';
const money = c => new Intl.NumberFormat(LANGS[lang], { style: 'currency', currency, maximumFractionDigits: c % 100 ? 2 : 0 }).format(c / 100);
const sumCents = recs => recs.reduce((s, r) => s + r.price_cents, 0);
const STEPS = ['open', 'closed', 'ordered', 'arrived', 'done'];
const STEP_KEYS = ['tabOpen', 'tabPay', 'tabOrdered', 'tabArrived', 'tabDone'];

async function call(name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) { alertBox(error.message); throw error; }
  return data;
}
function alertBox(msg) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = msg; app.prepend(p); }

function signIn() {
  app.innerHTML = `<div class="card"><h1>${t('signIn')}</h1>
    <input id="email" type="email" placeholder="${t('email')}" autocomplete="email">
    <button id="send">${t('sendCode')}</button>
    <input id="otp" inputmode="numeric" maxlength="6" placeholder="${t('code')}" hidden>
    <button id="verify" hidden>${t('verify')}</button></div>`;
  const $ = id => document.getElementById(id);
  $('send').onclick = async () => {
    const { error } = await sb.auth.signInWithOtp({ email: $('email').value.trim() });
    if (error) return alertBox(error.message);
    $('otp').hidden = $('verify').hidden = false;
  };
  $('verify').onclick = async () => {
    const { error } = await sb.auth.verifyOtp({ email: $('email').value.trim(), token: $('otp').value.trim(), type: 'email' });
    if (error) return alertBox(error.message);
    render();
  };
}

function tabs(status) {
  const i = Math.max(0, STEPS.indexOf(status));
  return `<div class="tabs">${STEP_KEYS.map((k, j) => `<span class="${j === i ? 'on' : j < i ? 'done' : ''}">${t(k)}</span>`).join('')}</div>`;
}

function gauge(v) {
  const left = freeShippingLeft({ goodsCents: v.counts.goods_cents, thresholdCents: v.free_shipping_threshold_cents });
  if (left === null) return '';
  const pct = Math.min(100, (v.counts.goods_cents / v.free_shipping_threshold_cents) * 100);
  return `<div class="card"><div class="kv"><span>${money(v.counts.goods_cents)} / ${money(v.free_shipping_threshold_cents)}</span></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <span class="good">${left > 0 ? t('freeShippingLeft', { amount: money(left) }) : t('freeShippingReached')}</span></div>`;
}

function payCard(v) {
  const methods = v.organiser.payment_methods ?? [];
  const rows = methods.map(m => `<div class="kv"><span class="muted">${esc(m.type)}${m.preferred ? ' ★' : ''}</span>
    <span>${esc(m.handle)} <button class="sec" data-copy="${esc(m.handle)}">${t('copy')}</button></span></div>`).join('');
  return `<div class="card em"><span class="muted">${t('payBefore', { name: esc(v.organiser.username), time: new Date(new Date(v.closed_at).getTime() + 6 * 3600e3).toLocaleTimeString(LANGS[lang], { hour: '2-digit', minute: '2-digit' }) })}</span>
    <span class="big">${money(v.me.due_cents)}</span><span class="muted">${t('reference', { ref: 'WY-' + v.code })}</span></div>
    <div class="card">${rows}</div>`;
}

function memberView(v) {
  const me = v.me;
  let body = '';
  if (!me) {
    body = `<div class="card"><label class="muted" for="links">${t('pasteListing')}</label>
      <textarea id="links" rows="3" placeholder="https://www.discogs.com/sell/item/…"></textarea>
      <button id="join">${t('join')}</button><span class="muted">${t('zeroNow')}</span></div>`;
  } else if (v.status === 'open') {
    const est = estimateShare({ shippingCents: 0, totalRecords: v.counts.records, myRecords: me.records.length });
    body = `<div class="card"><div class="kv"><span>${t('records')}</span><span>${money(sumCents(me.records))}</span></div>
      <div class="kv"><span>${t('shippingEstimated')}</span><span>${est ? '≈ ' + money(est) : '—'}</span></div></div>
      <div class="card"><span>${t(me.status)}</span>${v.group_link ? `<a href="${esc(v.group_link)}" target="_blank" rel="noopener">${t('groupChat')}</a>` : ''}
      <button class="sec" id="withdraw">${t('withdraw')}</button></div>`;
  } else if (v.status === 'closed' && me.status === 'accepted') {
    body = `<div class="card"><div class="kv"><span>${t('records')}</span><span>${money(sumCents(me.records))}</span></div>
      <div class="kv"><span>${t('shipping')}</span><span>${money(me.ship_cents)}</span></div>
      ${me.tax_cents ? `<div class="kv"><span>${t('tax')}</span><span>${money(me.tax_cents)}</span></div>` : ''}</div>${payCard(v)}`;
  } else if (['arrived'].includes(v.status) && me.status === 'paid') {
    body = `<div class="card">${esc(v.handover_details)}</div>
      <div class="card em"><span class="muted">${t('yourCode')}</span><span class="code">${esc(me.code)}</span></div>`;
  } else {
    body = `<div class="card"><span>${t(me.status === 'handed' ? 'handedOver' : me.status === 'paid' ? 'paid' : me.status)}</span>
      ${v.discogs_order_id ? `<span class="muted">${t('orderNumber', { id: esc(v.discogs_order_id) })}</span>` : ''}</div>`;
  }
  return body;
}

function organiserView(v) {
  const list = v.members.filter(m => !m.is_organiser).map(m => {
    let act = '';
    if (v.status === 'open' && m.status === 'requested') act = `<button data-accept="${m.id}">${t('accept')}</button><button class="sec" data-remove="${m.id}">${t('decline')}</button>`;
    if (v.status === 'closed' && m.status === 'accepted') act = `<button data-paid="${m.id}">${t('markPaid')}</button>`;
    if (v.status === 'arrived' && m.status === 'paid') act = `<input data-code-for="${m.id}" inputmode="numeric" maxlength="4" placeholder="${t('enterCode')}" style="width:90px"><button data-handover="${m.id}">${t('confirmHandover')}</button>`;
    return `<div class="card"><div class="kv"><b>${esc(m.username)}</b><span>${m.records.length} · ${m.due_cents != null ? money(m.due_cents) : ''}</span></div>
      <span class="muted">${t(m.status)}</span><div class="row">${act}</div></div>`;
  }).join('');
  let step = '';
  if (v.status === 'closed') step = `<div class="card"><label class="muted" for="oid">${t('orderId')}</label><input id="oid"><button id="ordered">${t('saveOrderId')}</button></div>`;
  if (v.status === 'ordered') step = `<button id="arrived">${t('markArrived')}</button>`;
  return list + step;
}

function bind(v) {
  const on = (sel, fn) => app.querySelectorAll(sel).forEach(b => { b.onclick = () => fn(b).then(render); });
  on('[data-copy]', async b => { await navigator.clipboard.writeText(b.dataset.copy).catch(() => {}); b.textContent = t('copied'); });
  on('#join', async () => {
    const ids = [...document.getElementById('links').value.matchAll(/sell\/item\/(\d+)/g)].map(m => m[1]);
    // ponytail: sans extension, prix inconnu ; l'organisateur voit les annonces et le prix réel à l'ajout au panier.
    await call('request_join', { p_code: code, p_records: ids.map(id => ({ listing_id: id, title: id, price_cents: 0 })) });
  });
  on('#withdraw', () => call('set_participation_status', { p_id: v.me.id, p_status: 'withdrawn' }));
  on('[data-accept]', b => call('set_participation_status', { p_id: b.dataset.accept, p_status: 'accepted' }));
  on('[data-remove]', b => call('set_participation_status', { p_id: b.dataset.remove, p_status: 'removed' }));
  on('[data-paid]', b => call('set_participation_status', { p_id: b.dataset.paid, p_status: 'paid' }));
  on('#ordered', () => call('set_order_status', { p_order: v.id, p_status: 'ordered', p_discogs_order_id: document.getElementById('oid').value.trim() }));
  on('#arrived', () => call('set_order_status', { p_order: v.id, p_status: 'arrived' }));
  on('[data-handover]', async b => {
    const ok = await call('confirm_handover', { p_participation: b.dataset.handover, p_code: app.querySelector(`[data-code-for="${b.dataset.handover}"]`).value.trim() });
    if (!ok) alertBox('✕');
  });
}

async function render() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return signIn();
  const v = await call('order_view', { p_code: code });
  if (!v) { app.innerHTML = `<p class="muted">${t('notFound')}</p>`; return; }
  currency = v.currency;
  app.innerHTML = `<h1>${esc(v.seller)} · ${v.counts.records}</h1>
    <span class="muted">${v.organiser.username ? t('organisedBy', { name: esc(v.organiser.username) }) + ' · ' : ''}${esc(v.postcode)} · ${t('membersCount', { n: v.counts.members })}</span>
    ${tabs(v.status)}${v.status === 'open' ? gauge(v) : ''}${v.is_organiser ? organiserView(v) : memberView(v)}`;
  bind(v);
}

render();
```

- [ ] **Step 6: Déployer sur Vercel (projet `wenyl-test`)**

`web/` doit contenir `shared/split.js` au déploiement :

```bash
mkdir -p web/shared && cp shared/split.js web/shared/split.js
echo "web/shared/" >> .gitignore
cd web && npx vercel@39.1.1 deploy --prod --yes
```

Expected : une URL `https://wenyl-test....vercel.app`. La reporter dans `extension/lib/config.js` (`WEB_URL`).

- [ ] **Step 7: Vérifier à la main, parcours complet à deux comptes**

| # | Qui | Action | Attendu |
|---|---|---|---|
| 1 | A (organisateur) | Ouvre la commande depuis le panier (Task 7) | lien `/o/<CODE>` copié |
| 2 | B (téléphone) | Ouvre le lien, se connecte par code email, colle un lien d'annonce, « Join » | onglet « Open », statut `requested`, pas de téléphone de A affiché |
| 3 | A | Ouvre le lien, « Accept » | statut `accepted` ; à la prochaine page Discogs, le disque est dans son panier |
| 4 | B | Recharge | moyens de paiement de A visibles seulement à l'étape suivante ; lien du groupe visible |
| 5 | A | « Close order » dans le panier | onglet « To pay » chez B, montant = disques + part de port, calcul identique à `shares()` |
| 6 | B | « Copy » sur Wero | identifiant dans le presse-papiers |
| 7 | A | « Received », puis numéro de commande Discogs, puis « Parcel arrived » | B voit son code à 4 chiffres ; A ne le voit nulle part |
| 8 | A | Saisit un mauvais code | refusé |
| 9 | A | Saisit le bon code | B : « Handed over » ; commande `done` quand tous sont remis |
| 10 | — | Page ouverte en allemand (`navigator.language = de`) | textes de `de.json` (identiques à l'anglais en lot 1), montants au format allemand |

- [ ] **Step 8: Commit**

```bash
git add web/o web/style.css web/vercel.json web/config.js .gitignore extension/lib/config.js
git commit -m "feat: page de commande web, parcours complet"
```

---

### Task 10: Emails de suivi (Edge Function + Resend)

**Files:**
- Create: `supabase/functions/notify/index.ts`
- Create: `supabase/migrations/0003_notify.sql`

**Interfaces:**
- Consumes: tables `participations`, `open_orders`, `profiles` ; `WEB_URL` ; secrets `RESEND_API_KEY`, `WEB_URL` dans les secrets de la fonction.
- Produces: un email au bon destinataire, dans sa langue, pour : nouvelle demande (→ organisateur), acceptation (→ membre), clôture (→ chaque membre accepté, montant dû), colis arrivé (→ chaque membre payé).

- [ ] **Step 1: `supabase/functions/notify/index.ts`**

```ts
import { createClient } from 'jsr:@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const WEB = Deno.env.get('WEB_URL')!;

// Libellés courts, une ligne par événement et par langue.
const TXT: Record<string, Record<string, string>> = {
  en: { request: 'New request · {seller}', accepted: 'Accepted · {seller}', closed: 'To pay · {seller}', arrived: 'Parcel arrived · {seller}' },
  de: { request: 'Neue Anfrage · {seller}', accepted: 'Angenommen · {seller}', closed: 'Zu zahlen · {seller}', arrived: 'Paket da · {seller}' },
  es: { request: 'Nueva solicitud · {seller}', accepted: 'Aceptado · {seller}', closed: 'A pagar · {seller}', arrived: 'Paquete llegado · {seller}' },
  fr: { request: 'Nouvelle demande · {seller}', accepted: 'Accepté · {seller}', closed: 'À payer · {seller}', arrived: 'Colis arrivé · {seller}' },
};

async function emailOf(userId: string) {
  const { data } = await sb.auth.admin.getUserById(userId);
  const { data: p } = await sb.from('profiles').select('lang').eq('id', userId).single();
  return { email: data.user?.email, lang: p?.lang ?? 'en' };
}

async function send(userId: string, kind: string, order: { seller: string; code: string }) {
  const { email, lang } = await emailOf(userId);
  if (!email) return;
  const subject = (TXT[lang] ?? TXT.en)[kind].replace('{seller}', order.seller);
  const link = `${WEB}/o/${order.code}`;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Wenyl <orders@wenyl.app>', to: email, subject, text: `${subject}\n${link}` }),
  });
  if (!res.ok) console.error('resend', res.status, await res.text());
}

// Appelée par les webhooks de base (table, type, record, old_record).
Deno.serve(async req => {
  const { table, type, record, old_record } = await req.json();
  if (table === 'participations') {
    const { data: o } = await sb.from('open_orders').select('organiser, seller, code').eq('id', record.order_id).single();
    if (type === 'INSERT' && !record.is_organiser) await send(o!.organiser, 'request', o!);
    if (type === 'UPDATE' && old_record.status === 'requested' && record.status === 'accepted') await send(record.member, 'accepted', o!);
  }
  if (table === 'open_orders' && type === 'UPDATE' && old_record.status !== record.status && ['closed', 'arrived'].includes(record.status)) {
    const want = record.status === 'closed' ? 'accepted' : 'paid';
    const { data: ms } = await sb.from('participations').select('member').eq('order_id', record.id).eq('status', want).eq('is_organiser', false);
    for (const m of ms ?? []) await send(m.member, record.status, record);
  }
  return new Response('ok');
});
```

- [ ] **Step 2: Déployer la fonction et poser les secrets** (via le connecteur Supabase `deploy_edge_function` ou la CLI), secrets `RESEND_API_KEY` (compte Resend de LM, domaine `wenyl.app` vérifié) et `WEB_URL`.

- [ ] **Step 3: Créer les deux webhooks** dans Supabase (Database → Webhooks) : table `participations` (INSERT, UPDATE) et table `open_orders` (UPDATE), méthode POST vers la fonction `notify`, en-tête `Authorization: Bearer <service_role>`. Consigner la configuration dans `supabase/migrations/0003_notify.sql` en commentaire (les webhooks se créent dans l'interface) :

```sql
-- Webhooks (créés dans l'interface Supabase, Database → Webhooks) :
--   notify_participations : public.participations, INSERT + UPDATE → POST /functions/v1/notify
--   notify_orders         : public.open_orders, UPDATE → POST /functions/v1/notify
-- En-tête : Authorization: Bearer <service_role key>
select 1;
```

- [ ] **Step 4: Vérifier à la main** en rejouant les étapes 2, 3, 5 et 7 du tableau de Task 9 : quatre emails reçus par les bons destinataires, objet dans leur langue, lien vers `/o/<CODE>`. Dans les journaux de la fonction : aucune ligne `resend` en erreur.

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/notify supabase/migrations/0003_notify.sql
git commit -m "feat: emails de suivi des commandes"
```

---

### Task 11: Environnement beta et distribution aux testeurs

**Files:**
- Create: `scripts/switch-env.mjs`
- Create: `docs/beta-testeurs.md`

- [ ] **Step 1: `scripts/switch-env.mjs`** — réécrit les deux fichiers de configuration pour un environnement

```js
// Usage : node scripts/switch-env.mjs test|beta  (lit .env.test ou .env.beta : SUPABASE_URL, SUPABASE_ANON_KEY, WEB_URL)
import { readFileSync, writeFileSync } from 'node:fs';

const env = process.argv[2];
if (!['test', 'beta'].includes(env)) { console.error('test|beta'); process.exit(1); }
const vars = Object.fromEntries(readFileSync(`.env.${env}`, 'utf8').split('\n').filter(Boolean).map(l => l.split('=').map(s => s.trim())));
const js = keys => keys.map(k => `export const ${k} = ${JSON.stringify(vars[k])};`).join('\n') + '\n';
writeFileSync('extension/lib/config.js', js(['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'WEB_URL']));
writeFileSync('web/config.js', js(['SUPABASE_URL', 'SUPABASE_ANON_KEY']));
console.log(`config: ${env}`);
```

Expected : `node scripts/switch-env.mjs test` affiche `config: test` et `git diff` ne montre aucun changement si les fichiers étaient déjà en test.

- [ ] **Step 2: Préparer le projet `wenyl-beta`** : appliquer `0001`, `0002`, `0003`, charger les codes postaux (Task 4 steps 5-6), déployer `notify`, créer les webhooks, déployer `web/` sur un second projet Vercel `wenyl-beta`.

- [ ] **Step 3: Paquet de l'extension**

```bash
~/.local/bin/node scripts/switch-env.mjs beta && ~/.local/bin/npm run ext
cd extension && zip -r ../wenyl-beta-0.1.0.zip . -x 'test/*' && cd ..
~/.local/bin/node scripts/switch-env.mjs test
```

Expected : `wenyl-beta-0.1.0.zip` sans dossier `test/`.

- [ ] **Step 4: Publication non répertoriée** (LM, compte développeur Chrome Web Store, 5 $ une fois) : nouvel élément, envoyer le zip, visibilité « Non répertorié », fiche en anglais, justification des autorisations (`storage` : session et réglages ; `geolocation` : position arrondie au km pour les alertes ; `www.discogs.com` : lire le panier et y ajouter les disques acceptés). Délai d'examen : quelques jours.

- [ ] **Step 5: `docs/beta-testeurs.md`** — fiche à envoyer aux 10 testeurs

```markdown
# Wenyl — beta

1. Installer : <lien Chrome Web Store non répertorié>
2. Cliquer sur l'icône Wenyl → email → code reçu → code postal et rayon → téléphone et Wero/Revolut/PayPal → Save.
3. Ouvrir Discogs une fois connecté (Wenyl lit ton pseudo).
4. Pour organiser : panier Discogs → « Open my order » sous le vendeur → partager le lien.
5. Pour rejoindre : ouvrir le lien reçu.
6. Problème : répondre à cet email avec une capture.

Tout est gratuit pendant la beta.
```

- [ ] **Step 6: Commit**

```bash
echo "*.zip" >> .gitignore
git add scripts/switch-env.mjs docs/beta-testeurs.md .gitignore
git commit -m "chore: environnement beta et fiche testeurs"
```

---

## Ordre et dépendances

1 → (2, 3 en parallèle) → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11. La Task 1 conditionne 5, 7 et 8 : si l'ajout au panier par lien échoue, Task 8 est remplacée par une liste de liens « Add to Cart » sur la page de l'organisateur.

## Plans suivants

- **Lot 2** : alerte sur la liste de souhaits (lecture `/seller/<vendeur>/mywants`), RPC `orders_near` avec le rayon de chacun, notifications Chrome, bandeau vendeur, page de ville `/<langue>/<ville>`, commandes de démonstration, traductions DE/ES/FR relues, bouton « Signaler un problème ».
- **Lot 3** : participation gratuite unique contrôlée dans `request_join`, écran du pass au moment du gain, Paddle (webhook → `pass_until`), garantie de remboursement, compteur d'économies.
