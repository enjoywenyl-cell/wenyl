create extension if not exists postgis with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- Code de commande : 8 caractères, alphabet sans 0/O/1/I (32 signes, donc octet % 32 sans biais).
create function new_order_code() returns text
language sql volatile set search_path = public, extensions as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', get_byte(b, i) % 32 + 1, 1), '')
  from gen_random_bytes(8) b, generate_series(0, 7) i
$$;

create table postcodes (
  country text not null,
  postcode text not null,
  lat float8 not null,
  lng float8 not null,
  primary key (country, postcode)
);

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  discogs_username text unique,
  discogs_since date,
  rating numeric(5,2),
  rating_count int,
  country text,
  postcode text,
  location extensions.geography(point),
  radius_km int not null default 10 check (radius_km between 1 and 50),
  phone text,
  payment_methods jsonb not null default '[]',
  lang text not null default 'en' check (lang in ('en','de','es','fr')),
  free_join_used boolean not null default false,
  pass_until timestamptz,
  created_at timestamptz not null default now()
);

create table open_orders (
  id uuid primary key default gen_random_uuid(),
  code text unique not null default new_order_code(),
  organiser uuid not null references profiles on delete cascade,
  seller text not null,
  seller_country text,
  postcode text not null,
  location extensions.geography(point) not null,
  handover_details text,
  group_link text,
  free_shipping_threshold_cents int,
  currency text not null default 'EUR',
  status text not null default 'open'
    check (status in ('open','closed','ordered','arrived','done','cancelled')),
  shipping_cents int,
  tax_cents int,
  discogs_order_id text,
  closed_at timestamptz,
  arrived_at timestamptz,
  created_at timestamptz not null default now()
);

create table participations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references open_orders on delete cascade,
  member uuid not null references profiles on delete cascade,
  is_organiser boolean not null default false,
  status text not null default 'requested'
    check (status in ('requested','accepted','paid','handed','withdrawn','removed','not_collected')),
  records jsonb not null, -- [{listing_id, title, media, sleeve, price_cents}]
  cart_added_at timestamptz,
  ship_cents int,
  tax_cents int,
  due_cents int,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  paid_at timestamptz,
  handed_at timestamptz,
  unique (order_id, member)
);

create table handover_codes (
  participation_id uuid primary key references participations on delete cascade,
  code text not null default lpad((('x' || encode(extensions.gen_random_bytes(2), 'hex'))::bit(16)::int % 10000)::text, 4, '0'),
  attempts int not null default 0
);

create table reports (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references profiles default auth.uid(),
  target uuid references profiles,
  order_id uuid references open_orders,
  body text not null,
  created_at timestamptz not null default now()
);

-- Lecture directe interdite partout ; tout passe par les RPC ci-dessous (security definer).
alter table postcodes enable row level security;
alter table profiles enable row level security;
alter table open_orders enable row level security;
alter table participations enable row level security;
alter table handover_codes enable row level security;
alter table reports enable row level security;

create policy own_profile_read on profiles for select using (id = auth.uid());
create policy insert_report on reports for insert with check (author = auth.uid());

-- Aides ------------------------------------------------------------------

create function point_of(lat float8, lng float8) returns extensions.geography
language sql immutable set search_path = public, extensions as $$
  select st_setsrid(st_makepoint(round(lng::numeric, 2)::float8, round(lat::numeric, 2)::float8), 4326)::geography
$$;

create function done_orders_count(p_user uuid) returns int
language sql stable security definer set search_path = public, extensions as $$
  select count(*)::int from open_orders where organiser = p_user and status = 'done'
$$;

create function handovers_count(p_user uuid) returns int
language sql stable security definer set search_path = public, extensions as $$
  select count(*)::int from participations pa join open_orders o on o.id = pa.order_id
  where o.organiser = p_user and pa.status = 'handed' and not pa.is_organiser
$$;

-- RPC --------------------------------------------------------------------

create function locate_postcode(p_country text, p_postcode text)
returns table(lat float8, lng float8)
language sql stable security definer set search_path = public, extensions as $$
  select lat, lng from postcodes where country = upper(p_country) and postcode = upper(replace(p_postcode, ' ', ''))
$$;

create function upsert_profile(p jsonb) returns profiles
language plpgsql security definer set search_path = public, extensions as $$
declare r profiles;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  insert into profiles (id) values (auth.uid()) on conflict (id) do nothing;
  update profiles set
    discogs_username = coalesce(p->>'discogs_username', discogs_username),
    discogs_since    = coalesce((p->>'discogs_since')::date, discogs_since),
    rating           = coalesce((p->>'rating')::numeric, rating),
    rating_count     = coalesce((p->>'rating_count')::int, rating_count),
    country          = coalesce(p->>'country', country),
    postcode         = coalesce(p->>'postcode', postcode),
    location         = case when p ? 'lat' then point_of((p->>'lat')::float8, (p->>'lng')::float8) else location end,
    radius_km        = coalesce((p->>'radius_km')::int, radius_km),
    phone            = coalesce(p->>'phone', phone),
    payment_methods  = coalesce(p->'payment_methods', payment_methods),
    lang             = coalesce(p->>'lang', lang)
  where id = auth.uid()
  returning * into r;
  return r;
end $$;

create function open_order(p jsonb) returns open_orders
language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; o open_orders; pa participations;
begin
  select * into me from profiles where id = auth.uid();
  if me.id is null then raise exception 'not_signed_in'; end if;
  if me.discogs_since is null or me.discogs_since > current_date - interval '1 year'
     or coalesce(me.rating_count, 0) < 10 or coalesce(me.rating, 0) < 98 then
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

create function request_join(p_code text, p_records jsonb) returns participations
language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; o open_orders; pa participations; goods int;
begin
  select * into me from profiles where id = auth.uid();
  if me.id is null then raise exception 'not_signed_in'; end if;
  if me.discogs_since is null or me.discogs_since > current_date - interval '3 months' then
    raise exception 'account_too_new';
  end if;
  select * into o from open_orders where code = upper(p_code) for update;
  if o.id is null or o.status <> 'open' then raise exception 'order_not_open'; end if;
  if o.organiser = me.id then raise exception 'own_order'; end if;
  select coalesce(sum((r->>'price_cents')::int), 0) into goods from jsonb_array_elements(p_records) r;
  if done_orders_count(o.organiser) < 3 and goods > 6000 then raise exception 'over_cap'; end if;
  -- ponytail: quota du pass contrôlé au lot 3 ; en beta tout est gratuit.
  select * into pa from participations where order_id = o.id and member = me.id;
  if pa.id is null then
    insert into participations (order_id, member, records) values (o.id, me.id, p_records)
    returning * into pa;
  elsif pa.status in ('requested','withdrawn') then
    update participations set records = p_records, status = 'requested', cart_added_at = null, accepted_at = null
    where id = pa.id returning * into pa;
  else
    raise exception 'not_allowed';
  end if;
  insert into handover_codes (participation_id) values (pa.id) on conflict do nothing;
  return pa;
end $$;

create function set_participation_status(p_id uuid, p_status text) returns participations
language plpgsql security definer set search_path = public, extensions as $$
declare pa participations; o open_orders;
begin
  select * into o from open_orders where id = (select order_id from participations where id = p_id) for update;
  select * into pa from participations where id = p_id;
  if pa.id is null then raise exception 'not_allowed'; end if;
  if o.organiser = auth.uid() and p_status = 'accepted' and o.status = 'open'
     and pa.status = 'requested' and not pa.is_organiser then
    update participations set status = 'accepted', accepted_at = now() where id = p_id returning * into pa;
  elsif o.organiser = auth.uid() and p_status = 'removed' and o.status = 'open'
     and pa.status in ('requested','accepted') and not pa.is_organiser then
    update participations set status = 'removed', accepted_at = null where id = p_id returning * into pa;
  -- Payé seulement si ses disques sont encore au panier (retirés à 6 h sans paiement, cf. pending_cart_removals).
  elsif o.organiser = auth.uid() and p_status = 'paid' and o.status = 'closed' and pa.status = 'accepted'
     and pa.cart_added_at is not null then
    update participations set status = 'paid', paid_at = now() where id = p_id returning * into pa;
    update profiles set free_join_used = true where id = pa.member;
  elsif pa.member = auth.uid() and p_status = 'withdrawn' and o.status = 'open' and not pa.is_organiser
     and pa.status in ('requested','accepted') then
    update participations set status = 'withdrawn' where id = p_id returning * into pa;
  else
    raise exception 'not_allowed';
  end if;
  return pa;
end $$;

-- Appelée par l'extension de l'organisateur une fois les disques vus dans son panier Discogs :
-- les prix du panier remplacent ceux déclarés par le membre [{listing_id, title, price_cents}].
create function mark_cart_added(p_id uuid, p_records jsonb) returns void
language sql security definer set search_path = public, extensions as $$
  update participations pa set cart_added_at = now(), records = p_records
  from open_orders o where pa.id = p_id and o.id = pa.order_id and o.organiser = auth.uid()
    and o.status = 'open' and pa.status = 'accepted'
$$;

create function close_order(p_order uuid, p_shipping_cents int, p_tax_cents int, p_dues jsonb) returns open_orders
language plpgsql security definer set search_path = public, extensions as $$
declare o open_orders; d jsonb;
begin
  select * into o from open_orders where id = p_order and organiser = auth.uid() and status = 'open' for update;
  if o.id is null then raise exception 'not_allowed'; end if;
  -- Une part par participation acceptée (organisateur compris), ni plus ni moins, sans doublon.
  if (select coalesce(array_agg((d->>'participation_id')::uuid order by (d->>'participation_id')::uuid), '{}')
      from jsonb_array_elements(p_dues) d)
     is distinct from (select coalesce(array_agg(id order by id), '{}') from participations
                       where order_id = p_order and status = 'accepted') then
    raise exception 'not_allowed';
  end if;
  -- ponytail: parts calculées par l'extension de l'organisateur (shared/split.js) ;
  -- chaque membre voit le port total et son nombre de disques pour vérifier.
  for d in select * from jsonb_array_elements(p_dues) loop
    update participations set ship_cents = (d->>'ship_cents')::int, tax_cents = (d->>'tax_cents')::int,
      due_cents = (d->>'due_cents')::int
    where id = (d->>'participation_id')::uuid and order_id = p_order and status = 'accepted';
  end loop;
  -- Plafond de 60 € par participant, port compris, pour les 3 premières commandes de l'organisateur.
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

create function set_order_status(p_order uuid, p_status text, p_discogs_order_id text default null) returns open_orders
language plpgsql security definer set search_path = public, extensions as $$
declare o open_orders;
begin
  select * into o from open_orders where id = p_order and organiser = auth.uid() for update;
  if o.id is null then raise exception 'not_allowed'; end if;
  -- 6 h laissées aux membres pour payer, sauf si plus personne n'est en attente de paiement.
  if p_status = 'ordered' and o.status = 'closed'
     and (now() >= o.closed_at + interval '6 hours'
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

create function confirm_handover(p_participation uuid, p_code text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare v_order uuid; v_code text; v_attempts int;
begin
  select pa.order_id, h.code, h.attempts into v_order, v_code, v_attempts
  from participations pa
  join open_orders o on o.id = pa.order_id
  join handover_codes h on h.participation_id = pa.id
  where pa.id = p_participation and o.organiser = auth.uid() and o.status = 'arrived' and pa.status = 'paid'
  for update of h;
  -- 5 essais au plus : 4 chiffres ne résistent pas à un essai en boucle.
  if not found or v_attempts >= 5 then return false; end if;
  if v_code is distinct from p_code then
    update handover_codes set attempts = attempts + 1 where participation_id = p_participation;
    return false;
  end if;
  update participations set status = 'handed', handed_at = now() where id = p_participation;
  update open_orders o set status = 'done' where o.id = v_order
    and not exists (select 1 from participations where order_id = v_order and status = 'paid' and not is_organiser);
  return true;
end $$;

-- Après 5 mauvais codes, le participant (et lui seul) tire un nouveau code ; les essais repartent à 0.
create function regenerate_handover_code(p_participation uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v_code text;
begin
  update handover_codes h set code = default, attempts = 0
  from participations pa join open_orders o on o.id = pa.order_id
  where h.participation_id = p_participation and pa.id = p_participation and pa.member = auth.uid()
    and not pa.is_organiser and pa.status = 'paid' and o.status = 'arrived'
  returning h.code into v_code;
  if v_code is null then raise exception 'not_allowed'; end if;
  return v_code;
end $$;

create function order_view(p_code text) returns jsonb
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
    'postcode', o.postcode, 'free_shipping_threshold_cents', o.free_shipping_threshold_cents,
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

-- Participations acceptées dont les disques ne sont pas encore dans le panier de l'organisateur.
create function pending_cart_adds() returns table(participation_id uuid, records jsonb, seller text)
language sql stable security definer set search_path = public, extensions as $$
  select pa.id, pa.records, o.seller from participations pa join open_orders o on o.id = pa.order_id
  where o.organiser = auth.uid() and o.status = 'open' and pa.status = 'accepted' and pa.cart_added_at is null
$$;

-- Disques à retirer du panier de l'organisateur : membres retirés ou exclus, et membres acceptés
-- sans paiement 6 h après la clôture. Les parts restent celles de la clôture ; l'organisateur absorbe l'écart de port.
create function pending_cart_removals() returns table(participation_id uuid, records jsonb)
language sql stable security definer set search_path = public, extensions as $$
  select pa.id, pa.records from participations pa join open_orders o on o.id = pa.order_id
  where o.organiser = auth.uid() and o.status in ('open','closed') and pa.cart_added_at is not null and not pa.is_organiser
    and (pa.status in ('withdrawn','removed')
         or (pa.status = 'accepted' and o.status = 'closed' and now() >= o.closed_at + interval '6 hours'))
$$;

-- Appelée par l'extension une fois les disques absents du panier.
create function mark_cart_removed(p_id uuid) returns void
language sql security definer set search_path = public, extensions as $$
  update participations set cart_added_at = null
  where id = p_id and id in (select participation_id from pending_cart_removals())
$$;

-- Commandes ouvertes ou clôturées de l'utilisateur en tant qu'organisateur, pour le panneau du panier.
create function my_open_orders() returns setof open_orders
language sql stable security definer set search_path = public, extensions as $$
  select * from open_orders where organiser = auth.uid() and status in ('open','closed')
$$;

revoke all on function point_of, done_orders_count, handovers_count from public, anon, authenticated;
-- RPC d'écriture ou personnelles : réservées aux comptes connectés (order_view et locate_postcode restent publiques).
-- Révoquer de public aussi, sinon anon garde l'exécution par le droit par défaut de public.
revoke execute on function upsert_profile, open_order, request_join, set_participation_status, mark_cart_added(uuid, jsonb),
  close_order, set_order_status, confirm_handover, regenerate_handover_code, my_open_orders, pending_cart_adds,
  pending_cart_removals, mark_cart_removed from public, anon;
grant execute on function upsert_profile, open_order, request_join, set_participation_status, mark_cart_added(uuid, jsonb),
  close_order, set_order_status, confirm_handover, regenerate_handover_code, my_open_orders, pending_cart_adds,
  pending_cart_removals, mark_cart_removed to authenticated;
