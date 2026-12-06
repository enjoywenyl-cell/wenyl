-- Remise dans une station (métro, tram, RER, train), décision du 06/12/2026.
-- station et créneaux sont publics (lieu public) ; handover_details = précision du point de rendez-vous, réservée aux acceptés.
alter table open_orders add column if not exists station text, add column if not exists slots text;

create or replace function open_order(p jsonb) returns open_orders
language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; o open_orders; pa participations;
begin
  select * into me from profiles where id = auth.uid();
  if me.id is null then raise exception 'not_signed_in'; end if;
  if me.discogs_since is null or me.discogs_since > current_date - interval '1 year'
     or coalesce(me.rating_count, 0) < 10 or coalesce(me.rating, 0) < 90 then
    raise exception 'not_eligible_organiser';
  end if;
  if coalesce(trim(p->>'station'), '') = '' then raise exception 'station_required'; end if;
  insert into open_orders (organiser, seller, seller_country, postcode, location, station, slots, handover_details,
                           group_link, free_shipping_threshold_cents, currency)
  values (me.id, p->>'seller', p->>'seller_country', p->>'postcode',
          point_of((p->>'lat')::float8, (p->>'lng')::float8), trim(p->>'station'), nullif(trim(p->>'slots'), ''),
          nullif(trim(p->>'handover_details'), ''),
          case when p->>'group_link' ~ '^https://' then p->>'group_link' end, (p->>'free_shipping_threshold_cents')::int, coalesce(p->>'currency', 'EUR'))
  returning * into o;
  insert into participations (order_id, member, is_organiser, status, records, cart_added_at, accepted_at)
  values (o.id, me.id, true, 'accepted', coalesce(p->'records', '[]'), now(), now())
  returning * into pa;
  insert into handover_codes (participation_id) values (pa.id);
  return o;
end $$;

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
    'organiser', jsonb_build_object(
      'since', org.discogs_since, 'rating', org.rating, 'rating_count', org.rating_count,
      'handovers', handovers_count(o.organiser),
      -- identité et moyens de paiement seulement pour l'organisateur lui-même et les membres ayant demandé
      'username', case when is_org or me.id is not null then org.discogs_username end,
      'phone', case when is_org or me.status in ('accepted','paid','handed') then org.phone end,
      'payment_methods', case when is_org or me.status in ('accepted','paid','handed') then org.payment_methods end),
    'group_link', case when is_org or me.status in ('accepted','paid','handed') then o.group_link end,
    'handover_details', case when is_org or me.status in ('accepted','paid','handed') then o.handover_details end,
    'counts', (select jsonb_build_object('members', count(*), 'records', coalesce(sum(jsonb_array_length(records)), 0),
                 'goods_cents', coalesce(sum((select sum((r->>'price_cents')::int) from jsonb_array_elements(records) r)), 0))
               from participations where order_id = o.id and status in ('accepted','paid','handed')),
    'me', case when me.id is null then null else jsonb_build_object(
      'id', me.id, 'status', me.status, 'records', me.records, 'ship_cents', me.ship_cents,
      'tax_cents', me.tax_cents, 'due_cents', me.due_cents,
      'code', (select code from handover_codes where participation_id = me.id and not me.is_organiser),
      'code_locked', (select attempts >= 5 from handover_codes where participation_id = me.id and not me.is_organiser)) end,
    'members', case when is_org then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', pa.id, 'username', p.discogs_username, 'status', pa.status, 'records', pa.records,
        'is_organiser', pa.is_organiser, 'cart_added_at', pa.cart_added_at, 'due_cents', pa.due_cents)
        order by pa.created_at), '[]')
      from participations pa join profiles p on p.id = pa.member where pa.order_id = o.id) end
  );
  return res;
end $$;
