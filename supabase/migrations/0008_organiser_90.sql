-- Seuil organisateur : 90 % d'avis positifs (au lieu de 98 %), décision du 01/12/2026.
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
  insert into open_orders (organiser, seller, seller_country, postcode, location, handover_details,
                           group_link, free_shipping_threshold_cents, currency)
  values (me.id, p->>'seller', p->>'seller_country', p->>'postcode',
          point_of((p->>'lat')::float8, (p->>'lng')::float8), p->>'handover_details',
          case when p->>'group_link' ~ '^https://' then p->>'group_link' end, (p->>'free_shipping_threshold_cents')::int, coalesce(p->>'currency', 'EUR'))
  returning * into o;
  insert into participations (order_id, member, is_organiser, status, records, cart_added_at, accepted_at)
  values (o.id, me.id, true, 'accepted', coalesce(p->'records', '[]'), now(), now())
  returning * into pa;
  insert into handover_codes (participation_id) values (pa.id);
  return o;
end $$;
