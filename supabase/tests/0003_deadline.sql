-- Échéance, report, clôture automatique, lignes (migration 0015). SQL Editor ; tout est annulé à la fin.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'org3@test.local'),
  ('00000000-0000-0000-0000-0000000000e2', 'member3@test.local');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
select upsert_profile('{"discogs_username":"org3_test","discogs_since":"2017-01-01","rating":99,"rating_count":200,"lat":48.8531,"lng":2.3691,"postcode":"75011"}');

-- a. date hors bornes refusée, fuseau inconnu refusé
do $$ begin
  perform open_order(jsonb_build_object('seller','s','station','Bastille','postcode','75011','lat',48.85,'lng',2.36,
    'close_date', current_date::text, 'tz','Europe/Paris'));
  raise exception 'FAIL a1: date du jour acceptée';
exception when others then if sqlerrm <> 'closes_at_out_of_range' then raise; end if;
end $$;
do $$ begin
  perform open_order(jsonb_build_object('seller','s','station','Bastille','postcode','75011','lat',48.85,'lng',2.36,
    'close_date', (current_date + 3)::text, 'tz','Mars/Olympus'));
  raise exception 'FAIL a2: fuseau inconnu accepté';
exception when others then if sqlerrm <> 'bad_tz' then raise; end if;
end $$;

-- b. ouverture : 23:59:59 heure de New York, lignes nettoyées (couleur invalide retirée, bus ignoré)
select set_config('t.code', code, true), set_config('t.oid', id::text, true)
from open_order(jsonb_build_object('seller','wax-shop','station','Bastille','postcode','75011','lat',48.8531,'lng',2.3691,
  'close_date', ((now() at time zone 'America/New_York')::date + 5)::text, 'tz','America/New_York',
  'lines', '[{"mode":"subway","ref":"1","colour":"#FFBE00"},{"mode":"subway","ref":"5","colour":"javascript:x"},{"mode":"bus","ref":"86"}]'::jsonb,
  'records', '[{"listing_id":"1","title":"A","price_cents":1000}]'::jsonb));
do $$ declare v jsonb := order_view(current_setting('t.code')); begin
  if (v->>'closes_at')::timestamptz <> ((((now() at time zone 'America/New_York')::date + 5) + time '23:59:59') at time zone 'America/New_York') then
    raise exception 'FAIL b1: %', v->>'closes_at';
  end if;
  if v->'lines' <> '[{"mode":"subway","ref":"1","colour":"#FFBE00"},{"mode":"subway","ref":"5","colour":null}]'::jsonb then
    raise exception 'FAIL b2: %', v->'lines';
  end if;
end $$;

-- c. report : une fois, au plus 7 jours après l'échéance actuelle
do $$ begin
  perform postpone_order(current_setting('t.oid')::uuid, ((now() at time zone 'America/New_York')::date + 13));
  raise exception 'FAIL c1: report de 8 jours accepté';
exception when others then if sqlerrm <> 'closes_at_out_of_range' then raise; end if;
end $$;
select postpone_order(current_setting('t.oid')::uuid, ((now() at time zone 'America/New_York')::date + 12));
do $$ begin
  if not (order_view(current_setting('t.code'))->>'postponed')::boolean then raise exception 'FAIL c2: report non noté'; end if;
  perform postpone_order(current_setting('t.oid')::uuid, ((now() at time zone 'America/New_York')::date + 13));
  raise exception 'FAIL c3: deuxième report accepté';
exception when others then if sqlerrm <> 'already_postponed' then raise; end if;
end $$;

-- d. un participant demande, un autre est accepté ; l'échéance passe
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', true);
select upsert_profile('{"discogs_username":"member3_test","discogs_since":"2020-01-01","lat":48.85,"lng":2.36,"postcode":"75011"}');
select add_record(current_setting('t.code'), '{"listing_id":"21","title":"B","price_cents":900}');
do $$ begin
  if (nearby_orders()->0->>'closes_at') is null or jsonb_array_length(nearby_orders()->0->'lines') <> 2 then
    raise exception 'FAIL d0: nearby_orders sans échéance ou lignes';
  end if;
end $$;
reset role;
update open_orders set closes_at = now() - interval '1 minute' where id = current_setting('t.oid')::uuid;
select auto_close_orders();
do $$ declare o open_orders; begin
  select * into o from open_orders where id = current_setting('t.oid')::uuid;
  if o.status <> 'closed' or o.closed_at is null or o.dues_at is not null then raise exception 'FAIL d1: % % %', o.status, o.closed_at, o.dues_at; end if;
  if exists (select 1 from participations where order_id = o.id and status = 'requested') then raise exception 'FAIL d2: demande restée en attente'; end if;
end $$;

-- e. l'organisateur calcule les parts après la clôture automatique : dues_at posé
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
select close_order(current_setting('t.oid')::uuid, 800, 0, (select jsonb_agg(jsonb_build_object('participation_id', m->>'id', 'ship_cents', 800, 'tax_cents', 0, 'due_cents', 1800))
  from jsonb_array_elements(order_view(current_setting('t.code'))->'members') m where m->>'status' = 'accepted'));
do $$ begin
  if (order_view(current_setting('t.code'))->>'dues_at') is null then raise exception 'FAIL e: dues_at absent'; end if;
end $$;

-- f. sans montants 96 h après la clôture : annulée ; 48 h : rappel marqué
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
update open_orders set dues_at = null, closed_at = now() - interval '49 hours' where id = current_setting('t.oid')::uuid;
select auto_close_orders();
do $$ begin
  if (select dues_reminded_at from open_orders where id = current_setting('t.oid')::uuid) is null then raise exception 'FAIL f1: pas de rappel à 48 h'; end if;
end $$;
update open_orders set closed_at = now() - interval '97 hours' where id = current_setting('t.oid')::uuid;
select auto_close_orders();
do $$ begin
  if (select status from open_orders where id = current_setting('t.oid')::uuid) <> 'cancelled' then raise exception 'FAIL f2: pas annulée à 96 h'; end if;
end $$;

-- g. rappel J-1 : marqué une seule fois
update open_orders set status = 'open', closed_at = null, closes_at = now() + interval '20 hours', reminded_at = null where id = current_setting('t.oid')::uuid;
select auto_close_orders();
select set_config('t.r1', (select reminded_at::text from open_orders where id = current_setting('t.oid')::uuid), true);
select auto_close_orders();
do $$ begin
  if current_setting('t.r1') = '' or (select reminded_at::text from open_orders where id = current_setting('t.oid')::uuid) <> current_setting('t.r1') then
    raise exception 'FAIL g: rappel J-1 absent ou répété';
  end if;
end $$;

select 'ALL DEADLINE CHECKS PASSED' as result;
rollback;
