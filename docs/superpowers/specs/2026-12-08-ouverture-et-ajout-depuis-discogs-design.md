# Panneau organisateur lisible et ajout de disques depuis Discogs

Date : 08/12/2026. Validé avec LM dans la conversation du jour.

## Problèmes constatés (test réel)

1. Panneau organisateur du panier : un chiffre seul (« 6 ») sans libellé ; le lien vers la web app est un lien brut, sans dire à quoi elle sert ; WhatsApp n'a plus de raison d'être depuis le chat de la web app.
2. Participant : la commande ouverte ne se voit pas dans Discogs, seulement par la pastille en bas à droite.
3. Participant : sur la page web de la commande, il faut coller des URL d'annonces pour rejoindre. Pas praticable.

## 1. Panneau organisateur (extension, panier Discogs)

- Liste des membres avec unités : « hteur · 6 disques · accepté », « Toi · 3 disques ». Compteur « 2 participants » (organisateur exclu).
- Ajouts en attente visibles : « hteur demande +1 disque » (voir § 3).
- Bouton principal **« Gérer la commande sur Wenyl »** (ouvre `/o/<code>`), précédé de trois lignes :
  1. Partage le lien : les collectionneurs proches demandent à ajouter leurs disques.
  2. Tu acceptes, leurs disques arrivent tout seuls dans ton panier.
  3. Tu clôtures : chacun voit sa part exacte du port, vous calez la remise dans le fil de discussion.
- « Copier le lien » reste en bouton secondaire.
- **WhatsApp retiré** : bouton de partage du panneau, étape « groupe » de l'ouverture (l'ouverture passe à 2 étapes : lieu, créneaux), lien de groupe sur la page web. La colonne `group_link` reste en base (anciennes commandes), elle n'est plus remplie ni affichée.

## 2. Voir les commandes ouvertes partout dans Discogs (extension, participant)

Principe : partout où Discogs montre une **annonce** (un disque en vente chez un vendeur), si ce vendeur a une commande ouverte dans mon rayon (liste `nearby_orders`, déjà en cache, relue toutes les 15 min), l'annonce porte un marqueur et le bouton d'ajout. Le parcours d'achat entier est couvert, pas seulement la boutique du vendeur.

### Où

| Page Discogs | Ce qu'on ajoute |
|---|---|
| Fiche d'un disque `/release/<id>` (bloc « en vente ») et liste des annonces d'un disque `/sell/release/<id>` | Marqueur sur les lignes des vendeurs concernés |
| Recherche du marketplace `/sell/list?…`, `/sell/mywants` (wantlist dans le marketplace) | Marqueur sur les lignes concernées |
| Boutique `/seller/<v>`, wantlist chez ce vendeur `/seller/<v>/mywants` | Bandeau en haut + bouton sur chaque ligne |
| Fiche d'une annonce `/sell/item/<id>` | Bandeau + bouton à côté de « Ajouter au panier » |
| Panier `/sell/cart` | Encadré sur le bloc d'un vendeur concerné (voir plus bas) |
| Toutes les autres pages | Pastille actuelle (bas à droite) |

- **Marqueur** sur une ligne d'annonce : « Commande groupée · Ⓜ station · 2,3 km » + bouton **« ＋ Commande groupée »** (état « ✓ Dans ta demande », second clic = retrait tant que non accepté).
- **Bandeau** (pages d'un vendeur) : « Commande groupée ouverte chez ce vendeur · Ⓜ station · 2,3 km · port partagé », lien « Voir la commande », compteur « 3 disques dans ta demande ».
- **Panier** : si j'ai dans mon panier des disques d'un vendeur qui a une commande ouverte près de chez moi (et que je n'organise pas), encadré sous son bloc : « Une commande groupée part de chez ce vendeur à 2,3 km : ajoute ces disques à son colis plutôt que de payer le port seul (≈ X €). » Bouton **« Rejoindre avec ces N disques »** → `add_record` pour chacun. Une fois la demande envoyée, bouton « Les retirer de mon panier » (`/sell/cart/?remove=`), jamais automatique : si l'organisateur refuse, l'acheteur n'a rien perdu.
- Plusieurs commandes ouvertes chez le même vendeur : la plus proche ; le marqueur la nomme.
- Ma propre commande, ou compte trop récent : marqueur affiché, sans bouton (le bandeau dit pourquoi).
- Shadow DOM, aucun décalage de mise en page, aucun appel réseau de plus par ligne (on compare le pseudo vendeur de la ligne à la liste en cache). Pages à liste longue ou chargée en différé : `MutationObserver` comme pour les chips du panier. Sélecteur introuvable = rien d'affiché, pas d'erreur.

## 3. Ajouts après acceptation (option B)

Pas de nouvelle table. Chaque élément de `participations.records` peut porter `"pending": true`.

- Demande non encore acceptée (`requested`) : le disque s'ajoute à `records` sans mention.
- Demande acceptée : le disque s'ajoute avec `pending: true`.
- L'organisateur accepte un ajout : `pending` retiré, `cart_added_at` remis à null → la synchro du panier (`pending_cart_adds`, déjà idempotente) ajoute ce qui manque. Contrôle du plafond 60 € (3 premières commandes de l'organisateur) à ce moment.
- Il refuse : l'élément est retiré.
- À la clôture : éléments encore `pending` retirés (comme les demandes `requested`).
- Les éléments `pending` ne comptent nulle part : jauge, `counts`, `nearby_orders.goods_cents`, partage du port, plafond, chips du panier.
- Le participant peut retirer un disque `pending` ou un disque d'une demande `requested` ; pas un disque accepté (il passe par « me retirer », comme aujourd'hui).

### Fonctions serveur

- `add_record(p_code text, p_record jsonb) returns jsonb` : crée la participation (mêmes contrôles que `request_join` : ancienneté, propre commande, commande ouverte) ou ajoute le disque ; refuse un doublon de `listing_id` ; statut `withdrawn`/`removed` → redevient `requested` avec ce seul disque. Retourne la vue `me`.
- `remove_record(p_code text, p_listing_id text)` : retire un disque `requested` ou `pending` ; demande vide → `withdrawn`.
- `decide_record(p_participation uuid, p_listing_id text, p_accept boolean)` : organisateur seulement, commande `open`.
- `close_order` : supprime les éléments `pending` avant tout calcul.
- `request_join` reste (champ de secours de la web app).
- Notification : un ajout `pending` envoie l'e-mail « request » à l'organisateur, au plus un par 15 min et par participation (même règle que les messages).

### Prix

Lu sur la page Discogs au clic (indicatif). Le prix qui fait foi reste celui relu dans le panier de l'organisateur (`mark_cart_added`), comme aujourd'hui.

## 4. Page web de la commande

- Formulaire « coller des liens » remplacé par le bouton **« Choisir mes disques chez ce vendeur »** → `https://www.discogs.com/seller/<v>/mywants` (bouton secondaire « Toute la boutique » → `/seller/<v>`), avec une ligne : « Clique sur ＋ Commande groupée à côté des disques qui t'intéressent ».
- Sans extension détectée : message d'installation, et le champ URL en lien de secours replié (« Ajouter par lien »).
- Membre : liste de ses disques avec badge « en attente » sur les ajouts non validés et bouton retirer quand c'est permis.
- Organisateur : sur la carte d'un membre, les ajouts en attente avec Accepter / Refuser.

## 5. Point fragile et vérification

Les lignes d'annonces (fiche disque, liste des annonces d'un disque, recherche du marketplace, boutique, wantlist chez un vendeur) et la fiche annonce sont de nouvelles zones du DOM Discogs ; il faut y lire le pseudo du vendeur, l'identifiant d'annonce, le titre et le prix. Avant de coder : relever les sélecteurs sur de vraies pages (en anglais et en français), les ajouter à `SEL` dans `lib/discogs-dom.js`, avec une copie de page dans `extension/test/fixtures` et un test Node, comme pour le panier.

Tests : fonctions SQL dans `supabase/tests` (ajout, doublon, retrait, pending à la clôture, plafond à l'acceptation) ; lecture des lignes Discogs ; i18n complète (4 langues).

## Hors périmètre

Notation, suivi de colis, paywall (étapes suivantes).
