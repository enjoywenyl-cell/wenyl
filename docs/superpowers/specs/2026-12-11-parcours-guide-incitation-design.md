# Parcours guidé dans Discogs et incitation à être plus de deux — conception

Date : 2026-12-11. Statut : validée en discussion avec LM, à relire.
Complète `2026-12-11-panneau-discogs-echeance-lignes-design.md`. En cas de conflit, ce document l'emporte.

## Pourquoi

1. **On ne sait pas où on en est.** Test de LM sur 0.5.0 : le panneau empile des infos et des boutons, sans dire quelle est l'étape ni ce qu'on attend de soi. Les notifications Mac/PC ne couvrent que « nouvelle commande proche » et « à valider » (organisateur).
2. **À deux, l'économie ne motive pas.** Le port Discogs ≈ forfait + petit supplément par disque : un groupe n'économise que les forfaits en double. Exemple réel : 13,62 £ seul → 11,21 £, soit 2,41 £. La règle de partage n'y change rien ; seul le nombre de participants crée de l'économie.

## Décisions

| Sujet | Décision |
|---|---|
| Forme | Checklist guidée façon SaaS (Stripe, Linear) : 5 étapes par rôle, une seule étape dépliée, un seul bouton principal |
| Source unique | Une fonction pure `journey(view)` décide l'étape et l'action ; le panneau et les notifications la lisent |
| Repères sur Discogs | Bulle d'une ligne sur le bouton Discogs à utiliser, une fois par étape, fermable. Deux repères seulement |
| Premier lancement | **Inchangé** : la présentation en écrans de la popup existe déjà (`popup.js`, `onboarded`) |
| Notifications | Une par changement d'étape qui me concerne, même vocabulaire que la checklist ; clic = panneau sur l'étape |
| Incitation | Option B : jauge vers 4 participants + « Inviter un voisin » pour tous les membres + relance à 48 h si ≤ 2 participants |
| Hors périmètre | Minimum de participants avec annulation (option C), outil d'onboarding externe, visite guidée longue, rappel de paiement côté extension (l'étape « Payer » notifie déjà à son entrée) |

## 1. Le modèle d'étapes : `shared/journey.js`

Fonction pure, sans DOM, copiée dans `extension/shared/` par le même script que `split.js`.

```js
journey(view, now = Date.now()) → {
  role: 'member' | 'organiser',
  index: 0..4,              // étape en cours ; 5 = parcours terminé
  key: 'pick' | 'waitAccept' | ...,   // sous-état, sert aux textes et aux notifications
  ended: null | 'declined' | 'removed' | 'withdrawn' | 'cancelled',
  due: Date | null,         // date limite affichée
}
```

### Participant (ou visiteur)

| # | Étape | Quand c'est l'étape en cours | `key` | Action ou attente |
|---|---|---|---|---|
| 1 | Choisir mes disques | `open`, pas inscrit ou aucun disque | `pick` | Bouton « Choisir dans ma liste d'envies » · repère |
| 2 | Être accepté | `open`, demande envoyée | `waitAccept` | « En attente de {orga} » |
| 2 | | `open`, accepté | `waitClose` | « Clôture le {date} » · `due` = `closes_at` |
| 3 | Payer ma part | `closed`, accepté, sans `dues_at` | `waitShares` | « {orga} calcule les parts » |
| 3 | | `closed`, accepté, `dues_at` posé | `pay` | Montant, moyens de paiement · `due` = `payDeadline(dues_at)` |
| 4 | Colis en route | payé, `closed` | `waitOrder` | « {orga} commande bientôt » |
| 4 | | `ordered` | `shipping` | « Colis en route » |
| 5 | Récupérer mes disques | `arrived`, payé | `pickup` | Bouton « Mon code de remise » (site) |
| — | Terminé | `handed` ou `done` | `done` | index 5 |

`declined` / `removed` / `withdrawn` / commande `cancelled` → `ended` renseigné : une ligne explicative remplace la checklist.

### Organisateur

| # | Étape | Quand | `key` | Action ou attente |
|---|---|---|---|---|
| 1 | Réunir des participants | `open`, demandes ou ajouts à valider | `review` | Accepter / refuser sur chaque ligne |
| 1 | | `open`, rien à valider | `gather` | « Inviter un voisin » · `due` = `closes_at` · « Reporter » si pas encore fait |
| 2 | Calculer les parts | `closed`, sans `dues_at` | `shares` | Bouton « Calculer dans le panier » · repère |
| 3 | Encaisser | `closed`, `dues_at`, avant la date de commande | `collect` | « Payé » par participant · `due` = `payDeadline(dues_at)` |
| 4 | Commander et recevoir | `closed`, `dues_at`, commande possible | `order` | Saisie du n° de commande Discogs |
| 4 | | `ordered` | `arrive` | Bouton « Colis arrivé » |
| 5 | Remettre les disques | `arrived` | `handover` | Bouton « Remise sur téléphone » (site) |
| — | Terminé | `done` | `done` | index 5 |

« Commande possible » = règle actuelle du panneau (`payDeadline` passé ou plus personne en `accepted`), déplacée dans `journey`.

## 2. Le panneau devient une checklist

`extension/content/panel.js` garde sa structure (shadow DOM, `#wenyl=`, redessin via `onOrder`) ; `draw()` rend :

1. **En-tête** : vendeur, station + pastilles de lignes, barre de progression « {index}/5 ».
2. **Checklist** : les 5 étapes du rôle.
   - faite : coche verte, titre seul ;
   - en cours : dépliée, sous-titre d'une ligne (texte de `key`), un bouton principal **ou** une ligne d'attente, date limite si `due` ;
   - à venir : grisée, titre seul.
3. **Détails** (`<details>` replié) : mes disques, membres, montants — le contenu actuel de `member()` / `organiser()` hors bouton principal.

Retour visuel : quand `index` augmente pendant que le panneau est ouvert, la coche s'anime (CSS, 300 ms) et l'étape suivante se déplie. Pas de JS d'animation.

Les boutons existants (`data-accept`, `data-paid`, `data-ordered`…) et leurs gestionnaires ne changent pas ; seul leur emplacement change.

## 3. Repères sur les pages Discogs

Deux repères, posés par les scripts qui connaissent déjà ces pages :

| Étape | Page | Élément | Script |
|---|---|---|---|
| `pick` | annonce / liste d'envies / boutique | bouton « Ajouter à la commande » de l'extension (le premier visible) | `listings.js` |
| `shares` | `/sell/cart/` | bouton « Calculer les parts » de l'encart | `cart.js` |

Rendu : anneau de couleur autour de l'élément + bulle d'une ligne avec « OK ». Affiché seulement si le panneau a été ouvert sur cette commande à cette étape (la commande « active » est `chrome.storage.local.activeOrder = {code, key}`, écrite par le panneau). Fermé = `hintsSeen` contient `code:key`, jamais réaffiché.

## 4. Notifications Mac/PC

`background.js` : `todo()` devient `track()`, toujours chaque minute.

- Pour chaque commande de `my_open_orders` non terminée : `order_view` → `journey`.
- Mémoire `stepSeen = { code: key }` dans `chrome.storage.local`. Si `key` change → une notification :
  - titre : « Étape {index+1}/5 · {titre de l'étape} » (`ended` : « Commande {vendeur} »),
  - texte : la phrase de `key` (ex. `pay` → « Paie ta part de {montant} avant le {date} »),
  - clic : `https://www.discogs.com/#wenyl=<code>` (inchangé).
- Premier passage après installation ou mise à jour : on enregistre les `key` sans notifier (pas de rafale).
- Les notifications « demande ou ajout à valider » de l'organisateur restent telles quelles (une par élément) : elles sont l'action de l'étape `review`.
- `refresh()` (commandes proches) : inchangé, plus la relance (§5).

Le compteur sur l'icône compte : étapes où **j'ai** une action (`pick` exclu, `review`, `shares`, `collect` avec paiements reçus à cocher, `order`, `arrive`, `pay`, `pickup`) + commandes proches jamais vues.

## 5. Incitation à être plus de deux

### Jauge (panneau, étapes `waitClose`, `gather`, et `pick` quand la commande est ouverte)

« À {n} : ~{port par tête} de port chacun · à 4 : ~{port à 4} ». Barre n/4 (pleine au-delà).
Estimation : `perHead(openShipCents, n) = round(openShipCents / n)` dans `split.js`.
`ponytail:` ignore le supplément par disque (sous-estime un peu le port à 4) ; à affiner avec `soloShip` si l'écart gêne. Masquée si `open_ship_cents` est inconnu ou si le seuil de port offert est atteint.
`order_view` expose `open_ship_cents` (ajout migration 0016).

### « Inviter un voisin »

Bouton secondaire pour tout membre accepté et l'organisateur tant que `open`. Copie un message tout prêt (4 langues) : « Je fais une commande groupée chez {vendeur}, retrait à {station}, clôture le {date}. Rejoins-nous pour partager le port : {lien} », lien = `WEB_URL/o/<code>` (marche sans l'extension). Confirmation « Copié ».

### Relance à 48 h

- Migration 0016 : colonne `open_orders.boosted_at timestamptz`.
- `auto_close_orders()` : `boosted_at = now()` si `status = 'open'`, `boosted_at is null`, `closes_at` dans moins de 48 h (et plus d'1 h), et ≤ 2 participations `requested`/`accepted` (organisateur compris).
- `nearby_orders` et `order_view` exposent `boosted_at`.
- Extension, `refresh()` : une commande proche où je ne suis pas, avec `boosted_at`, est notifiée une deuxième fois si `code:boost` n'est pas dans `notified` : « Plus que {n} jours — il manque des voisins chez {vendeur} ».
- Extension, `track()` : membres et organisateur d'une commande relancée reçoivent une fois « Invite un voisin : à 4, le port passe à ~{x} chacun » (clé `code:boost` dans `stepSeen`).
- Pas d'e-mail de relance.

## 6. Textes

Nouvelles clés dans `_locales/{en,de,es,fr}/messages.json` : titres des 10 étapes, une phrase par `key`, jauge, invitation, relance, `ended`. Le contrôle `i18n: complete` doit rester vert. Ton : tutoiement en FR, impératif court, pas de jargon (« parts » plutôt que « prorata »).

## 7. Tests

- `shared/journey.test.js` : un cas par ligne des deux tableaux (§1) + chaque `ended` + `orderable` limite (juste avant / juste après `payDeadline`).
- `shared/split.test.js` : `perHead`.
- `supabase/tests/0004_boost.sql` : commande à 2 participants, échéance dans 30 h → `boosted_at` posé une seule fois ; à 3 participants → non ; échéance dans 30 min → non. Termine par `ALL BOOST CHECKS PASSED`, `rollback`.
- Manuel (LM, 2 comptes) : chaque étape lue dans le panneau, une notification par étape, repères `pick` et `shares`, bouton d'invitation, relance en forçant `closes_at` en SQL.

## Fichiers

| Fichier | Changement |
|---|---|
| `shared/journey.js` (+ copie `extension/shared/`, ajout au script de copie de `package.json`) | nouveau |
| `shared/split.js` | `perHead` |
| `extension/content/panel.js` | rendu checklist + détails + jauge + invitation, écrit `activeOrder` |
| `extension/content/listings.js`, `cart.js` | repères |
| `extension/background.js` | `track()`, relance, compteur |
| `extension/ui.css` | checklist, progression, repère, animation |
| `extension/_locales/*` | textes |
| `supabase/migrations/0016_boost.sql` | `boosted_at`, `auto_close_orders`, `order_view`, `nearby_orders` |
| `supabase/tests/0004_boost.sql` | nouveau |
| `extension/manifest.json` | 0.6.0 |
