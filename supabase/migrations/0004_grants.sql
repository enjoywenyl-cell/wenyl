-- Les projets Supabase récents n'accordent plus de droits par défaut sur les tables de public.
-- Lecture de son propre profil (RLS own_profile_read) : extension et page web.
grant select on profiles to authenticated;
-- Edge Function notify et scripts/load-postcodes.mjs (clé service_role, qui contourne la RLS).
grant select, insert, update, delete on all tables in schema public to service_role;
