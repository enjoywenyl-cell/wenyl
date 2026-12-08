# Wenyl (nom proposé) — spec de la beta

Nom : wenyl.com est pris (enregistré en 2024) ; wenyl.app et wenyl.fr sont libres au 30/11/2026. Dépôt de marque non vérifié.

Date : 30/11/2026 · Statut : à relire par LM avant le plan d'implémentation

## 1. Ce que c'est

Une extension Chrome et une page web qui permettent à des acheteurs Discogs d'une même ville de partager les frais de port d'une commande chez un vendeur.

Un seul objet : la **commande ouverte**. Un acheteur (l'organisateur) annonce qu'il va commander chez un vendeur et indique où il remettra les disques. Il clôture quand il veut. Les acheteurs proches sont prévenus, voient quels disques de leur liste de souhaits ce vendeur possède, et font ajouter les leurs. L'organisateur passe une seule commande sur Discogs et remet les disques en main propre.

La plateforme met en relation. Elle ne touche ni aux colis ni à l'argent des disques.

## 2. Vérifié sur Discogs le 30/11/2026

Constaté dans un navigateur connecté à un compte Discogs réel :

- `/seller/<vendeur>/mywants` existe. Page rendue côté serveur, 25 lignes par page. Chaque ligne donne : titre, état du disque, état de la pochette, prix, port vers le pays de l'acheteur, total, note et nombre d'avis du vendeur, nombre d'autres disques voulus chez lui.
- Sélecteurs lus ce jour : `tr.shortcut_navigable`, `td.item_description`, `td.item_price`, `td.seller_info`, `a[href*="/sell/item/"]`, attribut `data-release-id`.
- `/shop/mywants/` est la nouvelle page (React). Elle appelle un point d'accès interne `/api/shop-page-api/sell_item` qui renvoie les mêmes informations en JSON (`mediaCondition`, `sleeveCondition`, `price`, `shipping.buyerShippingPrice`, `seller.rating`, `inCart`). Non documenté, donc à ne pas utiliser en premier choix.
- Le panier (`/sell/cart/`) contient un tableau `table.order_list_table` par vendeur, avec la ligne de port.
- Les deux parcours de paiement coexistent : « Place order and pay now » (ancien) et « Go to Checkout » (nouveau, paiement immédiat, sans fusion de commandes). Le produit part du panier, donc il fonctionne avec les deux.
- Le bouton « Add to Cart » est un simple lien, `/sell/cart/?add=<identifiant de l'annonce>`. L'extension de l'organisateur peut donc l'appeler elle-même.

Non vérifié (voir § 11) : ajout réel au panier par ce lien, port recalculé après ajout, lecture en arrière-plan par l'extension.

## 3. Parcours

### Organisateur

1. Dans son panier, sous le bloc d'un vendeur, l'extension affiche le port et un bouton « Ouvrir ma commande ».
2. Il confirme le lieu de remise (repris de son profil, modifiable), ses créneaux et, s'il veut, une date de clôture indicative. Ni durée minimale ni nombre de places. Ses moyens de paiement sont repris de son profil.
3. Il reçoit un lien à partager (`/o/<code>`). Les inscrits de sa zone sont prévenus.
4. Il accepte ou refuse chaque demande. À l'acceptation, son extension ajoute les disques du participant à son panier Discogs et relit le port recalculé. Tous voient une estimation de leur part et la jauge de livraison offerte.
5. Il clôture quand il le décide (bouton « Clôturer »). Après 7 jours sans clôture, il reçoit un rappel, car un disque peut être vendu entre-temps. À la clôture, l'extension relit le port réel du panier et calcule la part de chacun. Chaque participant paie son total en une fois par le moyen choisi, hors de l'outil. L'organisateur confirme chaque paiement d'un clic sur « Reçu », puis commande sur Discogs et saisit le numéro de commande.
6. À l'arrivée du colis, il clique « Colis arrivé ». Les participants reçoivent ses créneaux.
7. À la remise, il saisit le code à 4 chiffres du participant. Aucun argent n'est échangé.

### Participant

1. Il reçoit l'alerte : disques de sa liste de souhaits chez ce vendeur, état, prix, port s'il commandait seul, part estimée du port partagé, économie.
2. Il coche ses disques et clique « Rejoindre ». Le pseudo de l'organisateur lui est alors révélé.
3. À l'acceptation, il accède au lien du groupe de discussion de la commande et voit l'estimation de sa part, qui baisse à chaque arrivée.
4. La première fois qu'il rejoint cet organisateur, il lui écrit sur la messagerie Discogs et attend sa réponse avant de payer : cela prouve que l'organisateur contrôle bien ce compte.
5. À la clôture, la page lui affiche son total exact (disques, part de port, taxes) et les moyens de paiement de l'organisateur, avec un bouton pour copier chaque identifiant. Il paie en une fois dans le délai de paiement, suit les étapes, puis récupère ses disques contre son code.

On peut rejoindre depuis la page web sans installer l'extension. Dans ce cas, pas d'alerte détaillée : on colle les liens des annonces.

## 4. Règles

### Argent

- **Un seul paiement, juste après la clôture et avant la commande** : le participant paie ses disques, sa part du port et les taxes à l'import qui s'appliquent. La remise se fait sans argent.
- **Part du port** : port réel du panier à la clôture × ses disques ÷ nombre total de disques, organisateur compris. Exemple : port de 42 € pour 6 disques, l'organisateur (3 disques) paie 21 €, un participant à 2 disques 14 €, un à 1 disque 7 €. Même prix par disque pour tous.
- **Pendant l'ouverture**, chacun voit une estimation calculée de la même façon sur le port actuel du panier.
- **Livraison offerte** : quand le vendeur a un seuil, la page affiche ce qu'il manque pour l'atteindre. Au-delà, la part de port de chacun est nulle.
- **Retrait** : un participant peut se retirer gratuitement à tout moment avant la clôture. Ses disques sortent du panier de l'organisateur.
- **Délai de paiement** : 6 h après la clôture. Un participant qui n'a pas payé est retiré, ses disques sortent du panier et les parts des autres sont recalculées avant la commande.
- **Taxes** : estimées au taux du pays de l'organisateur et incluses dans le montant. Écart à la commande réelle supporté par l'organisateur jusqu'à 2 €, partagé au prorata au-delà.
- L'organisateur n'avance rien : il ne commande qu'une fois tout payé.

### Protection de l'organisateur

- Il ne commande que les disques déjà payés, port compris.
- Disque non retiré 30 jours après « Colis arrivé » : il le garde ou le revend.
- Le code de remise prouve qu'il a remis.

### Protection du participant

- Seuls peuvent organiser les comptes Discogs d'au moins 1 an, 10 évaluations et 90 %.
- Plafond de 60 € par participant, port compris, pour les 3 premières commandes d'un organisateur.
- Chaque étape est horodatée sur la page de groupe (paiement reçu, numéro de commande, colis arrivé).
- Si la remise en main propre bloque : envoi postal suivi aux frais du participant, le numéro de suivi vaut remise.
- Risque non couvert : un organisateur bien noté garde les disques. Couverture possible plus tard par garantie sur carte (hors périmètre).

### Cas particuliers

- Disque vendu entre-temps (a priori, un disque dans un panier n'est pas réservé) ou annulé par le vendeur : l'extension le signale et l'organisateur rembourse ce disque et la part de port qui lui correspond, sans délai.
- Organisateur qui annule avant de commander : il rembourse tout. Le nombre d'annulations est visible sur son profil.
- Colis perdu, abîmé, ou disque non conforme : l'organisateur ouvre le litige auprès du vendeur (il est l'acheteur) et répartit ce qu'il obtient.
- Vendeur hors UE et marchandise au-delà de 150 € : la TVA n'est plus prélevée à la commande mais à la livraison, avec des frais de dossier du transporteur. L'extension avertit l'organisateur à l'approche du seuil. Règle à confirmer (§ 11).
- Signalement : un bouton. LM peut suspendre un compte. Aucun arbitrage.

## 5. Paramètres réglables

| Paramètre | Valeur de départ |
|---|---|
| Rayon de récupération | choisi par chaque utilisateur, de 1 à 50 km (10 km par défaut) |
| Rappel à l'organisateur sans clôture | 7 jours |
| Délai de paiement après la clôture | 6 h |
| Écart de taxes absorbé par l'organisateur | 2 € |
| Plafond participant (3 premières commandes) | 60 € |
| Seuils organisateur | 1 an, 10 évaluations, 90 % |
| Délai de retrait | 30 jours |
| Participation offerte | 1 par compte Discogs (la première) |
| Prix du pass | 10 € pour 12 mois |

## 6. Écrans

Maquette : artifact « Maquette Wenyl ».

1. **Panier Discogs** (extension) : bandeau sous chaque vendeur, formulaire d'ouverture.
2. **Pages d'un vendeur** (extension) : bandeau « Commande ouverte près de chez toi » quand il y en a une.
3. **Alerte** (extension) : panneau détaillé sur Discogs, notification du navigateur, email générique avec lien.
4. **Page de groupe** (web, mobile) : quatre étapes, jauge de livraison offerte, montants, lien du groupe de discussion, messages automatiques (« il manque 18 € pour la livraison offerte », « colis arrivé »), code de remise.
5. **Fenêtre de l'extension** : ma zone, mes commandes, économies de l'année, pass.
6. **Page de ville** (web, publique, sans extension) : `/<ville>` liste les commandes ouvertes (pays et nom du vendeur, quartier, distance, ancienneté de la commande, montant manquant pour la livraison offerte). Pseudo de l'organisateur masqué. Sert de lien à partager et de page trouvable par les moteurs de recherche. Environ une soirée.

Direction visuelle : utilitaire. L'interface s'efface derrière l'information : fond neutre, une seule couleur d'accent pour les actions, vert pour les économies, montants en gros et alignés, composants compacts et réguliers. Ce que l'extension ajoute à Discogs est un panneau bordé de la couleur d'accent, marqué « Wenyl », pour qu'on le distingue de la page sans qu'il crie. Police Inter, chiffres tabulaires.

### Déclencher l'adhésion (alerte)

Règles appliquées à l'alerte et à la page de commande, sans procédé trompeur. Rédaction : libellés et chiffres, pas de phrases (« 0 € maintenant · Retrait libre », « Port offert à 18 € près »).

- **L'économie d'abord** : titre « Économise ≈ 13 € de port », calculé, en vert. Le port seul est barré à côté de la part partagée.
- **Moins d'effort** : les disques de la liste sont précochés ; un seul bouton principal, qui porte le bénéfice (« Rejoindre et économiser 13 € »).
- **Risque levé au moment du clic** : « Rien à payer maintenant, retrait gratuit jusqu'à la clôture », écrit sous le bouton.
- **Preuve sociale réelle** : nombre de participants déjà inscrits et leur quartier, organisateur vérifié avec son nombre de remises.
- **Objectif commun** : jauge de livraison offerte, et suggestion du disque de la liste qui ferait franchir le seuil (« Ajoute Crush (22 €) : le port devient gratuit pour tout le groupe »).
- **Urgence seulement si elle est vraie** : « dernier exemplaire en vente » quand Discogs n'en liste qu'un, date de clôture seulement si l'organisateur l'a fixée. Jamais de compte à rebours inventé.
- **Sortie respectueuse** : lien « Plus tard », et possibilité de masquer un vendeur.
- **À mesurer en beta** : taux de clic sur « Rejoindre » par alerte affichée, et taux d'adhésion après la suggestion de livraison offerte.

## 7. Données (Supabase)

- `profiles` : pseudo Discogs, ancienneté, note et nombre d'avis déclarés par l'extension, pays, code postal, coordonnées arrondies au kilomètre, rayon de récupération, email, téléphone, moyens de paiement (liste de {type : wero, revolut ou paypal ; identifiant ; préféré}), langue, `pass_until`.
- `open_orders` : organisateur, vendeur, pays du vendeur, zone, quartier de remise (public), détails de remise et lien du groupe de discussion (visibles des participants acceptés), date de clôture indicative facultative, seuil de livraison offerte du vendeur, point de remise (coordonnées arrondies), `closed_at`, statut, numéro de commande Discogs, port, taxes, devise, code du lien.
- `participations` : commande, participant, statut, disques choisis (identifiant d'annonce, titre, états, prix), part de port calculée à la clôture, taxes estimées, montant dû, code de remise, horodatages.
- `reports` : auteur, cible, commande, texte.

Statuts d'une commande : ouverte → close → commandée → arrivée → terminée (ou annulée).
Statuts d'une participation : demandée → acceptée → payée → remise (ou remboursée, annulée, non retirée).

Accès : l'email n'est jamais exposé. Le pseudo de l'organisateur n'est lisible qu'après une demande d'inscription.

La liste de souhaits ne quitte pas le navigateur. Le serveur ne reçoit que les disques qu'un participant choisit.

## 8. Technique

| Brique | Choix |
|---|---|
| Extension | Chrome, Manifest V3. Scripts de contenu sur panier, pages vendeur et liste de souhaits. Permissions : discogs.com, stockage, alarmes, notifications. |
| Lecture de Discogs | Un seul fichier (`discogs-dom.js`) contient tous les sélecteurs. Si une lecture échoue, l'alerte redevient un lien et un compteur d'échecs remonte au serveur. |
| Alerte détaillée | L'extension demande `/seller/<vendeur>/mywants` avec la session de l'utilisateur et lit les lignes. |
| Ajout au panier | À l'acceptation d'un participant, l'extension de l'organisateur appelle le lien d'ajout de chaque annonce, puis relit le port du panier. En cas d'échec, elle le signale et l'ajout se fait à la main. |
| Identité | Pseudo lu dans la page Discogs de l'utilisateur connecté. Pas d'API Discogs. |
| Serveur | Supabase : comptes par lien magique, tables, fonctions pour les emails et la confirmation de paiement. |
| Page de groupe | Site statique sur Vercel. |
| Emails | Resend : nouvelle commande dans la zone (un par jour au plus), demande, acceptation, colis arrivé, rappels à 7 et 25 jours. |
| Localisation | Fenêtre au premier lancement : « Utiliser ma position » (géolocalisation du navigateur, avec son autorisation) ou pays + code postal, converti en coordonnées par une table libre de codes postaux (GeoNames, 4 pays au départ). Coordonnées arrondies au kilomètre avant envoi. Curseur de rayon. Modifiable à tout moment dans le profil. |
| Profil | Téléphone et moyens de paiement (Wero, Revolut, PayPal) avec un préféré. Visibles seulement des membres acceptés d'une commande commune, jamais sur les pages publiques. |
| Recherche par distance | Extension PostGIS de Supabase : une commande est proposée à un utilisateur si la distance entre son point et le lieu de remise est inférieure à son rayon. |
| Pass | Lien de paiement hébergé par un revendeur légal (Stripe Managed Payments si ouvert aux sociétés françaises, sinon Paddle). La confirmation écrit `pass_until`. |

Simplifications assumées, à marquer `ponytail:` dans le code :

- Identité lue dans la page : falsifiable par un utilisateur technique. Parade actuelle : échange sur la messagerie Discogs avant paiement. Évolution : connexion OAuth Discogs, après accord écrit de Discogs.
- Ajout au panier fait dans le Chrome de l'organisateur : s'il accepte depuis son téléphone, l'ajout attend qu'il rouvre Chrome. Le calcul de clôture exige aussi Chrome ouvert : sinon il se fait à sa prochaine ouverture, et les participants en sont prévenus.
- Note et ancienneté déclarées par l'extension de l'organisateur, vérifiables par le participant sur le profil Discogs une fois le pseudo révélé.

Tests : la complétude des traductions (§ 9 bis), et un fichier par logique pure, soit le partage (part de port au prorata à la clôture, livraison offerte, taxes, retrait d'un non-payeur), le quota de mutualisations offertes, et la lecture d'une page enregistrée.

## 9. Modèle économique

- Beta : tout est gratuit, la règle future est affichée dès le premier jour.
- Ensuite : organiser reste gratuit. La première participation est gratuite, puis pass à 10 € pour 12 mois, payé une fois, sans reconduction.
- **Le pass est proposé au moment du gain, jamais en amont** : au clic sur « Rejoindre » dès la 2e participation, dans le même écran, avec deux blocs : le gain déjà fait (« 2 commandes : −27 € ») et le gain à venir (« Au même rythme : ≈ −160 € par an », calculé sur l'historique de l'utilisateur et marqué comme estimation ; « 14 commandes ouvertes chez des vendeurs de ta liste, à portée, ces 30 derniers jours »). Aucune page de tarifs à visiter avant. Pas de règle selon le montant économisé : la garantie couvre les cas où le pass ne serait pas rentabilisé.
### Décision du 08/12/2026 : prix, tests de prix, devises
- Lancement à **10 € pour 12 mois**, exigé à partir de la 2e participation (la 1re est gratuite). Organiser reste toujours gratuit.
- **Tests de prix par vagues**, pas d'A/B : un seul prix actif à la fois pour tout le monde (ex. un trimestre à 10 €, puis un trimestre à 15 €). Le prix vit dans une table `pass_prices` (prix, devise, début, fin), jamais en dur ; chaque pass vendu garde le prix payé. On compare les vagues sur la conversion, en regard de l'économie moyenne réalisée sur une première commande réussie.
- **Devises** : le prix est affiché et encaissé dans la monnaie locale de l'acheteur par le revendeur (Paddle : prix localisés ; Stripe : Adaptive Pricing), avec prix ronds fixés par devise pour EUR, GBP, USD au besoin. Les économies restent comptées dans la devise de chaque commande ; le cumul annuel les convertit au taux du jour (BCE) seulement pour l'affichage et la garantie.
- **Garantie** : pass remboursé si l'utilisateur a économisé moins de 10 € sur ses 12 mois (calculé par Wenyl, remboursement en un clic). Coût borné : au pire le prix du pass.
- **Compteur visible** : « Économisé avec Wenyl en 2026 : 31 € » dans la fenêtre de l'extension et sous le bouton de paiement.
- **Quota rattaché au compte Discogs, pas au navigateur** : la participation gratuite et le pass sont comptés côté serveur sur le pseudo Discogs. Changer de profil Chrome, d'ordinateur ou réinstaller ne remet rien à zéro. Un même email ou un même téléphone ne peut pas être rattaché à plusieurs pseudos.
- **Contre les comptes jetables** : pour rejoindre, le compte Discogs doit avoir au moins 3 mois (lu sur le profil public). Créer un nouveau compte Discogs pour récupérer une participation n'est donc pas immédiat.
- Risque résiduel accepté : un utilisateur technique peut falsifier le pseudo lu dans la page (voir § 8). L'enjeu est de 10 € par an ; la connexion OAuth Discogs, si Discogs l'autorise, le fermerait.
- Alertes, suivi, organisation et page de groupe restent gratuits.
- **Encaissement** : un revendeur légal (« merchant of record »), Paddle de préférence, sinon Stripe Managed Payments s'il est ouvert aux vendeurs français. Il vend le pass en son nom, encaisse la carte, collecte et reverse la TVA de chaque pays, gère les remboursements et les litiges carte. Wenyl ne stocke aucune donnée de carte.
- **Parcours de paiement** : bouton « Rejoindre + pass » → fenêtre de paiement hébergée du revendeur (carte, Apple Pay, Google Pay, PayPal) → le revendeur prévient le serveur Wenyl (webhook signé) → `pass_until` = date + 12 mois → la participation est enregistrée. Si le paiement échoue, la participation n'est pas enregistrée.
- **Reversement** : le revendeur vire le net (prix moins sa commission et la TVA) sur le compte bancaire professionnel de LM, une ou plusieurs fois par mois selon ses règles.
- **Côté LM** : une structure pour facturer (micro-entreprise ou société dédiée, à trancher avec son comptable), un compte bancaire à son nom, et un dossier accepté par le revendeur (site en ligne, conditions de vente, politique de remboursement, mentions légales). Le revendeur émet les factures aux clients ; LM n'émet qu'une facture par période au revendeur, ou un relevé selon le revendeur.
- Net estimé par pass : environ 7,30 € (TVA et frais du revendeur déduits), moins les remboursements de garantie.

## 9 bis. Langues et monnaies

- **Anglais par défaut**, traductions allemand, espagnol et français dès la beta.
- **Extension** : mécanisme natif de Chrome (`_locales/<langue>/messages.json`, `chrome.i18n`). Chrome choisit la langue du navigateur ; la fiche du Chrome Web Store est aussi traduite dans ces quatre langues.
- **Page de groupe, page de ville, emails** : un fichier de textes par langue (`en.json`, `de.json`, `es.json`, `fr.json`). Langue choisie par l'utilisateur dans son profil, sinon langue du navigateur. Les emails partent dans la langue du destinataire.
- **Aucun texte en dur** dans le code : toute phrase passe par une clé. Un test échoue si une clé existe en anglais et manque dans une autre langue.
- **Montants, dates et heures** formatés par l'API standard du navigateur (`Intl.NumberFormat`, `Intl.DateTimeFormat`) selon la langue et le fuseau de l'utilisateur. Chaque commande garde la devise du panier de l'organisateur ; les participants la voient dans cette devise.
- **Lecture de Discogs indépendante de la langue** : Discogs traduit ses pages. Les sélecteurs s'appuient sur les classes et attributs (`tr.shortcut_navigable`, `data-release-id`), jamais sur un texte visible comme « Add to Cart ». Les états de disque sont lus par leur abréviation (NM, VG+…), identique dans toutes les langues. À vérifier au lot 0 avec un compte Discogs réglé en allemand.
- **Pages de ville** : une URL par ville et par langue (`/en/berlin`, `/de/berlin`), pour être trouvées par les moteurs de recherche locaux.
- **Moyens de paiement entre utilisateurs** : champ libre (Wero, PayPal, Revolut, Bizum en Espagne…), pas de liste figée par pays.
- **Conditions d'utilisation et charte** : rédigées en anglais, traduites ; la version anglaise fait foi.
- Traductions de départ faites par Claude, relues par un locuteur natif par langue avant l'ouverture publique.

## 9 ter. Beta testable

- **Testeurs** : LM et une dizaine de collectionneurs de son entourage, dans une ou deux villes.
- **Distribution** : publication sur le Chrome Web Store en visibilité « non répertoriée » (installable par lien, invisible dans la recherche). Mises à jour automatiques chez les testeurs. Avant ça, chargement en mode développeur pour LM.
- **Accès** : inscription sur liste d'invitation (email). Pas de pass, tout est gratuit.
- **Deux environnements Supabase** : un projet de test et un projet de beta, pour pouvoir casser l'un sans gêner les testeurs.
- **Commandes de démonstration** : un script crée une commande ouverte fictive près de l'utilisateur, avec un vendeur réel de sa liste de souhaits, pour tester l'alerte sans attendre une vraie commande. Les commandes de démonstration sont marquées comme telles et n'envoient rien aux autres.
- **Retour des testeurs** : un bouton « Signaler un problème » dans la fenêtre de l'extension, qui joint la version, la langue et la page Discogs en cours (sans données personnelles).
- **Journal des échecs de lecture** de Discogs remonté au serveur, avec la page et la langue concernées.

## 10. Hors périmètre

Messagerie interne (remplacée par un lien de groupe WhatsApp, Signal ou Discord fourni par l'organisateur), paiement des disques par la plateforme, séquestre, arbitrage des litiges, application mobile, API Discogs, comparaison « ce disque existe aussi chez un vendeur avec commande ouverte » (deuxième version), Firefox.

## 11. À valider avant de coder

1. Ajout automatique au panier par le lien d'ajout, puis lecture du port recalculé.
2. Lecture de `/seller/<vendeur>/mywants` par l'extension en arrière-plan (cookies de session). Repli : lecture quand un onglet Discogs est ouvert.
3. Lecture du panier avec l'ancien et le nouveau parcours de paiement.
4. Champs visibles sur un profil public Discogs (ancienneté, évaluations).
5. Lecture du seuil de livraison offerte d'un vendeur, dans le panier ou dans les données de l'annonce.
5 bis. Lecture des pages panier et liste de souhaits avec un compte Discogs réglé en allemand, espagnol et français.
6. Règle de TVA à l'import de Discogs et seuil de 150 €.
7. Revendeur légal ouvert à une société française pour un paiement unique de 10 €.
8. Relecture juridique des conditions d'utilisation avant l'ouverture au public.

## 12. Mesures de la beta

- Part des commandes ouvertes qui trouvent au moins un participant (objectif : une sur deux).
- Nouveaux inscrits par commande ouverte (au-dessus de 1, la croissance s'entretient).
- Part des remises confirmées par code.
- Échecs de lecture des pages Discogs.

## 13. Lots

| Lot | Contenu | Durée estimée |
|---|---|---|
| 0 | Validations du § 11, points 1 à 5 bis | 1 soirée |
| 1 | Bouton dans le panier, page de groupe, inscription, ajout automatique au panier, étapes, code, emails, socle de traduction (anglais d'abord), environnements test et beta | 2 à 3 week-ends |
| 2 | Alerte détaillée sur la liste de souhaits, bandeau vendeur, notification, page de ville, commandes de démonstration, traductions allemand, espagnol et français, publication non répertoriée sur le Chrome Web Store | 2 week-ends |
| 3 | Pass, quota, compteur d'économies | 1 week-end, après la beta |

Avant le lot 1, un test à la main reste possible : poster une commande ouverte dans un groupe de collectionneurs et suivre les participants dans un tableur.
