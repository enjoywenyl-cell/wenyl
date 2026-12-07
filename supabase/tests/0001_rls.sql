begin;
-- trois utilisateurs factices ; les variables passent par set_config, car psql
-- ne substitue pas :'var' à l'intérieur des blocs DO $$ … $$.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'org@test.local'),
  ('00000000-0000-0000-0000-00000000000b', 'member@test.local'),
  ('00000000-0000-0000-0000-00000000000c', 'stranger@test.local');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select upsert_profile('{"discogs_username":"org_test","discogs_since":"2017-01-01","rating":99.6,"rating_count":214,"lat":48.8641,"lng":2.3780,"postcode":"75011","phone":"+33600000001","payment_methods":[{"type":"wero","handle":"+33600000001","preferred":true}]}');
select set_config('t.code', code, true), set_config('t.oid', id::text, true)
from open_order('{"seller":"brooklyn-wax","station":"Oberkampf","postcode":"75011","lat":48.86,"lng":2.37,"free_shipping_threshold_cents":15000,"group_link":"https://chat.example.org/wenyl","records":[{"listing_id":"1","title":"A","price_cents":2400}]}');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select upsert_profile('{"discogs_username":"member_test","discogs_since":"2020-01-01","lat":48.85,"lng":2.36,"postcode":"75011"}');

-- 1. un membre ne lit aucune table directement
do $$ begin
  if (select count(*) from profiles) <> 1 then raise exception 'FAIL: un membre voit d''autres profils'; end if;
  perform count(*) from open_orders;
  raise exception 'FAIL: lecture directe de open_orders';
exception when insufficient_privilege then null;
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

-- b. la table des codes de remise est illisible en direct
do $$ begin
  perform count(*) from handover_codes;
  raise exception 'FAIL: lecture directe de handover_codes';
exception when insufficient_privilege then null;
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

-- m. fil de remise : le membre et l'organisateur écrivent et se lisent, un tiers ne voit rien
insert into messages (participation_id, body) values (current_setting('t.pid')::uuid, 'Sortie 2');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
insert into messages (participation_id, body) values (current_setting('t.pid')::uuid, 'OK, 19h');
do $$ begin
  if (select count(*) from messages) <> 2 then raise exception 'FAIL: l''organisateur ne lit pas le fil'; end if;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
do $$ begin
  if (select count(*) from messages) <> 0 then raise exception 'FAIL: un tiers lit le fil'; end if;
  insert into messages (participation_id, body) values (current_setting('t.pid')::uuid, 'spam');
  raise exception 'FAIL: un tiers écrit dans le fil';
exception when insufficient_privilege then null;
end $$;

-- a. un tiers qui n'a rien demandé ne voit ni identité, ni moyens de paiement, ni lien de groupe
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
do $$ declare v jsonb := order_view(current_setting('t.code')); begin
  if v->'organiser'->>'username' is not null or v->'organiser'->>'phone' is not null
     or v->'organiser'->>'payment_methods' is not null or v->>'group_link' is not null then
    raise exception 'FAIL: données de l''organisateur visibles par un tiers';
  end if;
  if v->>'me' is not null then raise exception 'FAIL: me non nul pour un tiers'; end if;
end $$;

-- c. l'organisateur ne peut pas rejoindre sa propre commande
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
do $$ begin
  perform request_join(current_setting('t.code'), '[{"listing_id":"3","title":"C","price_cents":1000}]');
  raise exception 'FAIL: l''organisateur rejoint sa propre commande';
exception when others then
  if sqlerrm <> 'own_order' then raise exception 'FAIL: expected own_order, got %', sqlerrm; end if;
end $$;

-- d. une participation retirée ne peut pas être acceptée
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select set_participation_status(current_setting('t.pid')::uuid, 'withdrawn');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
do $$ begin
  perform set_participation_status(current_setting('t.pid')::uuid, 'accepted');
  raise exception 'FAIL: participation retirée acceptée';
exception when others then
  if sqlerrm <> 'not_allowed' then raise; end if;
end $$;
-- le membre redemande (réouverture), l'organisateur accepte ; on garde son code de remise
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select request_join(current_setting('t.code'), '[{"listing_id":"2","title":"B","price_cents":1800}]');
select set_config('t.hcode', order_view(current_setting('t.code'))->'me'->>'code', true);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select set_participation_status(current_setting('t.pid')::uuid, 'accepted');

-- g. un membre exclu ne peut pas se retirer (nouveau membre c, commande encore ouverte)
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select upsert_profile('{"discogs_username":"third_test","discogs_since":"2020-01-01","lat":48.85,"lng":2.36,"postcode":"75011"}');
select set_config('t.pid2', id::text, true)
from request_join(current_setting('t.code'), '[{"listing_id":"4","title":"D","price_cents":1000}]');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select set_participation_status(current_setting('t.pid2')::uuid, 'removed');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
do $$ begin
  perform set_participation_status(current_setting('t.pid2')::uuid, 'withdrawn');
  raise exception 'FAIL: removed member could withdraw';
exception when others then
  if sqlerrm <> 'not_allowed' then raise; end if;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);

-- i. la clôture exige une part pour chaque participation acceptée, organisateur compris
select set_config('t.orgpid', (select m->>'id' from jsonb_array_elements(order_view(current_setting('t.code'))->'members') m
                               where (m->>'is_organiser')::boolean), true);
do $$ begin
  perform close_order(current_setting('t.oid')::uuid, 1200, 0,
    jsonb_build_array(jsonb_build_object('participation_id', current_setting('t.pid'), 'ship_cents', 600, 'tax_cents', 0, 'due_cents', 2400)));
  raise exception 'FAIL: clôture sans la part de l''organisateur';
exception when others then
  if sqlerrm <> 'not_allowed' then raise; end if;
end $$;

-- f. pas de « commandé » juste après la clôture tant qu'un membre accepté n'a pas payé
select close_order(current_setting('t.oid')::uuid, 1200, 0, jsonb_build_array(
  jsonb_build_object('participation_id', current_setting('t.orgpid'), 'ship_cents', 600, 'tax_cents', 0, 'due_cents', 3000),
  jsonb_build_object('participation_id', current_setting('t.pid'), 'ship_cents', 600, 'tax_cents', 0, 'due_cents', 2400)));
do $$ begin
  perform set_order_status(current_setting('t.oid')::uuid, 'ordered');
  raise exception 'FAIL: commandé avant la fin du délai de paiement';
exception when others then
  if sqlerrm <> 'not_allowed' then raise; end if;
end $$;

-- e. 5 mauvais codes bloquent la remise, même avec le bon code ensuite
reset role;
update open_orders set status = 'arrived', arrived_at = now() where id = current_setting('t.oid')::uuid;
update participations set status = 'paid', paid_at = now() where id = current_setting('t.pid')::uuid;
set local role authenticated;
do $$ declare v_right text := current_setting('t.hcode'); v_wrong text; begin
  v_wrong := case when v_right = '0000' then '0001' else '0000' end;
  for i in 1..5 loop
    if confirm_handover(current_setting('t.pid')::uuid, v_wrong) is distinct from false then
      raise exception 'FAIL: mauvais code de remise accepté';
    end if;
  end loop;
  if confirm_handover(current_setting('t.pid')::uuid, v_right) is distinct from false then
    raise exception 'FAIL: code de remise accepté après 5 essais';
  end if;
end $$;
reset role;
do $$ begin
  -- les essais ont bien été comptés (sinon le test ci-dessus passerait à vide)
  if (select attempts from handover_codes where participation_id = current_setting('t.pid')::uuid) <> 5
     or (select status from participations where id = current_setting('t.pid')::uuid) <> 'paid' then
    raise exception 'FAIL: essais de code non comptés';
  end if;
end $$;

-- h. code bloqué : seul le participant en tire un nouveau, les essais repartent à 0
set local role authenticated;
do $$ begin
  perform regenerate_handover_code(current_setting('t.pid')::uuid);
  raise exception 'FAIL: l''organisateur régénère le code du participant';
exception when others then
  if sqlerrm <> 'not_allowed' then raise; end if;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
do $$ begin
  if (order_view(current_setting('t.code'))->'me'->>'code_locked')::boolean is distinct from true then
    raise exception 'FAIL: code_locked absent après 5 essais';
  end if;
end $$;
select set_config('t.hcode2', regenerate_handover_code(current_setting('t.pid')::uuid), true);
do $$ declare v jsonb := order_view(current_setting('t.code')); begin
  if (v->'me'->>'code_locked')::boolean or v->'me'->>'code' is distinct from current_setting('t.hcode2') then
    raise exception 'FAIL: nouveau code non appliqué';
  end if;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
do $$ begin
  if confirm_handover(current_setting('t.pid')::uuid, current_setting('t.hcode2')) is distinct from true then
    raise exception 'FAIL: nouveau code de remise refusé';
  end if;
end $$;

select 'ALL RLS CHECKS PASSED' as result;
rollback;
