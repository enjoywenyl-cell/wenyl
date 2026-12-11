-- Parcours guidé et relance (spec 2026-12-11 parcours §4-5).
-- my_orders : toutes mes commandes en cours (organisateur ou participant), lues chaque minute par l'extension.
-- boosted_at : posé une fois quand une commande à 2 participants ou moins approche de la clôture.
alter table open_orders add column if not exists boosted_at timestamptz;

create or replace function my_orders() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(distinct o.code), '[]') from open_orders o
  left join participations pa on pa.order_id = o.id and pa.member = auth.uid()
  where (o.organiser = auth.uid() or pa.id is not null)
    -- Terminées ou annulées : gardées 7 jours, le temps de notifier la dernière étape.
    and (o.status not in ('done', 'cancelled') or coalesce(o.arrived_at, o.closed_at, o.created_at) > now() - interval '7 days')
$$;
revoke execute on function my_orders() from public, anon;
grant execute on function my_orders() to authenticated;

create or replace function order_view(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare o open_orders; me participations; is_org boolean; org profiles; res jsonb;
begin
  select * into o from open_orders where code = upper(p_code);
  if o.id is null then return null; end if;
  is_org := o.organiser = auth.uid();
  select * into me from participations where order_id = o.id and member = auth.uid();
  select * into org from profiles where id = o.organiser;
  res := jsonb_build_object(
    'id', o.id, 'code', o.code, 'seller', o.seller, 'status', o.status, 'currency', o.currency,
    'postcode', o.postcode, 'station', o.station, 'slots', o.slots, 'free_shipping_threshold_cents', o.free_shipping_threshold_cents,
    'shipping_cents', o.shipping_cents, 'tax_cents', o.tax_cents, 'discogs_order_id', o.discogs_order_id,
    'closed_at', o.closed_at, 'arrived_at', o.arrived_at, 'is_organiser', is_org,
    'closes_at', o.closes_at, 'postponed', o.postponed, 'dues_at', o.dues_at, 'lines', o.lines, 'tz', o.tz,
    'open_ship_cents', o.open_ship_cents, 'boosted_at', o.boosted_at,
    'organiser', jsonb_build_object(
      'since', org.discogs_since, 'rating', org.rating, 'rating_count', org.rating_count,
      'handovers', handovers_count(o.organiser),
      'username', case when is_org or me.id is not null then org.discogs_username end,
      'phone', case when is_org or me.status in ('accepted','paid','handed') then org.phone end,
      'payment_methods', case when is_org or me.status in ('accepted','paid','handed') then org.payment_methods end),
    'group_link', case when is_org or me.status in ('accepted','paid','handed') then o.group_link end,
    'handover_details', case when is_org or me.status in ('accepted','paid','handed') then o.handover_details end,
    'counts', (select jsonb_build_object('members', count(*), 'records', coalesce(sum(jsonb_array_length(confirmed_records(records))), 0),
                 'goods_cents', coalesce(sum((select sum((r->>'price_cents')::int) from jsonb_array_elements(confirmed_records(records)) r)), 0))
               from participations where order_id = o.id and status in ('accepted','paid','handed')),
    'me', case when me.id is null then null else jsonb_build_object(
      'id', me.id, 'status', me.status, 'records', me.records, 'ship_cents', me.ship_cents,
      'tax_cents', me.tax_cents, 'due_cents', me.due_cents, 'solo_ship_cents', me.solo_ship_cents,
      'code', (select code from handover_codes where participation_id = me.id and not me.is_organiser),
      'code_locked', (select attempts >= 5 from handover_codes where participation_id = me.id and not me.is_organiser)) end,
    'members', case when is_org then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', pa.id, 'username', p.discogs_username, 'status', pa.status, 'records', pa.records,
        'is_organiser', pa.is_organiser, 'cart_added_at', pa.cart_added_at, 'due_cents', pa.due_cents,
        'solo_ship_cents', pa.solo_ship_cents)
        order by pa.created_at), '[]')
      from participations pa join profiles p on p.id = pa.member where pa.order_id = o.id) end
  );
  return res;
end $$;

create or replace function nearby_orders() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(x order by (x->>'km')::numeric), '[]') from (
    select jsonb_build_object('code', o.code, 'seller', o.seller, 'station', o.station, 'currency', o.currency,
      'km', round((st_distance(o.location, me.location) / 1000)::numeric, 1),
      'threshold_cents', o.free_shipping_threshold_cents,
      'closes_at', o.closes_at, 'lines', o.lines, 'boosted_at', o.boosted_at,
      'goods_cents', (select coalesce(sum((r->>'price_cents')::int), 0) from participations pa, jsonb_array_elements(confirmed_records(pa.records)) r
                      where pa.order_id = o.id and pa.status in ('accepted', 'paid', 'handed')),
      'my_status', mine.status,
      'my_records', case when mine.status in ('requested', 'accepted') then mine.records else '[]' end,
      'can_join', (me.discogs_since is not null and me.discogs_since <= current_date - interval '3 months')
                  or exists (select 1 from test_accounts where lower(discogs_username) = lower(me.discogs_username))) x
    from open_orders o cross join profiles me
    left join participations mine on mine.order_id = o.id and mine.member = me.id
    where me.id = auth.uid() and me.location is not null and o.status = 'open' and o.organiser <> me.id
      and coalesce(mine.status, '') <> 'removed'
      and (st_dwithin(o.location, me.location, me.radius_km * 1000) or mine.status in ('requested', 'accepted'))
  ) s
$$;

create or replace function auto_close_orders() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  update open_orders set reminded_at = now()
  where status = 'open' and reminded_at is null and closes_at <= now() + interval '24 hours' and closes_at > now();

  update open_orders o set boosted_at = now()
  where o.status = 'open' and o.boosted_at is null
    and o.closes_at between now() + interval '1 hour' and now() + interval '48 hours'
    and (select count(*) from participations pa where pa.order_id = o.id and pa.status in ('requested', 'accepted')) <= 2;

  with due as (
    select id from open_orders where status = 'open' and closes_at <= now() for update
  ), cleaned as (
    update participations pa set records = confirmed_records(pa.records)
    from due where pa.order_id = due.id and pa.status = 'accepted' returning pa.id
  ), dropped as (
    update participations pa set status = 'removed'
    from due where pa.order_id = due.id and pa.status = 'requested' returning pa.id
  )
  update open_orders o set status = 'closed', closed_at = now() from due where o.id = due.id;

  update open_orders set dues_reminded_at = now()
  where status = 'closed' and dues_at is null and dues_reminded_at is null and closed_at <= now() - interval '48 hours';

  update open_orders set status = 'cancelled'
  where status = 'closed' and dues_at is null and closed_at <= now() - interval '96 hours';
end $$;
revoke execute on function auto_close_orders() from public, anon, authenticated;

notify pgrst, 'reload schema';
