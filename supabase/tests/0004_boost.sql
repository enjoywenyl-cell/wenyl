-- Relance et my_orders (migration 0016). SQL Editor ; tout est annulé à la fin.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'org4@test.local'),
  ('00000000-0000-0000-0000-0000000000f2', 'm4a@test.local'),
  ('00000000-0000-0000-0000-0000000000f3', 'm4b@test.local');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);
select upsert_profile('{"discogs_username":"org4_test","discogs_since":"2017-01-01","rating":99,"rating_count":200,"lat":48.8531,"lng":2.3691,"postcode":"75011"}');
select set_config('t.a', id::text, true) from open_order(jsonb_build_object('seller','boost-a','station','Bastille','postcode','75011',
  'lat',48.8531,'lng',2.3691,'close_date',(current_date + 5)::text,'tz','Europe/Paris','open_ship_cents',1121,
  'records','[{"listing_id":"1","title":"A","price_cents":1000}]'::jsonb));
select set_config('t.b', id::text, true) from open_order(jsonb_build_object('seller','boost-b','station','Bastille','postcode','75011',
  'lat',48.8531,'lng',2.3691,'close_date',(current_date + 5)::text,'tz','Europe/Paris',
  'records','[{"listing_id":"2","title":"B","price_cents":1000}]'::jsonb));

-- a. my_orders côté organisateur ; order_view expose open_ship_cents
do $$ begin
  if jsonb_array_length(my_orders()) <> 2 then raise exception 'FAIL a1: %', my_orders(); end if;
  if (order_view((select code from open_orders where id = current_setting('t.a')::uuid))->>'open_ship_cents')::int <> 1121 then
    raise exception 'FAIL a2: open_ship_cents absent';
  end if;
end $$;

-- b. commande B à 3 participations
reset role;
insert into profiles (id, discogs_username) values
  ('00000000-0000-0000-0000-0000000000f2', 'm4a_test'), ('00000000-0000-0000-0000-0000000000f3', 'm4b_test')
  on conflict (id) do nothing;
insert into participations (order_id, member, status, records) values
  (current_setting('t.b')::uuid, '00000000-0000-0000-0000-0000000000f2', 'accepted', '[]'),
  (current_setting('t.b')::uuid, '00000000-0000-0000-0000-0000000000f3', 'requested', '[]');

-- c. my_orders côté participant
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true);
do $$ begin
  if my_orders() <> jsonb_build_array((select code from open_orders where id = current_setting('t.b')::uuid)) then
    raise exception 'FAIL c: %', my_orders();
  end if;
end $$;
reset role;

-- d. A (1 participant) à 30 h : relancée une seule fois ; B (3) : non
update open_orders set closes_at = now() + interval '30 hours' where id in (current_setting('t.a')::uuid, current_setting('t.b')::uuid);
select auto_close_orders();
select set_config('t.boost', (select boosted_at::text from open_orders where id = current_setting('t.a')::uuid), true);
do $$ begin
  if current_setting('t.boost') = '' then raise exception 'FAIL d1: A non relancée'; end if;
  if (select boosted_at from open_orders where id = current_setting('t.b')::uuid) is not null then raise exception 'FAIL d2: B relancée'; end if;
end $$;
select auto_close_orders();
do $$ begin
  if (select boosted_at::text from open_orders where id = current_setting('t.a')::uuid) <> current_setting('t.boost') then raise exception 'FAIL d3: relance répétée'; end if;
end $$;

-- e. à 30 min de la clôture : pas de relance
update open_orders set boosted_at = null, closes_at = now() + interval '30 minutes' where id = current_setting('t.a')::uuid;
select auto_close_orders();
do $$ begin
  if (select boosted_at from open_orders where id = current_setting('t.a')::uuid) is not null then raise exception 'FAIL e: relance trop tardive'; end if;
end $$;

select 'ALL BOOST CHECKS PASSED' as result;
rollback;
