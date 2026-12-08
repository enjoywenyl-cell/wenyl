-- Disques ajoutés un par un depuis Discogs (décision du 08/12/2026, spec 2026-12-08-ouverture-et-ajout-depuis-discogs).
-- Un élément de participations.records peut porter :
--   "pending": true  ajout demandé après acceptation, en attente de l'organisateur (ne compte nulle part) ;
--   "fresh": true    ajout accepté, pas encore dans le panier de l'organisateur (la synchro l'y met).
alter table participations add column if not exists add_mailed_at timestamptz;

create function confirmed_records(p jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(r), '[]') from jsonb_array_elements(coalesce(p, '[]')) r where not coalesce((r->>'pending')::boolean, false)
$$;

-- Ajoute un disque à ma demande (la crée au besoin). Retourne { status, records }.
create function add_record(p_code text, p_record jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; o open_orders; pa participations; rec jsonb; goods int;
begin
  select * into me from profiles where id = auth.uid();
  if me.id is null then raise exception 'not_signed_in'; end if;
  if (me.discogs_since is null or me.discogs_since > current_date - interval '3 months')
     and not exists (select 1 from test_accounts where lower(discogs_username) = lower(me.discogs_username)) then
    raise exception 'account_too_new';
  end if;
  select * into o from open_orders where code = upper(p_code) for update;
  if o.id is null or o.status <> 'open' then raise exception 'order_not_open'; end if;
  if o.organiser = me.id then raise exception 'own_order'; end if;
  if coalesce(p_record->>'listing_id', '') !~ '^\d+$' then raise exception 'not_allowed'; end if;
  -- Prix indicatif (lu sur la page) ; celui du panier de l'organisateur fait foi (mark_cart_added).
  rec := jsonb_build_object('listing_id', p_record->>'listing_id', 'title', left(coalesce(p_record->>'title', p_record->>'listing_id'), 200),
                            'price_cents', greatest(0, coalesce((p_record->>'price_cents')::int, 0)));
  select * into pa from participations where order_id = o.id and member = me.id;
  if pa.id is not null and pa.status not in ('withdrawn') and exists (
       select 1 from jsonb_array_elements(pa.records) r where r->>'listing_id' = rec->>'listing_id') then
    raise exception 'already_added';
  end if;
  if pa.id is null then
    insert into participations (order_id, member, records) values (o.id, me.id, jsonb_build_array(rec)) returning * into pa;
  elsif pa.status = 'withdrawn' then
    update participations set records = jsonb_build_array(rec), status = 'requested', cart_added_at = null, accepted_at = null
    where id = pa.id returning * into pa;
  elsif pa.status = 'requested' then
    update participations set records = records || rec where id = pa.id returning * into pa;
  elsif pa.status = 'accepted' then
    update participations set records = records || (rec || '{"pending": true}') where id = pa.id returning * into pa;
  else
    raise exception 'not_allowed';
  end if;
  if pa.status = 'requested' and done_orders_count(o.organiser) < 3 then
    select coalesce(sum((r->>'price_cents')::int), 0) into goods from jsonb_array_elements(pa.records) r;
    if goods > 6000 then raise exception 'over_cap'; end if;
  end if;
  insert into handover_codes (participation_id) values (pa.id) on conflict do nothing;
  return jsonb_build_object('status', pa.status, 'records', pa.records);
end $$;

-- Retire un disque : seulement d'une demande pas encore acceptée, ou un ajout en attente. Demande vide = retirée.
create function remove_record(p_code text, p_listing_id text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare o open_orders; pa participations;
begin
  select * into o from open_orders where code = upper(p_code) for update;
  if o.id is null or o.status <> 'open' then raise exception 'order_not_open'; end if;
  select * into pa from participations where order_id = o.id and member = auth.uid();
  if pa.id is null or pa.is_organiser or not exists (
       select 1 from jsonb_array_elements(pa.records) r where r->>'listing_id' = p_listing_id
         and (pa.status = 'requested' or (pa.status = 'accepted' and coalesce((r->>'pending')::boolean, false)))) then
    raise exception 'not_allowed';
  end if;
  update participations set records = (select coalesce(jsonb_agg(r), '[]') from jsonb_array_elements(records) r where r->>'listing_id' <> p_listing_id)
  where id = pa.id returning * into pa;
  if jsonb_array_length(pa.records) = 0 then
    update participations set status = 'withdrawn' where id = pa.id returning * into pa;
  end if;
  return jsonb_build_object('status', pa.status, 'records', pa.records);
end $$;

-- L'organisateur accepte ou refuse un ajout en attente. Accepté = marqué "fresh" : la synchro l'ajoute au panier.
create function decide_record(p_participation uuid, p_listing_id text, p_accept boolean) returns participations
language plpgsql security definer set search_path = public, extensions as $$
declare o open_orders; pa participations; goods int;
begin
  select * into o from open_orders where id = (select order_id from participations where id = p_participation) for update;
  select * into pa from participations where id = p_participation;
  if o.id is null or o.organiser <> auth.uid() or o.status <> 'open' or pa.status <> 'accepted' or not exists (
       select 1 from jsonb_array_elements(pa.records) r where r->>'listing_id' = p_listing_id and coalesce((r->>'pending')::boolean, false)) then
    raise exception 'not_allowed';
  end if;
  if not p_accept then
    update participations set records = (select coalesce(jsonb_agg(r), '[]') from jsonb_array_elements(records) r where r->>'listing_id' <> p_listing_id)
    where id = pa.id returning * into pa;
    return pa;
  end if;
  if done_orders_count(o.organiser) < 3 then
    select coalesce(sum((r->>'price_cents')::int), 0) into goods from jsonb_array_elements(pa.records) r
    where not coalesce((r->>'pending')::boolean, false) or r->>'listing_id' = p_listing_id;
    if goods > 6000 then raise exception 'over_cap'; end if;
  end if;
  update participations set records = (select jsonb_agg(case when r->>'listing_id' = p_listing_id
      then (r - 'pending') || '{"fresh": true}' else r end) from jsonb_array_elements(records) r)
  where id = pa.id returning * into pa;
  return pa;
end $$;

-- Synchro du panier : participations acceptées jamais ajoutées, ou avec un ajout accepté pas encore au panier.
create or replace function pending_cart_adds() returns table(participation_id uuid, records jsonb, seller text)
language sql stable security definer set search_path = public, extensions as $$
  select pa.id, confirmed_records(pa.records), o.seller from participations pa join open_orders o on o.id = pa.order_id
  where o.organiser = auth.uid() and o.status = 'open' and pa.status = 'accepted'
    and (pa.cart_added_at is null or exists (select 1 from jsonb_array_elements(pa.records) r where coalesce((r->>'fresh')::boolean, false)))
$$;

-- Prix relus au panier pour les disques confirmés ; les ajouts en attente sont gardés tels quels.
create or replace function mark_cart_added(p_id uuid, p_records jsonb) returns void
language sql security definer set search_path = public, extensions as $$
  update participations pa set cart_added_at = now(),
    records = p_records || (select coalesce(jsonb_agg(r), '[]') from jsonb_array_elements(pa.records) r where coalesce((r->>'pending')::boolean, false))
  from open_orders o where pa.id = p_id and o.id = pa.order_id and o.organiser = auth.uid()
    and o.status = 'open' and pa.status = 'accepted'
$$;

create or replace function close_order(p_order uuid, p_shipping_cents int, p_tax_cents int, p_dues jsonb) returns open_orders
language plpgsql security definer set search_path = public, extensions as $$
declare o open_orders; d jsonb;
begin
  select * into o from open_orders where id = p_order and organiser = auth.uid() and status = 'open' for update;
  if o.id is null then raise exception 'not_allowed'; end if;
  -- Ajouts jamais acceptés : retirés, comme les demandes jamais traitées.
  update participations set records = confirmed_records(records) where order_id = p_order and status = 'accepted';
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

-- order_view (0013) : compteurs sur les disques confirmés seulement.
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

-- nearby_orders (0012) + mes disques et si je peux rejoindre ; inclut les commandes où j'ai déjà une demande, même hors rayon.
create or replace function nearby_orders() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(x order by (x->>'km')::numeric), '[]') from (
    select jsonb_build_object('code', o.code, 'seller', o.seller, 'station', o.station, 'currency', o.currency,
      'km', round((st_distance(o.location, me.location) / 1000)::numeric, 1),
      'threshold_cents', o.free_shipping_threshold_cents,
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

revoke execute on function add_record(text, jsonb), remove_record(text, text), decide_record(uuid, text, boolean) from public, anon;
grant execute on function add_record(text, jsonb), remove_record(text, text), decide_record(uuid, text, boolean) to authenticated;
