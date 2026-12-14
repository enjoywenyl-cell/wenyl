-- Tableau de suivi : séries par jour (inscriptions, paiements) et total payé entre membres (14/12/2026).
create or replace function admin_stats() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from admins where user_id = auth.uid()) then raise exception 'not_allowed'; end if;
  return jsonb_build_object(
    'users', (select jsonb_build_object(
      'total', count(*),
      'discogs', count(discogs_username),
      'located', count(location),
      'new7', count(*) filter (where created_at > now() - interval '7 days')) from profiles),
    'orders', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from open_orders group by status) s),
    -- Inscriptions et paiements par jour (90 j, jours vides inclus) ; paiement = part marquée payée par l'organisateur.
    'days', (select jsonb_agg(jsonb_build_object('d', to_char(d, 'YYYY-MM-DD'),
        'signups', (select count(*) from profiles where created_at >= d and created_at < d + interval '1 day'),
        'payments', (select count(*) from participations where not is_organiser and paid_at >= d and paid_at < d + interval '1 day')) order by d)
      from generate_series(date_trunc('day', now()) - interval '89 days', date_trunc('day', now()), interval '1 day') d),
    'users_before', (select count(*) from profiles where created_at < date_trunc('day', now()) - interval '89 days'),
    'payments', (select jsonb_build_object('count', count(*),
        'amounts', (select coalesce(jsonb_object_agg(currency, cents), '{}') from (
          select o.currency, sum(pa.due_cents) cents from participations pa join open_orders o on o.id = pa.order_id
          where not pa.is_organiser and pa.paid_at is not null group by o.currency) a))
      from participations where not is_organiser and paid_at is not null),
    'orders7', (select count(*) from open_orders where created_at > now() - interval '7 days'),
    'members', (select coalesce(jsonb_object_agg(status, n), '{}')
                from (select status, count(*) n from participations where not is_organiser group by status) s),
    -- Commandes passées (au-delà de la clôture) : combien de membres acceptés en moyenne.
    'avg_members', (select round(avg(n), 1) from (
      select count(*) filter (where pa.status in ('accepted', 'paid', 'handed', 'not_collected') and not pa.is_organiser) n
      from open_orders o join participations pa on pa.order_id = o.id
      where o.status in ('closed', 'ordered', 'arrived', 'done') group by o.id) s),
    'savings', (select coalesce(jsonb_object_agg(currency, cents), '{}') from (
      select o.currency, sum(pa.solo_ship_cents - pa.ship_cents) cents
      from participations pa join open_orders o on o.id = pa.order_id
      where pa.status in ('paid', 'handed') and pa.solo_ship_cents > pa.ship_cents group by o.currency) s),
    'weeks', (select coalesce(jsonb_agg(jsonb_build_object('week', w, 'orders', n) order by w), '[]') from (
      select to_char(date_trunc('week', created_at), 'YYYY-MM-DD') w, count(*) n
      from open_orders where created_at > now() - interval '8 weeks' group by 1) s),
    'recent', (select coalesce(jsonb_agg(r order by r.created_at desc), '[]') from (
      select o.code, o.seller, o.station, o.status, o.currency, o.created_at,
        (select discogs_username from profiles where id = o.organiser) organiser,
        (select count(*) from participations pa where pa.order_id = o.id and not pa.is_organiser
           and pa.status in ('requested', 'accepted', 'paid', 'handed')) members
      from open_orders o order by o.created_at desc limit 30) r),
    'feedback', (select coalesce(jsonb_agg(f order by f.created_at desc), '[]') from (
      select fb.created_at, fb.body, fb.context, p.discogs_username username, u.email
      from feedback fb left join profiles p on p.id = fb.author left join auth.users u on u.id = fb.author
      order by fb.created_at desc limit 100) f));
end $$;

notify pgrst, 'reload schema';
