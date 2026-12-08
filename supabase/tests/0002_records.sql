-- Disques ajoutés un par un (migration 0014). SQL Editor ; tout est annulé à la fin.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'org2@test.local'),
  ('00000000-0000-0000-0000-0000000000d2', 'member2@test.local');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', true);
select upsert_profile('{"discogs_username":"org2_test","discogs_since":"2017-01-01","rating":99,"rating_count":200,"lat":48.8641,"lng":2.3780,"postcode":"75011"}');
select set_config('t.code', code, true), set_config('t.oid', id::text, true)
from open_order('{"seller":"wax-shop","station":"Oberkampf","postcode":"75011","lat":48.86,"lng":2.37,"records":[{"listing_id":"1","title":"A","price_cents":1000}]}');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', true);
select upsert_profile('{"discogs_username":"member2_test","discogs_since":"2020-01-01","lat":48.85,"lng":2.36,"postcode":"75011"}');

-- a. deux ajouts = une demande à 2 disques
select add_record(current_setting('t.code'), '{"listing_id":"11","title":"B","price_cents":900}');
do $$ declare r jsonb := add_record(current_setting('t.code'), '{"listing_id":"12","title":"C","price_cents":800}'); begin
  if r->>'status' <> 'requested' or jsonb_array_length(r->'records') <> 2 then raise exception 'FAIL a: %', r; end if;
end $$;

-- b. doublon refusé
do $$ begin
  perform add_record(current_setting('t.code'), '{"listing_id":"11"}');
  raise exception 'FAIL b: doublon accepté';
exception when others then if sqlerrm <> 'already_added' then raise; end if;
end $$;

-- c. retrait d'un disque d'une demande non acceptée
do $$ declare r jsonb := remove_record(current_setting('t.code'), '12'); begin
  if jsonb_array_length(r->'records') <> 1 then raise exception 'FAIL c: %', r; end if;
end $$;

-- d. visible dans nearby_orders avec mes disques
do $$ declare n jsonb := nearby_orders(); begin
  if n->0->>'code' <> current_setting('t.code') or jsonb_array_length(n->0->'my_records') <> 1 or not (n->0->>'can_join')::boolean then
    raise exception 'FAIL d: %', n;
  end if;
end $$;

-- e. acceptation, puis ajout = en attente, non compté
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', true);
select set_config('t.pid', (select m->>'id' from jsonb_array_elements(order_view(current_setting('t.code'))->'members') m where not (m->>'is_organiser')::boolean), true);
select set_participation_status(current_setting('t.pid')::uuid, 'accepted');
select mark_cart_added(current_setting('t.pid')::uuid, '[{"listing_id":"11","title":"B","price_cents":950}]');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', true);
do $$ declare r jsonb := add_record(current_setting('t.code'), '{"listing_id":"13","title":"D","price_cents":700}'); begin
  if not (r->'records'->1->>'pending')::boolean then raise exception 'FAIL e1: %', r; end if;
  if (order_view(current_setting('t.code'))->'counts'->>'records')::int <> 2 then raise exception 'FAIL e2: ajout en attente compté'; end if;
end $$;

-- f. refus = disque retiré ; le participant ne retire pas un disque accepté
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', true);
select decide_record(current_setting('t.pid')::uuid, '13', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', true);
do $$ begin
  if jsonb_array_length(order_view(current_setting('t.code'))->'me'->'records') <> 1 then raise exception 'FAIL f1: refus non appliqué'; end if;
  perform remove_record(current_setting('t.code'), '11');
  raise exception 'FAIL f2: disque accepté retiré par le participant';
exception when others then if sqlerrm <> 'not_allowed' then raise; end if;
end $$;

-- g. acceptation d'un ajout : à mettre au panier, puis prix du panier
select add_record(current_setting('t.code'), '{"listing_id":"14","title":"E","price_cents":600}');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', true);
select decide_record(current_setting('t.pid')::uuid, '14', true);
do $$ begin
  if not exists (select 1 from pending_cart_adds() where participation_id = current_setting('t.pid')::uuid) then
    raise exception 'FAIL g1: ajout accepté absent de la synchro';
  end if;
end $$;
select mark_cart_added(current_setting('t.pid')::uuid, '[{"listing_id":"11","title":"B","price_cents":950},{"listing_id":"14","title":"E","price_cents":650}]');
do $$ begin
  if exists (select 1 from pending_cart_adds() where participation_id = current_setting('t.pid')::uuid) then
    raise exception 'FAIL g2: synchro sans fin';
  end if;
end $$;

-- h. ajout en attente à la clôture : supprimé
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', true);
select add_record(current_setting('t.code'), '{"listing_id":"15","title":"F","price_cents":500}');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', true);
select close_order(current_setting('t.oid')::uuid, 1200, 0, (select jsonb_agg(jsonb_build_object('participation_id', m->>'id', 'ship_cents', 400, 'tax_cents', 0, 'due_cents', 1000))
  from jsonb_array_elements(order_view(current_setting('t.code'))->'members') m where m->>'status' = 'accepted'));
do $$ begin
  if (select jsonb_array_length(m->'records') from jsonb_array_elements(order_view(current_setting('t.code'))->'members') m
      where m->>'id' = current_setting('t.pid')) <> 2 then
    raise exception 'FAIL h: ajout en attente gardé à la clôture';
  end if;
end $$;

select 'ALL RECORD CHECKS PASSED' as result;
rollback;
