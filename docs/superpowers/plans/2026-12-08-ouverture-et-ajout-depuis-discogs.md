# Panneau organisateur lisible et ajout de disques depuis Discogs — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** rendre le panneau organisateur compréhensible, retirer WhatsApp, et permettre au participant de voir les commandes ouvertes et d'ajouter des disques d'un clic partout dans Discogs.

**Architecture:** une migration SQL (ajout/retrait/décision par disque, `pending` dans `participations.records`), deux lecteurs DOM de plus dans `lib/discogs-dom.js`, un content script `content/listings.js` qui pose marqueurs et boutons à partir du cache `nearby`, des retouches de `cart.js`, `web/o/app.js` et `notify`.

**Tech Stack:** Supabase (plpgsql), extension Chrome MV3 (modules ES, shadow DOM), page web vanilla JS, tests `node --test` + linkedom, tests SQL `supabase/tests/*.sql` (SQL Editor, `rollback`).

Spec : `docs/superpowers/specs/2026-12-08-ouverture-et-ajout-depuis-discogs-design.md`.

## Global Constraints

- 4 langues (en, fr, de, es) pour chaque libellé ; `npm run i18n` doit passer.
- Aucun décalage de mise en page Discogs : tout ajout dans un shadow DOM ; sélecteur introuvable = rien affiché, aucune erreur.
- Aucun appel réseau par ligne d'annonce : comparaison au cache `nearby` (chrome.storage.local).
- Le prix qui fait foi reste celui relu dans le panier de l'organisateur (`mark_cart_added`).
- Les disques `pending` ne comptent nulle part (jauge, `counts`, `goods_cents`, partage du port, plafond, chips).
- Migrations exécutées par LM dans le SQL Editor ; `notify` déployée en un seul fichier (email.js fusionné).

## Relevé Discogs du 08/12/2026 (Chrome connecté, lecture seule)

| Page | Mise en page | Ligne | Vendeur | Annonce / titre | Prix | Point d'ancrage |
|---|---|---|---|---|---|---|
| `/seller/<v>`, `/seller/<v>/mywants`, `/sell/release/<id>` (en, fr) | tableau historique | `tr.shortcut_navigable` | `td.seller_info a[href*="/seller/"]` | `a.item_description_title` (`/sell/item/<id>`) | `td.item_price span.price[data-pricevalue][data-currency]` | `td.item_add_to_cart` |
| `/shop/mywants/` (ex-`/sell/mywants`), recherche `/sell/list` | cartes (rendu client) | `[data-test="list-item-desktop"]` | `a[href*="/seller/"][href$="/profile"]` | `a[href*="/shop/item/"]` avec texte | `span.text-xl` (« €15.00 ») | parent de `a[href*="/sell/cart/?add="]` |
| `/shop/item/<id>` (ex-`/sell/item/<id>`) | « hifi » | — | `a[href*="/seller/"][href$="/profile"]` | id dans l'URL, `h1` | 1er `h2.hifi-heading` | parent de `a[href*="/sell/cart/?add="]` |
| `/release/<id>` | aucun bloc d'annonces (lien « Shop N » vers `/sell/list?release_id=`) | — | — | — | — | pastille seulement |

## File Structure

- Create `supabase/migrations/0014_add_record.sql` — fonctions par disque, `pending`, notification.
- Create `supabase/tests/0002_records.sql` — scénario complet.
- Modify `shared/split.js` (+ copie `extension/shared/split.js` via `npm run ext`) — `confirmed()`.
- Modify `extension/lib/discogs-dom.js` — `readListings`, `readItemPage`, `sellerOf`, `listingId` (sell|shop).
- Create `extension/test/fixtures/listings-legacy.html`, `listings-cards.html`, `item.html`.
- Create `extension/content/listings.js` — marqueurs, boutons, bandeau, `?wenyl=CODE`.
- Modify `extension/content/boot.js`, `extension/content/nearby.js`, `extension/content/cart.js`, `extension/ui.css`, `extension/_locales/*/messages.json`.
- Modify `web/o/app.js`, `web/i18n/*.json`, `web/style.css`.
- Modify `supabase/functions/notify/index.ts`.

---

### Task 1: SQL — disques un par un, ajouts en attente

**Files:**
- Create: `supabase/migrations/0014_add_record.sql`
- Test: `supabase/tests/0002_records.sql`

**Interfaces:**
- Produces: `add_record(p_code text, p_record jsonb) returns jsonb` → `{status, records}` ; `remove_record(p_code text, p_listing_id text) returns jsonb` → idem ; `decide_record(p_participation uuid, p_listing_id text, p_accept boolean) returns participations` ; `confirmed_records(jsonb) returns jsonb` ; `nearby_orders()` gagne `my_records` (jsonb, peut contenir `pending:true`) et `can_join` (bool), et inclut les commandes ouvertes où j'ai une participation non `removed`, même hors rayon ; `order_view.counts` ignore `pending`. Erreurs : `account_too_new`, `order_not_open`, `own_order`, `already_added`, `over_cap`, `not_allowed`.

- [ ] **Step 1: écrire le test SQL** (`supabase/tests/0002_records.sql`, même structure que `0001_rls.sql`) : organisateur + membre, `add_record` ×2 → `requested` 2 disques ; doublon → `already_added` ; `remove_record` → 1 disque ; acceptation ; `add_record` → disque `pending`, `counts.records` = 2 (organisateur 1 + membre 1) ; `decide_record(false)` → retiré ; nouvel ajout puis `decide_record(true)` → plus de `pending`, `cart_added_at` null ; troisième ajout `pending` puis `close_order` → `pending` supprimé ; `nearby_orders()` du membre contient `my_records` et `can_join`.
- [ ] **Step 2:** exécuter dans le SQL Editor avant la migration → erreur `function add_record does not exist`.
- [ ] **Step 3: écrire la migration** (code complet dans le fichier `0014_add_record.sql`) :
  - colonne `participations.add_mailed_at timestamptz` ;
  - `confirmed_records` (immutable) ;
  - `add_record` : contrôles de `request_join` (ancienneté 3 mois ou `test_accounts`, commande ouverte, pas la sienne), `listing_id` numérique, doublon refusé, `withdrawn` → `requested` avec ce seul disque, `requested` → ajout, `accepted` → ajout `pending:true`, autres statuts → `not_allowed` ;
  - `remove_record` : seulement un disque d'une demande `requested` ou un disque `pending` ; demande vide → `withdrawn` ;
  - `decide_record` : organisateur, commande `open`, membre `accepted`, disque `pending` ; accepter = plafond 60 € (3 premières commandes) recalculé avec ce disque, `pending` retiré, `cart_added_at` null ; refuser = disque retiré ;
  - `mark_cart_added` : garde les `pending` absents de `p_records` ;
  - `pending_cart_adds` : renvoie `confirmed_records(records)` ;
  - `close_order` (copie de 0013) : purge `pending` des participations acceptées en premier ;
  - `order_view` (copie de 0013) : `counts` sur `confirmed_records` ;
  - `nearby_orders` (copie de 0012) : `goods_cents` sur confirmés, `my_records`, `can_join`, commandes où j'ai une participation ;
  - grants `authenticated` / revoke `public, anon`.
- [ ] **Step 4:** exécuter migration puis test → `ALL RECORD CHECKS PASSED`, puis `0001_rls.sql` → `ALL RLS CHECKS PASSED`.
- [ ] **Step 5: commit** `feat(sql): disques ajoutés un par un, ajouts en attente après acceptation`.

### Task 2: `confirmed()` côté extension

**Files:** Modify `shared/split.js`, `shared/split.test.js`

- [ ] **Step 1: test** :

```js
test('disques en attente ignorés à la clôture', () => {
  const accepted = [{ id: 'm', username: 'm', cart_added_at: 'x', records: [{ listing_id: '1' }, { listing_id: '2', pending: true }] },
                    { id: 'o', is_organiser: true, records: [] }];
  const cart = [{ listingId: '1', priceCents: 100 }, { listingId: '9', priceCents: 50 }];
  assert.deepEqual(closeMembers(accepted, cart).map(m => m.records.length), [1, 1]);
  assert.deepEqual(missingMembers(accepted, cart), []);
});
```

- [ ] **Step 2:** `node --test shared/split.test.js` → FAIL (le disque 2 manque au panier → `null`).
- [ ] **Step 3:** `export const confirmed = recs => (recs ?? []).filter(r => !r.pending);` et `inCart(confirmed(m.records), …)` dans `closeMembers` et `missingMembers`.
- [ ] **Step 4:** PASS ; `npm run ext` ; commit.

### Task 3: lecteurs DOM des annonces

**Files:** Modify `extension/lib/discogs-dom.js` ; Create fixtures `listings-legacy.html`, `listings-cards.html`, `item.html` ; Test `extension/test/discogs-dom.node.test.js`

**Interfaces:** Produces `readListings(doc) → [{ listingId, seller, title, priceCents, currency, anchor }]`, `readItemPage(doc, path) → { … } | null`, `sellerOf(a) → string | null`. `listingId(a)` accepte `/sell/item/` et `/shop/item/`.

- [ ] **Step 1:** fixtures écrites à la main d'après le relevé (2 lignes tableau dont une `data-pricevalue="23.00" data-currency="EUR"` vendeur `CristinaRecords`, 2 cartes `data-test="list-item-desktop"` vendeur `SEAWOLF_RECORDS` prix « €15.00 », une page annonce `/shop/item/4584774000` avec `h2.hifi-heading` « €23.00 »).
- [ ] **Step 2: tests** :

```js
test('annonces : tableau et cartes', () => {
  const a = readListings(load('listings-legacy.html'));
  assert.equal(a.length, 2);
  assert.deepEqual([a[0].listingId, a[0].seller, a[0].priceCents, a[0].currency], ['4584774000', 'CristinaRecords', 2300, 'EUR']);
  assert.ok(a[0].anchor.matches('td.item_add_to_cart'));
  const c = readListings(load('listings-cards.html'));
  assert.deepEqual([c[0].listingId, c[0].seller, c[0].title, c[0].priceCents], ['1111111111', 'SEAWOLF_RECORDS', 'The B-Sides Volume Two', 1500]);
});
test('page annonce', () => {
  const i = readItemPage(load('item.html'), '/shop/item/4584774000');
  assert.deepEqual([i.listingId, i.seller, i.priceCents], ['4584774000', 'CristinaRecords', 2300]);
  assert.equal(readItemPage(load('item.html'), '/release/1'), null);
});
```

- [ ] **Step 3:** FAIL → implémenter → PASS → commit.

### Task 4: marqueurs et bouton « ＋ Commande groupée » (`content/listings.js`)

**Files:** Create `extension/content/listings.js` ; Modify `boot.js`, `nearby.js`, `ui.css`, `_locales/*`

- Commandes par vendeur (la plus proche, `nearby.list` trié par distance) + commandes « épinglées » par `?wenyl=CODE` (lu via `order_view`, gardé 7 jours dans `pinned`).
- Pour chaque annonce (`readListings` + `readItemPage`) d'un vendeur concerné : hôte shadow `.wy-mark-host` dans `anchor` : « Commande groupée · Ⓜ station · 2,3 km » + bouton. États : `＋ Commande groupée` → `✓ Dans ta demande` (re-clic = retrait) ; disque accepté = `✓ Dans la commande` sans bouton ; `can_join` faux = marqueur sans bouton.
- Pages `/seller/<v>…` et annonce : bandeau (`#page_content` ou `main`, sinon rien) : titre, station, km, « port partagé », « N disques dans ta demande », « Voir la commande ».
- `MutationObserver` (300 ms) pour les listes rendues côté client.
- Après chaque ajout/retrait : mise à jour locale + `chrome.runtime.sendMessage('nearby')`.
- `nearby.js` : plus d'ouverture automatique (le bandeau la remplace).
- Vérification : maquette locale (fixtures servies) + Chrome réel sur la boutique CristinaRecords, la wantlist marketplace et une page annonce.

### Task 5: panier — rejoindre avec ses disques

**Files:** Modify `extension/content/cart.js`

- Bloc d'un vendeur dont je n'organise pas la commande et qui a une commande dans `nearby` : encadré sous le bloc, texte avec km et port seul (`shipOf`), bouton « Rejoindre avec ces N disques » (`add_record` par disque, `already_added` ignoré), puis « Les retirer de mon panier » (`/sell/cart/?remove=` puis rechargement). Jamais automatique.

### Task 6: panneau organisateur lisible, sans WhatsApp

**Files:** Modify `extension/content/cart.js`, `_locales/*`

- Lignes : « pseudo · N disques · statut » (« Toi » pour l'organisateur), « +N en attente » si `pending`.
- Compteur « N participants » (organisateur exclu).
- « Comment ça marche » (3 lignes), bouton principal « Gérer la commande sur Wenyl », « Copier le lien » secondaire ; WhatsApp supprimé.
- Ouverture en 2 étapes (lieu, créneaux), `group_link: null`.
- Chips : disques `pending` ignorés.

### Task 7: page web de la commande

**Files:** Modify `web/o/app.js`, `web/i18n/*.json`, `web/style.css`

- `joinForm` : « Choisir mes disques chez ce vendeur » (`https://www.discogs.com/seller/<v>/mywants?wenyl=<code>`), « Toute la boutique » (`/seller/<v>?wenyl=<code>`), aide ; champ URL replié dans `<details>` « Ajouter par lien » (avec extension seulement).
- Membre (commande ouverte) : liste de ses disques, badge « en attente », bouton « Retirer » quand permis (`remove_record`), bouton « Ajouter des disques » (même lien).
- Organisateur : sur la carte d'un membre accepté, ses disques `pending` avec Accepter / Refuser (`decide_record`).
- Partage : WhatsApp retiré ; `groupLink` n'est plus affiché.

### Task 8: e-mail « ajout demandé »

**Files:** Modify `supabase/functions/notify/index.ts`

- `participations` UPDATE, statut `accepted`, nombre de `pending` en hausse → e-mail `request` à l'organisateur, au plus un par 15 min et par participation (`add_mailed_at` mis à jour sous condition par service_role).

### Task 9: livraison

- `npm test`, `npm run i18n`, `node --check` des fichiers modifiés.
- Version 0.4.0, zip sur le Bureau, fichier unique `notify`, push `beta-lot1`.
- LM : exécuter 0014 puis les deux tests SQL, déployer `notify`, recharger l'extension.

## Self-review

- Spec § 1 → Task 6 ; § 2 → Tasks 3-5 (fiche disque `/release/` : pas de bloc d'annonces au relevé, pastille seulement) ; § 3 → Tasks 1, 2, 8 ; § 4 → Task 7 ; § 5 → relevé + Task 3.
- Écart assumé : un participant `removed` ne peut pas revenir (comme `request_join`) ; seul `withdrawn` repart.
- Ajout : `?wenyl=CODE` et commandes où j'ai une participation, sinon un participant arrivé par le lien partagé mais hors rayon ne verrait aucun bouton.
