begin;
-- deux utilisateurs factices ; les variables passent par set_config, car psql
-- ne substitue pas :'var' à l'intérieur des blocs DO $$ … $$.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'org@test.local'),
  ('00000000-0000-0000-0000-00000000000b', 'member@test.local');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select upsert_profile('{"discogs_username":"org_test","discogs_since":"2017-01-01","rating":99.6,"rating_count":214,"lat":48.8641,"lng":2.3780,"postcode":"75011","phone":"+33600000001","payment_methods":[{"type":"wero","handle":"+33600000001","preferred":true}]}');
select set_config('t.code', code, true)
from open_order('{"seller":"brooklyn-wax","postcode":"75011","lat":48.86,"lng":2.37,"free_shipping_threshold_cents":15000,"records":[{"listing_id":"1","title":"A","price_cents":2400}]}');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select upsert_profile('{"discogs_username":"member_test","discogs_since":"2020-01-01","lat":48.85,"lng":2.36,"postcode":"75011"}');

-- 1. un membre ne lit aucune table directement
do $$ begin
  if (select count(*) from open_orders) <> 0 then raise exception 'FAIL: lecture directe de open_orders'; end if;
  if (select count(*) from profiles) <> 1 then raise exception 'FAIL: un membre voit d''autres profils'; end if;
end $$;

-- 2. avant demande : pas de pseudo ni de téléphone de l'organisateur
do $$ declare v jsonb := order_view(current_setting('t.code')); begin
  if v->'organiser'->>'username' is not null then raise exception 'FAIL: pseudo visible avant demande'; end if;
  if v->'organiser'->>'phone' is not null then raise exception 'FAIL: téléphone visible avant demande'; end if;
end $$;

-- 3. plafond de 60 €
do $$ begin
  perform request_join(current_setting('t.code'), '[{"listing_id":"9","title":"Z","price_cents":7000}]');
  raise exception 'FAIL: plafond non appliqué';
exception when others then
  if sqlerrm <> 'over_cap' then raise; end if;
end $$;

-- 4. demande valide : pseudo visible, téléphone pas encore, code de remise présent
select set_config('t.pid', id::text, true)
from request_join(current_setting('t.code'), '[{"listing_id":"2","title":"B","price_cents":1800}]');
do $$ declare v jsonb := order_view(current_setting('t.code')); begin
  if v->'organiser'->>'username' is distinct from 'org_test' then raise exception 'FAIL: pseudo absent après demande'; end if;
  if v->'organiser'->>'phone' is not null then raise exception 'FAIL: téléphone visible avant acceptation'; end if;
  if coalesce(v->'me'->>'code', '') !~ '^\d{4}$' then raise exception 'FAIL: code de remise absent pour le membre'; end if;
end $$;

-- 5. l'organisateur accepte ; aucun code de remise dans ce qu'il reçoit
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select set_participation_status(current_setting('t.pid')::uuid, 'accepted');
do $$ declare v jsonb := order_view(current_setting('t.code')); begin
  if jsonb_path_exists(v, '$.members[*].code') or v->'me'->>'code' is not null then
    raise exception 'FAIL: code de remise visible par l''organisateur';
  end if;
end $$;

-- 6. le membre voit maintenant le téléphone
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
do $$ begin
  if order_view(current_setting('t.code'))->'organiser'->>'phone' is distinct from '+33600000001' then
    raise exception 'FAIL: téléphone absent après acceptation';
  end if;
end $$;

select 'ALL RLS CHECKS PASSED' as result;
rollback;
