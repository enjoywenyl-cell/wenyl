# Validation lot 0 — 30/11/2026

Fait par Claude dans le Chrome de LM, connecté à Discogs. Deux annonces de test ajoutées puis retirées du panier ; panier vérifié identique avant/après. Réglages du compte non modifiés.

| Vérification | Résultat | Détail |
|---|---|---|
| Ajout au panier par `/sell/cart/?add=<id>` (fetch, même origine) | **oui** | HTTP 200 ; l'annonce apparaît dans le panier, nouveau bloc vendeur créé |
| Retrait par `/sell/cart/?remove=<id>` | **oui** | utilisé pour nettoyer ; utile si un participant se retire |
| Port après ajout d'un 2e disque du même vendeur | **lu** | vendeur US à port forfaitaire : 29 $ pour 1 disque comme pour 2 (le port groupé ne double pas) |
| Relecture du panier par `fetch` + `DOMParser` | **oui** | rendu serveur, tous les blocs lisibles sans recharger l'onglet |
| Seuil de livraison offerte lisible | **oui** | `.order_free_shipping` : « Free Shipping on orders of €300.00 EUR or more » |
| Deux parcours de paiement | **oui, coexistent** | `button.order_button.checkout_v1` (« Place order and pay now ») et `checkout_v2` (« Go to Checkout ») dans le même panier |
| Pseudo de l'utilisateur connecté | **oui** | pas dans le DOM de l'en-tête, mais dans le `dataLayer` (script inline) : clé `"username"`, avec `userID`, `userNumPurchases`, `userNumWantlist` |
| Profil public : avis et % | **oui** | liens `a[href*="/sell/seller_feedback/"]` et `a[href*="/sell/buyer_feedback/"]` (texte = nombre, « 8,727 ») ; pourcentage dans un `strong` (« 100.0% ») |
| Profil public : date d'inscription | **oui mais textuelle** | `li` « Joined on September 8, 2018 » ; pas de `time[datetime]` → dépend de la langue |
| Sélecteurs stables dans une autre langue | **non vérifié** | le préfixe `/de/` sert la page en anglais (`lang="en"`) ; il faut passer la langue du compte en allemand. Non fait : modification des réglages du compte, à faire par LM |
| TVA à l'import dans le panier | **non vérifié** | aucun vendeur hors UE n'avait d'annonce dans le panier au moment du test |

## Sélecteurs panier (`/sell/cart/`)
- bloc vendeur : `div.order_container[id^="cart-order-"]`
- nom du vendeur : `.user_thumbnail_with_username a[href*="/seller/"]` → `/seller/<nom>/profile`
- lignes d'annonce : `table.order_list_table tr.order_row`
- lien d'annonce : `a[href*="/sell/item/"]` (apparaît deux fois par ligne : dédoublonner)
- prix d'une annonce : `td.price` (texte « €4.00 EUR », devise dans `span.currency_abbr`)
- port : `select.shipping_method` → option sélectionnée, texte « Standard - Normal - €18.00 » (dernier montant)
- seuil de livraison offerte : `.order_free_shipping`
- bouton de commande : `button.order_button` (`checkout_v1` ou `checkout_v2`)
- retrait d'une annonce : `td.remove_item_cell a.item_remove` → `/sell/cart/?remove=<id>`

## Sélecteurs ailleurs
- ajout au panier (pages vendeur, release, liste de souhaits) : `a[href*="/sell/cart/?add="]`, aussi `data-item-id`
- pseudo connecté : script inline contenant `dataLayer`, regex `"username"\s*:\s*"([^"]+)"`
- profil `/user/<pseudo>` : avis vendeur `a[href*="/sell/seller_feedback/"]`, avis acheteur `a[href*="/sell/buyer_feedback/"]`, pourcentage `strong` au format `\d{2,3}(\.\d)?%`, inscription `li` « Joined on … »

## Conséquences sur le plan
- Task 8 (ajout automatique) : **confirmée**.
- Task 5 : remplacer les sélecteurs provisoires de `SEL` par ceux ci-dessus ; `readMe` lit le `dataLayer` ; `readProfile` parse « Joined on <date> » avec `Date.parse` en anglais et renvoie `null` sinon (l'organisateur non éligible voit alors un message, il ne peut pas tricher par ce biais).
- Le nombre d'avis à exiger pour organiser = avis vendeur + avis acheteur (un collectionneur qui n'a jamais vendu a 0 avis vendeur).
- Fixtures : construites à la main à partir de cette structure (`extension/test/fixtures/`), sans recopier le HTML réel, qui contient l'adresse de livraison.

## Reste à faire par LM
1. Passer la langue du compte Discogs en allemand quelques minutes, ouvrir le panier, et vérifier que le panneau Wenyl (une fois codé) s'affiche ; ou me laisser le faire avec ton accord explicite.
2. Mettre une annonce d'un vendeur hors UE dans le panier et noter si la TVA apparaît avant le paiement.
