-- Économie réelle par participation (décision du 08/12/2026) : base du paywall et des vagues de prix.
-- open_ship_cents / open_records : port du panier de l'organisateur à l'ouverture, ses disques seuls (relevé réel).
-- solo_ship_cents : port que chacun aurait payé seul, estimé à la clôture (shared/split.js soloShip) ;
-- économie = solo_ship_cents − ship_cents, dans la devise de la commande.
alter table open_orders add column if not exists open_ship_cents int, add column if not exists open_records int;
alter table participations add column if not exists solo_ship_cents int;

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
                           group_link, free_shipping_threshold_cents, currency, open_ship_cents, open_records)
  values (me.id, p->>'seller', p->>'seller_country', p->>'postcode',
          point_of((p->>'lat')::float8, (p->>'lng')::float8), trim(p->>'station'), nullif(trim(p->>'slots'), ''),
          nullif(trim(p->>'handover_details'), ''),
          case when p->>'group_link' ~ '^https://' then p->>'group_link' end, (p->>'free_shipping_threshold_cents')::int, coalesce(p->>'currency', 'EUR'),
          (p->>'open_ship_cents')::int, jsonb_array_length(coalesce(p->'records', '[]')))
  returning * into o;
  insert into participations (order_id, member, is_organiser, status, records, cart_added_at, accepted_at)
  values (o.id, me.id, true, 'accepted', coalesce(p->'records', '[]'), now(), now())
  returning * into pa;
  insert into handover_codes (participation_id) values (pa.id);
  return o;
end $$;

create or replace function close_order(p_order uuid, p_shipping_cents int, p_tax_cents int, p_dues jsonb) returns open_orders
language plpgsql security definer set search_path = public, extensions as $$
declare o open_orders; d jsonb;
begin
  select * into o from open_orders where id = p_order and organiser = auth.uid() and status = 'open' for update;
  if o.id is null then raise exception 'not_allowed'; end if;
  if (select coalesce(array_agg((e->>'participation_id')::uuid order by (e->>'participation_id')::uuid), '{}')
      from jsonb_array_elements(p_dues) e)
     is distinct from (select coalesce(array_agg(id order by id), '{}') from participations
                       where order_id = p_order and status = 'accepted') then
    raise exception 'not_allowed';
  end if;
  for d in select * from jsonb_array_elements(p_dues) loop
    update participations set ship_cents = (d->>'ship_cents')::int, tax_cents = (d->>'tax_cents')::int,
      due_cents = (d->>'due_cents')::int, solo_ship_cents = (d->>'solo_ship_cents')::int
    where id = (d->>'participation_id')::uuid and order_id = p_order and status = 'accepted';
  end loop;
  if done_orders_count(o.organiser) < 3 and exists (
       select 1 from participations where order_id = p_order and status = 'accepted'
         and not is_organiser and due_cents > 6000) then
    raise exception 'over_cap';
  end if;
  update participations set status = 'removed' where order_id = p_order and status = 'requested';
  update participations set status = 'paid', paid_at = now() where order_id = p_order and is_organiser;
  update open_orders set status = 'closed', closed_at = now(), shipping_cents = p_shipping_cents, tax_cents = p_tax_cents
  where id = p_order returning * into o;
  return o;
end $$;

-- order_view (0010) + solo_ship_cents pour moi et, côté organisateur, pour chaque membre.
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

-- Mes économies cumulées, par devise (popup, puis paywall). Participations payées ou remises seulement.
create function my_savings() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'cents', cents, 'orders', n)), '[]') from (
    select o.currency, sum(greatest(0, pa.solo_ship_cents - pa.ship_cents))::int cents, count(*)::int n
    from participations pa join open_orders o on o.id = pa.order_id
    where pa.member = auth.uid() and pa.status in ('paid', 'handed') and pa.solo_ship_cents is not null
      and o.status <> 'cancelled'
    group by o.currency) s
$$;
revoke execute on function my_savings() from public, anon;
grant execute on function my_savings() to authenticated;

-- Pour les vagues de prix : économie moyenne d'une 1re participation réussie (remise), hors organisateurs.
--   select o.currency, avg(pa.solo_ship_cents - pa.ship_cents) / 100 from participations pa join open_orders o on o.id = pa.order_id
--   where pa.status = 'handed' and not pa.is_organiser and pa.solo_ship_cents is not null
--     and pa.handed_at = (select min(handed_at) from participations x where x.member = pa.member and x.status = 'handed')
--   group by o.currency;
