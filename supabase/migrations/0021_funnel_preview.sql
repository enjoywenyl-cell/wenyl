-- 0.7.3 (18/12/2026) : entonnoir anonyme d'installation et aperçu des commandes ouvertes avant inscription.

-- Une ligne par installation et par étape franchie ; install_id = identifiant aléatoire tiré par l'extension, sans lien avec le compte.
-- ponytail: écriture anonyme ouverte (anon), un tiers peut gonfler les chiffres ; signer les appels si ça arrive.
create table if not exists funnel (
  install_id uuid not null,
  step text not null check (step in ('install', 'popup', 'email', 'verified', 'profile')),
  at timestamptz not null default now(),
  primary key (install_id, step));
alter table funnel enable row level security;

create or replace function track_step(p_install uuid, p_step text) returns void
language sql security definer set search_path = public as $$
  insert into funnel (install_id, step) values (p_install, p_step) on conflict do nothing $$;
revoke all on function track_step(uuid, text) from public;
grant execute on function track_step(uuid, text) to anon, authenticated;

-- Commandes ouvertes à 25 km d'un point, sans compte : vendeur, station, échéance, participants. Ni code, ni organisateur.
create or replace function orders_preview(p_lat float8, p_lng float8) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(x order by (x->>'km')::numeric), '[]') from (
    select jsonb_build_object('seller', o.seller, 'station', o.station, 'lines', o.lines, 'closes_at', o.closes_at,
      'km', round((st_distance(o.location, p.g) / 1000)::numeric, 1),
      'members', (select count(*) from participations pa where pa.order_id = o.id and pa.status in ('accepted', 'paid', 'handed'))) x
    from open_orders o, (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g) p
    where o.status = 'open' and st_dwithin(o.location, p.g, 25000)
    limit 20) s $$;
revoke all on function orders_preview(float8, float8) from public;
grant execute on function orders_preview(float8, float8) to anon, authenticated;

-- Tableau de suivi : installations par étape sur la période.
create or replace function admin_funnel(p_days int default 30) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from admins where user_id = auth.uid()) then raise exception 'not_allowed'; end if;
  return (select coalesce(jsonb_object_agg(step, n), '{}') from (
    select step, count(*) n from funnel where at > now() - make_interval(days => p_days) group by step) s);
end $$;
revoke all on function admin_funnel(int) from public, anon;
grant execute on function admin_funnel(int) to authenticated;

notify pgrst, 'reload schema';
