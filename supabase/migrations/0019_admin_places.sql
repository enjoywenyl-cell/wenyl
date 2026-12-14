-- Tableau de suivi : où sont les inscrits et les commandes (14/12/2026).
-- Inscrits regroupés par code postal (centre moyen, jamais un point individuel) ; commandes par station.
create or replace function admin_places() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from admins where user_id = auth.uid()) then raise exception 'not_allowed'; end if;
  return jsonb_build_object(
    'users', (select coalesce(jsonb_agg(u order by u.n desc), '[]') from (
      select country, postcode, count(*) n,
        round(avg(st_y(location::geometry))::numeric, 3) lat, round(avg(st_x(location::geometry))::numeric, 3) lng
      from profiles where location is not null group by country, postcode) u),
    'orders', (select coalesce(jsonb_agg(o order by o.n desc), '[]') from (
      select coalesce(station, postcode) place, count(*) n,
        count(*) filter (where status in ('open', 'closed', 'ordered', 'arrived')) active,
        round(avg(st_y(location::geometry))::numeric, 3) lat, round(avg(st_x(location::geometry))::numeric, 3) lng
      from open_orders where status <> 'cancelled' group by 1) o));
end $$;

revoke all on function admin_places() from public, anon;
grant execute on function admin_places() to authenticated;

notify pgrst, 'reload schema';
