# Supabase — mise en place

À refaire pour chaque projet (`wenyl-test`, puis `wenyl-beta`).

1. **E-mails par Resend** — Authentication → Emails → SMTP Settings → activer *Custom SMTP* :
   hôte `smtp.resend.com`, port `465`, utilisateur `resend`, mot de passe = clé API Resend,
   expéditeur = la même adresse que le secret `EMAIL_FROM` (domaine vérifié chez Resend).
2. **Templates Wenyl (code + bienvenue)** — `npm run emails` génère `supabase/templates/`. Dans Authentication → Emails → Templates,
   coller `confirm-signup.html` (+ sujet `confirm-signup.subject.txt`) dans *Confirm signup* (e-mail de bienvenue, 1re connexion)
   et `magic-link.html` (+ sujet) dans *Magic Link*. Les 4 langues sont dans chaque template, choisies par `lang`
   transmis à l'inscription. Aperçu de tous les e-mails : `docs/emails-preview.html`.
   **Lien de connexion** : Authentication → URL Configuration → Redirect URLs, ajouter `<WEB_URL>/auth`
   (ex. `https://wenyl-web.vercel.app/auth`). Sinon Supabase renvoie le lien vers la Site URL et l'extension ne reçoit pas la session.
3. **Schéma** — SQL Editor : exécuter `migrations/0001_init.sql`, puis `0002_location_text.sql`, `0004_grants.sql`, `0005_close_order_alias.sql`, `0006_notify_webhooks.sql`, `0007_postcode_from_location.sql`, `0008_organiser_90.sql`, `0009_test_accounts.sql`, `0010_station.sql` à `0016_journey_boost.sql` dans l'ordre
   (`0003_notify.sql` ne contient que la note sur les webhooks). Charger les codes postaux :
   `node scripts/load-postcodes.mjs`.
4. **Tests** — SQL Editor : `tests/0001_rls.sql` doit finir par `ALL RLS CHECKS PASSED`, puis `tests/0002_records.sql`
   par `ALL RECORD CHECKS PASSED`, puis `tests/0003_deadline.sql` par `ALL DEADLINE CHECKS PASSED` et `tests/0004_boost.sql` par `ALL BOOST CHECKS PASSED` (tout est annulé par le `rollback` final).
5. **Fonction `notify`** —
   ```bash
   supabase secrets set RESEND_API_KEY=re_… WEB_URL=https://… EMAIL_FROM='Wenyl <orders@domaine-vérifié>' --project-ref <ref>
   supabase functions deploy notify --project-ref <ref>
   ```
   Sans `EMAIL_FROM`, la fonction n'envoie rien et l'écrit dans ses logs.
6. **Webhooks** — rien à faire dans l'interface : la migration `0006_notify_webhooks.sql` crée les triggers
   (pg_net) et un secret aléatoire dans Vault. Remplacer l'URL du projet dans `notify_webhook()` pour un autre projet,
   et déployer `notify` avec `--no-verify-jwt` (la fonction vérifie elle-même ce secret).

## Comptes de test (projet test uniquement)
Un compte Discogs récent ne peut pas participer (3 mois minimum). Pour tester avec un compte neuf :
`insert into test_accounts (discogs_username, note) values ('<pseudo>', 'test');` — table à laisser vide en beta.

## Clôture automatique
`0015` planifie `wenyl-auto-close` (pg_cron, toutes les 10 min). Vérifier : `select jobname, schedule from cron.job;`
et, après un passage, `select status, return_message from cron.job_run_details order by start_time desc limit 3;`.
