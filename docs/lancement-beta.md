# Lancement de la beta — checklist

Beta privée, non répertoriée, gratuite, Paris d'abord, 5 à 10 organisateurs recrutés à la main.

## Fait (0.7.0)
- [x] QR de remise : la page de la commande du participant affiche un QR (lien `/o/CODE?h=participation.code`) ; l'organisateur le scanne avec l'appareil photo, la page s'ouvre sur « Remettre les disques à X ? » → Confirmer. Le code à 4 chiffres reste en secours.
- [x] Avis : « Un avis ? Un bug ? » dans la popup de l'extension (envoie aussi la version et la page Discogs) et carte « Comment ça s'est passé ? » en fin de commande sur le site. RPC `send_feedback`, 20 par jour et par compte.
- [x] Tableau de suivi : `/admin` (comptes de la table `admins`) — comptes, commandes par statut et par semaine, membres par commande, port économisé, avis, 30 dernières commandes.
- [x] Conditions d'utilisation et mentions légales : `/terms/`, liées depuis le pied de page.
- [x] `npm run pack` → `wenyl-extension.zip` pour le Chrome Web Store.

## À faire par LM (comptes, paiements, DNS)
1. Supabase : appliquer `0017_beta_ops.sql`, lancer `supabase/tests/0005_beta_ops.sql`, puis se déclarer admin :
   `insert into admins select id from auth.users where email = '<ton email>';`
2. Production : décider si la beta tourne sur wenyl-test (plus rapide) ou sur un nouveau projet (propre). Si nouveau projet : migrations 0001→0017, `notify` déployé, secrets `EMAIL_FROM` / `RESEND_API_KEY`, webhooks 0006, pg_cron, puis changer `extension/lib/config.js` et `web/config.js`.
3. Nettoyage : révoquer la clé service_role de test (Settings → API), `delete from test_accounts;`.
4. Domaine : wenyl.app sur Vercel (DNS chez Hostinger), puis domaine d'envoi Resend.
5. Chrome Web Store : compte développeur (5 $), `npm run pack`, envoyer le zip, fiche depuis `store/listing.md`, visibilité **Non répertoriée**, lien de confidentialité `/privacy/`.
6. Envoyer `docs/beta-testeurs.md` (avec le lien du Store) aux premiers organisateurs.

## Suivi pendant la beta
- `/admin` une fois par jour : avis, commandes bloquées (clôturées sans montants, arrivées sans remise).
- Signal de casse Discogs : avis « bouton absent » ou panier non lu → corriger `extension/lib/discogs-dom.js`.
