# Panneau dans Discogs, date d'échéance, lignes de métro — conception

Date : 2026-12-11. Statut : validée en discussion avec LM, à relire.
Complète `docs/specs/2026-11-30-wenyl-design.md` et `2026-12-08-ouverture-et-ajout-depuis-discogs-design.md`. En cas de conflit, ce document l'emporte.

## Pourquoi

1. **Aller-retour Discogs ↔ site.** « Voir la commande » ouvre `wenyl.app/o/<code>`, puis « ajouter les disques » renvoie sur Discogs. On perd le participant au moment où il allait rejoindre.
2. **Attente sans fin.** L'organisateur clôture « quand il veut » : le participant ne sait jamais quand il paiera ni quand il aura ses disques.
3. **Peu d'organisateurs.** Rien ne montre à l'acheteur qui remplit son panier ce qu'il gagnerait à ouvrir une commande.
4. **Point de retrait abstrait.** Un nom de station ne dit pas si c'est sur sa ligne. Doit marcher dans toutes les grandes villes (New York, Londres, Berlin, Madrid, Barcelone, Rome, Paris, Lyon…).

## Décisions

| Sujet | Décision |
|---|---|
| Où se passe le parcours | Rejoindre **et** suivre dans Discogs ; le site garde le code de remise, les liens partagés, la page de ville |
| Échéance | Date précise choisie à l'ouverture, demain → J+30, clôture à 23:59 heure de l'organisateur |
| À l'échéance | Clôture automatique ; un seul report possible, ≤ 7 jours ; rappel à J-1 |
| Partage du port | **Inchangé** (prorata du nombre de disques). Pas de bonus organisateur : il choisit déjà le vendeur et le lieu |
| Incitation à organiser | Économie estimée affichée dans le panier avant d'ouvrir, économie réelle affichée pendant la commande |
| Lignes de métro | Lues une fois dans OpenStreetMap (Overpass) au choix de la station, enregistrées avec la commande, affichées en pastilles colorées |

## 1. Panneau Wenyl dans Discogs

### Ce qui change

Tous les liens « Voir la commande » de l'extension ouvrent un **panneau latéral** dans la page Discogs courante au lieu d'un nouvel onglet :
pastille des commandes proches (`nearby.js`), marqueur d'annonce et bandeau vendeur (`listings.js`), panier (`cart.js`). Ces liens deviennent `#wenyl=<code>` : le panneau écoute `hashchange`, sans import croisé. La popup et les notifications du navigateur ouvrent `https://www.discogs.com/#wenyl=<code>` (le panneau marche sur toute page Discogs).

Le panneau est un shadow DOM, comme les encarts actuels, ancré à droite, fermable. Les e-mails gardent le lien vers le site : le destinataire n'a pas forcément l'extension sur l'appareil où il lit.

### Contenu selon l'état

| État | Participant (ou visiteur) | Organisateur |
|---|---|---|
| `open` | Vendeur, station + lignes, échéance, participants (nombre, quartiers), port estimé, « Mes disques » (cochés depuis les annonces), bouton Rejoindre / Me retirer, rappel « rien à payer maintenant » | Ce qu'il voit déjà dans le panier (disques, participants, demandes à accepter), échéance + « Reporter » (si pas encore utilisé), économie en cours |
| `closed` | Montant dû détaillé, moyens de paiement avec copie, délai de paiement | Qui a payé, bouton « Payé » par participant, « Commandé » |
| `ordered` / `arrived` | Étape courante ; à `arrived`, lien « Mon code de remise » vers le site | « Colis arrivé » ; à `arrived`, la saisie des codes reste sur le site (remise dans la rue, sur téléphone) |
| `done` / `cancelled` | Résumé | Résumé |

Sur la page d'un vendeur, le panneau ouvert marque les annonces déjà dans « Mes disques ». Les boutons « ＋ Commande groupée » existants appellent `add_record` comme aujourd'hui et le panneau se met à jour par le signal temps réel existant (0.4.2).

### Ce qui reste sur le site

- `/o/<code>` : page complète (pour qui n'a pas l'extension, lien partagé), messagerie, **code de remise** (affiché sur téléphone à la remise).
- Le panneau ne renvoie au site que pour deux choses : le code de remise et la messagerie.

### Découpage

- Nouveau `extension/content/panel.js` : `openPanel(code)`, rendu par état, réutilise `api.js` (`rpc`, `order_view`, `chan`) et `format.js`.
- Le rendu des étapes et du montant dû aujourd'hui dans `web/o/app.js` est déplacé dans `extension/shared/` s'il est pur (formatage, calcul de l'échéance de paiement) pour être partagé ; pas de framework.
- `cart.js` garde le panneau organisateur dans le panier, mais ses actions passent par les mêmes fonctions que `panel.js`.

## 2. Date d'échéance

### Données

`open_orders` gagne :
- `closes_at timestamptz not null` : fixé à l'ouverture.
- `tz text` : fuseau IANA de l'organisateur (`Intl.DateTimeFormat().resolvedOptions().timeZone`), pour les affichages et le 23:59.
- `postponed boolean not null default false`.
- `dues_at timestamptz` : moment où les montants sont connus (voir plus bas).

### Ouverture

Champ `<input type="date">` dans l'étape « lieu et créneaux » de l'ouverture (`cart.js`), `min` = demain, `max` = J+30, sans valeur par défaut imposée mais pré-rempli à J+7. Le serveur (`open_order`) calcule `closes_at = (date + 23:59:59) at time zone tz` et refuse hors bornes (`closes_at_out_of_range`).

### Affichage

Partout où une commande ouverte apparaît (pastille, panneau, marqueur, panier, site, e-mails) : « Clôture le jeu. 18 déc. ». À moins de 48 h : « Clôture dans 14 h ». Format localisé via `Intl` dans la langue de l'interface.

### Report

Bouton « Reporter » dans le panneau organisateur tant que `postponed = false` et `status = 'open'`. Nouvelle date ≤ ancienne + 7 jours. RPC `postpone_order(p_order, p_date)`. E-mail aux participants acceptés et en attente.

### Clôture automatique — la contrainte du panier

Les montants dépendent du **panier Discogs de l'organisateur** (port réel, taxes), que le serveur ne peut pas lire. La clôture se fait donc en deux temps :

1. **À `closes_at`**, une tâche `pg_cron` (toutes les 10 min) passe la commande en `closed` : plus d'ajout, de demande ni de retrait. Les demandes encore `requested` passent en `removed`, comme lors d'une clôture à la main. L'organisateur reçoit « Ta commande est clôturée : ouvre ton panier Discogs pour calculer les parts ».
2. **Dès que l'organisateur ouvre son panier** (ou clôture à la main avant l'échéance, comme aujourd'hui), l'extension relit le panier et appelle `close_order` qui enregistre parts et `dues_at = now()`. Les participants reçoivent leur montant.

Le **délai de paiement de 6 h part de `dues_at`**, plus de `closed_at` (`web/o/app.js` et `sync.js` à adapter). Tant que `dues_at` est vide, le participant voit « Clôturée, montant en cours de calcul ».

Si `dues_at` est toujours vide 48 h après la clôture : rappel à l'organisateur ; à 96 h, annulation et e-mail aux participants (rien n'a été payé).

### Rappels

- J-1 avant `closes_at` : e-mail à l'organisateur (« Clôture demain, tu peux reporter une fois »).
- Remplace le rappel « 7 jours sans clôture » de la spec initiale (tableau des réglages).

## 3. Incitation à organiser

Partage du port inchangé (`shares` dans `split.js`).

- **Avant d'ouvrir** : déjà en place (`saveEstimate` dans `cart.js` : « Port seul : 12 € · à 3, environ 4 € chacun »). Pas de changement : on ne connaît pas le coût d'un disque de plus avant l'ouverture, une estimation plus fine serait inventée.
- **Pendant la commande** : le panneau organisateur affiche l'économie courante (port solo relevé à l'ouverture − sa part au prorata actuel) et la met à jour à chaque participant accepté.

## 4. Lignes de métro au point de retrait

### Source

OpenStreetMap via Overpass, sans clé. Relevé du 11/12/2026, lignes trouvées à moins de 150 m :

| Station | Lignes |
|---|---|
| Paris, Bastille | 1, 5, 8 |
| New York, Union Sq | 4, 5, 6, L, N, Q, R, W |
| Berlin, Alexanderplatz | U2, U5, U8, S3, S5, S7, S9, M2, M4, M5, M6, RE1… |
| Madrid, Sol | L1, L2, L3, C-3, C-4 |
| Barcelone, Diagonal | L3 |
| Lyon, Bellecour | A, D |
| Londres, Rome | serveurs saturés pendant le test (données présentes dans OSM, à vérifier en implémentation) |

Les couleurs (`colour`) sont présentes dans la plupart des cas. Le serveur public `overpass-api.de` était saturé ce jour-là ; `overpass.private.coffee` répondait.

### Lecture

Au choix d'une suggestion de station (`suggest` dans `cart.js`, qui a déjà lat/lng via Photon), le script de contenu envoie une seule requête (Overpass répond `Access-Control-Allow-Origin: *`, vérifié le 11/12) :

```
[out:json][timeout:15];
(node(around:150,LAT,LNG)[public_transport~"stop_position|platform"];
 way(around:150,LAT,LNG)[public_transport=platform];)->.s;
(rel(bn.s)[type=route][route~"^(subway|light_rail|tram|monorail|train)$"];
 rel(bw.s)[type=route][route~"^(subway|light_rail|tram|monorail|train)$"];);
out tags;
```

Deux serveurs essayés dans l'ordre, 8 s chacun. On garde `{ mode, ref, colour }`, dédoublonné sur `ref` (`<6>` express de New York fusionné avec `6`), trié : `subway`, puis `light_rail`/`monorail`, puis `tram`, puis `train`. **Toutes les lignes de métro** sont gardées (8 à Union Square), les autres complètent jusqu'à 6 : les trains régionaux tombent d'eux-mêmes. Sans `ref` (métro de Londres), on prend `name` avant le premier « : », sans « line », 12 caractères au plus.

Fonction pure `pickLines(elements)` dans `extension/shared/`, testée sur les réponses relevées ci-dessus (fixtures).

### Stockage

`open_orders.lines jsonb not null default '[]'`, envoyé par `open_order`. Lu une fois, jamais rafraîchi : l'affichage n'appelle jamais Overpass.

### Affichage

Pastille arrondie, fond `colour` (gris neutre si absent), texte blanc ou noir selon le contraste, après le nom : `Bastille [1] [5] [8]`. Partout où la station apparaît : pastille de proximité, panneau, marqueur d'annonce, panier, site, e-mails (HTML simple, pas d'image).

### Échecs

Overpass muet ou vide : la commande s'ouvre avec le nom seul, aucun message d'erreur à l'organisateur. Pas de nouvelle tentative plus tard.

## Migration

`0015_closes_at_lines.sql` :
- colonnes `closes_at`, `tz`, `postponed`, `dues_at`, `lines` ;
- commandes ouvertes existantes : `closes_at = now() + 7 days`, `tz = 'Europe/Paris'` ;
- `open_order` (lit `close_date`, `tz`, `lines`), `postpone_order`, `close_order` (pose `dues_at`), `order_view` et `nearby_orders` (renvoient `closes_at`, `postponed`, `dues_at`, `lines`) ;
- fonction `auto_close_orders()` + `pg_cron` toutes les 10 min, et annulation à 96 h sans montants ;
- e-mails : nouveaux cas dans `notify` (rappel J-1, report, clôture automatique, montants connus, rappel 48 h, annulation 96 h).

LM applique la migration et déploie `notify` (le MCP Supabase n'a pas le droit d'écriture sur ce projet).

## Tests

- `pickLines` : fixtures Paris, New York, Berlin, Madrid (tri, dédoublonnage, plafond 6, couleur absente).
- Calcul de `closes_at` et bornes : test SQL dans `supabase/tests` (fuseaux Paris et New York, 23:59 local).
- `auto_close_orders` : test SQL (commande échue → `closed`, demandes `requested` → `withdrawn`, 96 h sans `dues_at` → `cancelled`).
- Délai de paiement à partir de `dues_at` : test du calcul partagé.
- Estimation « ton port passe à » : tests sur `split.js`.
- Parcours complet sur le projet test (comme le 06/12), en restant dans Discogs jusqu'à `arrived`.

## Hors périmètre

- Filtre par ligne sur la page de ville.
- Tests de prix et paywall (chantier à part).
- Rafraîchissement des lignes si OSM change.
