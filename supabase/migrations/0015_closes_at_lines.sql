-- Échéance, report, clôture automatique, lignes de transport (spec 2026-12-11).
-- closes_at : 23:59:59 du jour choisi, heure de l'organisateur (tz). dues_at : montants connus (début des 6 h de paiement).
-- La clôture automatique fige la commande ; les montants viennent du panier Discogs de l'organisateur (close_order).
create extension if not exists pg_cron;

alter table open_orders
  add column if not exists closes_at timestamptz,
  add column if not exists tz text not null default 'Europe/Paris',
  add column if not exists postponed boolean not null default false,
  add column if not exists dues_at timestamptz,
  add column if not exists lines jsonb not null default '[]',
  add column if not exists reminded_at timestamptz,
  add column if not exists dues_reminded_at timestamptz;

-- Commandes existantes : échéance à J+7 ; celles déjà clôturées avaient leurs montants à la clôture.
update open_orders set closes_at = now() + interval '7 days' where closes_at is null and status = 'open';
update open_orders set dues_at = closed_at where dues_at is null and closed_at is not null and status <> 'open';

create or replace function closes_at_of(p_date date, p_tz text) returns timestamptz
language plpgsql stable set search_path = public, extensions as $$
declare today date;
begin
  begin today := (now() at time zone p_tz)::date; exception when others then raise exception 'bad_tz'; end;
  if p_date is null or p_date < today + 1 or p_date > today + 30 then raise exception 'closes_at_out_of_range'; end if;
  return (p_date + time '23:59:59') at time zone p_tz;
end $$;

-- Lignes envoyées par l'extension : modes connus, ref courte, couleur hexadécimale ou rien (affichée dans un style).
create or replace function clean_lines(p jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object('mode', l->>'mode', 'ref', left(l->>'ref', 20),
    'colour', case when l->>'colour' ~* '^#([0-9a-f]{3}|[0-9a-f]{6})$' then l->>'colour' end)), '[]')
  from (select l from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]' end) l
        where l->>'mode' in ('subway','light_rail','monorail','tram','train') and coalesce(l->>'ref', '') <> ''
        limit 12) s
$$;

create or replace function open_order(p jsonb) returns open_orders
language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; o open_orders; pa participations; v_tz text := coalesce(nullif(p->>'tz', ''), 'Europe/Paris');
begin
  select * into me from profiles where id = auth.uid();
  if me.id is null then raise exception 'not_signed_in'; end if;
  if me.discogs_since is null or me.discogs_since > current_date - interval '1 year'
     or coalesce(me.rating_count, 0) < 10 or coalesce(me.rating, 0) < 90 then
    raise exception 'not_eligible_organiser';
  end if;
  if coalesce(trim(p->>'station'), '') = '' then raise exception 'station_required'; end if;
  insert into open_orders (organiser, seller, seller_country, postcode, location, station, slots, handover_details,
                           group_link, free_shipping_threshold_cents, currency, open_ship_cents, open_records,
                           closes_at, tz, lines)
  values (me.id, p->>'seller', p->>'seller_country', p->>'postcode',
          point_of((p->>'lat')::float8, (p->>'lng')::float8), trim(p->>'station'), nullif(trim(p->>'slots'), ''),
          nullif(trim(p->>'handover_details'), ''),
          case when p->>'group_link' ~ '^https://' then p->>'group_link' end, (p->>'free_shipping_threshold_cents')::int, coalesce(p->>'currency', 'EUR'),
          (p->>'open_ship_cents')::int, jsonb_array_length(coalesce(p->'records', '[]')),
          closes_at_of((p->>'close_date')::date, v_tz), v_tz, clean_lines(p->'lines'))
  returning * into o;
  insert into participations (order_id, member, is_organiser, status, records, cart_added_at, accepted_at)
  values (o.id, me.id, true, 'accepted', coalesce(p->'records', '[]'), now(), now())
  returning * into pa;
  insert into handover_codes (participation_id) values (pa.id);
  return o;
end $$;

-- Un seul report, au plus 7 jours après l'échéance actuelle.
create or replace function postpone_order(p_order uuid, p_date date) returns open_orders
language plpgsql security definer set search_path = public, extensions as $$
declare o open_orders; v_new timestamptz;
begin
  select * into o from open_orders where id = p_order and organiser = auth.uid() and status = 'open' for update;
  if o.id is null then raise exception 'not_allowed'; end if;
  if o.postponed then raise exception 'already_postponed'; end if;
  v_new := (p_date + time '23:59:59') at time zone o.tz;
  -- 1 h de marge : un changement d'heure dans la semaine ne doit pas refuser J+7.
  if v_new <= o.closes_at or v_new > o.closes_at + interval '7 days 1 hour' then raise exception 'closes_at_out_of_range'; end if;
  update open_orders set closes_at = v_new, postponed = true, reminded_at = null where id = p_order returning * into o;
  return o;
end $$;

-- Clôture à la main (commande ouverte) ou calcul des parts après la clôture automatique (commande figée, sans dues_at).
create or replace function close_order(p_order uuid, p_shipping_cents int, p_tax_cents int, p_dues jsonb) returns open_orders
language plpgsql security definer set search_path = public, extensions as $$
declare o open_orders; d jsonb;
begin
  select * into o from open_orders where id = p_order and organiser = auth.uid()
    and (status = 'open' or (status = 'closed' and dues_at is null)) for update;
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
  update open_orders set status = 'closed', closed_at = coalesce(closed_at, now()), dues_at = now(),
    shipping_cents = p_shipping_cents, tax_cents = p_tax_cents
  where id = p_order returning * into o;
  return o;
end $$;

-- Délai de paiement : 6 h après les montants (dues_at), plus après la clôture.
create or replace function set_order_status(p_order uuid, p_status text, p_discogs_order_id text default null) returns open_orders
language plpgsql security definer set search_path = public, extensions as $$
declare o open_orders;
begin
  select * into o from open_orders where id = p_order and organiser = auth.uid() for update;
  if o.id is null then raise exception 'not_allowed'; end if;
  -- 6 h laissées aux membres pour payer, sauf si plus personne n'est en attente de paiement.
  if p_status = 'ordered' and o.status = 'closed' and o.dues_at is not null
     and (now() >= o.dues_at + interval '6 hours'
          or not exists (select 1 from participations where order_id = p_order and status = 'accepted')) then
    update participations set status = 'removed' where order_id = p_order and status = 'accepted';
    update open_orders set status = 'ordered', discogs_order_id = p_discogs_order_id where id = p_order returning * into o;
  elsif p_status = 'arrived' and o.status = 'ordered' then
    update open_orders set status = 'arrived', arrived_at = now() where id = p_order returning * into o;
  elsif p_status = 'cancelled' and o.status in ('open','closed') then
    update open_orders set status = 'cancelled' where id = p_order returning * into o;
  else
    raise exception 'not_allowed';
  end if;
  return o;
end $$;

create or replace function pending_cart_removals() returns table(participation_id uuid, records jsonb)
language sql stable security definer set search_path = public, extensions as $$
  select pa.id, pa.records from participations pa join open_orders o on o.id = pa.order_id
  where o.organiser = auth.uid() and o.status in ('open','closed') and pa.cart_added_at is not null and not pa.is_organiser
    and (pa.status in ('withdrawn','removed')
         or (pa.status = 'accepted' and o.status = 'closed' and now() >= o.dues_at + interval '6 hours'))
$$;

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
      'closes_at', o.closes_at, 'lines', o.lines,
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

-- Toutes les 10 min : rappel J-1, clôture à l'échéance, rappel à 48 h sans montants, annulation à 96 h.
-- Les colonnes *_at déclenchent les e-mails via le webhook notify (UPDATE sur open_orders).
create or replace function auto_close_orders() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  update open_orders set reminded_at = now()
  where status = 'open' and reminded_at is null and closes_at <= now() + interval '24 hours' and closes_at > now();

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

select cron.unschedule('wenyl-auto-close') where exists (select 1 from cron.job where jobname = 'wenyl-auto-close');
select cron.schedule('wenyl-auto-close', '*/10 * * * *', 'select public.auto_close_orders()');

revoke execute on function postpone_order(uuid, date), closes_at_of(date, text) from public, anon;
grant execute on function postpone_order(uuid, date) to authenticated;

notify pgrst, 'reload schema';
