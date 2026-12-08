-- Commandes ouvertes dans le rayon de l'utilisateur, quel que soit le vendeur (décision du 08/12/2026).
-- Station et distance seulement : le pseudo de l'organisateur reste caché tant qu'on n'a pas demandé.
alter table profiles add column if not exists nearby_mailed_at timestamptz;

create function nearby_orders() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(x order by (x->>'km')::numeric), '[]') from (
    select jsonb_build_object('code', o.code, 'seller', o.seller, 'station', o.station, 'currency', o.currency,
      'km', round((st_distance(o.location, me.location) / 1000)::numeric, 1),
      'threshold_cents', o.free_shipping_threshold_cents,
      'goods_cents', (select coalesce(sum((r->>'price_cents')::int), 0) from participations pa, jsonb_array_elements(pa.records) r
                      where pa.order_id = o.id and pa.status in ('accepted', 'paid', 'handed')),
      'my_status', (select status from participations where order_id = o.id and member = me.id)) x
    from open_orders o, profiles me
    where me.id = auth.uid() and me.location is not null and o.status = 'open' and o.organiser <> me.id
      and st_dwithin(o.location, me.location, me.radius_km * 1000)
      and not exists (select 1 from participations where order_id = o.id and member = me.id and status = 'removed')
  ) s
$$;
revoke execute on function nearby_orders() from public, anon;
grant execute on function nearby_orders() to authenticated;

-- Destinataires de l'e-mail « nouvelle commande près de chez toi » : au plus un par jour et par personne.
create function nearby_recipients(p_order uuid) returns setof uuid
language sql volatile security definer set search_path = public, extensions as $$
  update profiles p set nearby_mailed_at = now()
  from open_orders o
  where o.id = p_order and p.id <> o.organiser and p.location is not null
    and st_dwithin(o.location, p.location, p.radius_km * 1000)
    and (p.nearby_mailed_at is null or p.nearby_mailed_at < now() - interval '1 day')
  returning p.id
$$;
revoke execute on function nearby_recipients(uuid) from public, anon, authenticated;
grant execute on function nearby_recipients(uuid) to service_role;

create trigger notify_orders_insert after insert on open_orders for each row execute function notify_webhook();
