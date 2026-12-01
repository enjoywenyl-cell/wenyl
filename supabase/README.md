# Supabase — mise en place

À refaire pour chaque projet (`wenyl-test`, puis `wenyl-beta`).

1. **E-mails par Resend** — Authentication → Emails → SMTP Settings → activer *Custom SMTP* :
   hôte `smtp.resend.com`, port `465`, utilisateur `resend`, mot de passe = clé API Resend,
   expéditeur = la même adresse que le secret `EMAIL_FROM` (domaine vérifié chez Resend).
2. **Code à 6 chiffres** — Authentication → Emails → Templates : dans *Magic Link* et *Confirm signup*,
   ajouter `{{ .Token }}` au corps du message (l'extension et la page web demandent ce code, pas le lien).
3. **Schéma** — SQL Editor : exécuter `migrations/0001_init.sql`, puis `0002_location_text.sql`, `0004_grants.sql`, `0005_close_order_alias.sql`, `0006_notify_webhooks.sql`, `0007_postcode_from_location.sql`, `0008_organiser_90.sql`, `0009_test_accounts.sql`
   (`0003_notify.sql` ne contient que la note sur les webhooks). Charger les codes postaux :
   `node scripts/load-postcodes.mjs`.
4. **Test RLS** — exécuter `tests/0001_rls.sql` dans le SQL Editor : il doit finir par
   `ALL RLS CHECKS PASSED` (tout est annulé par le `rollback` final).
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
