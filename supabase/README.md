# Supabase — mise en place

À refaire pour chaque projet (`wenyl-test`, puis `wenyl-beta`).

1. **E-mails par Resend** — Authentication → Emails → SMTP Settings → activer *Custom SMTP* :
   hôte `smtp.resend.com`, port `465`, utilisateur `resend`, mot de passe = clé API Resend,
   expéditeur = la même adresse que le secret `EMAIL_FROM` (domaine vérifié chez Resend).
2. **Code à 6 chiffres** — Authentication → Emails → Templates : dans *Magic Link* et *Confirm signup*,
   ajouter `{{ .Token }}` au corps du message (l'extension et la page web demandent ce code, pas le lien).
3. **Schéma** — SQL Editor : exécuter `migrations/0001_init.sql`, puis `0002_location_text.sql`, `0004_grants.sql`, `0005_close_order_alias.sql`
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
6. **Webhooks** — Database → Webhooks, deux webhooks vers `POST https://<ref>.supabase.co/functions/v1/notify`,
   en-tête `Authorization: Bearer <clé service_role>` :
   - `notify_participations` : table `public.participations`, INSERT + UPDATE ;
   - `notify_orders` : table `public.open_orders`, UPDATE.
7. Si la passerelle refuse l'appel du webhook (401 avant la fonction, visible dans les logs),
   redéployer avec `supabase functions deploy notify --no-verify-jwt --project-ref <ref>` :
   la fonction vérifie elle-même l'en-tête.
