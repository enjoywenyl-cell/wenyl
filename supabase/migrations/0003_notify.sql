-- Webhooks (créés dans l'interface Supabase, Database → Webhooks) :
--   notify_participations : public.participations, INSERT + UPDATE → POST /functions/v1/notify
--   notify_orders         : public.open_orders, UPDATE → POST /functions/v1/notify
-- En-tête : Authorization: Bearer <service_role key>
select 1;
