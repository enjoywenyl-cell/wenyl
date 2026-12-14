-- Avis et tableau de suivi (migration 0017). SQL Editor ; tout est annulé à la fin.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin5@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', 'user5@test.local');
insert into admins values ('00000000-0000-0000-0000-0000000000a1');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', true);

do $$ begin
  -- a. un utilisateur envoie un avis, ne lit pas le tableau
  perform send_feedback('Super idée', '{"where":"test"}');
  begin
    perform admin_stats();
    raise exception 'FAIL a1: admin_stats ouvert à un non-admin';
  exception when others then
    if sqlerrm <> 'not_allowed' then raise; end if;
  end;
  -- b. plafond de 20 avis par jour
  for i in 2..20 loop perform send_feedback('avis ' || i); end loop;
  begin
    perform send_feedback('un de trop');
    raise exception 'FAIL b1: 21e avis accepté';
  exception when others then
    if sqlerrm <> 'too_many' then raise; end if;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
do $$ declare s jsonb := admin_stats(); begin
  -- c. l'admin voit l'avis, les compteurs sont là
  if not exists (select 1 from jsonb_array_elements(s->'feedback') f where f->>'body' = 'Super idée' and f->>'email' = 'user5@test.local') then
    raise exception 'FAIL c1: avis absent %', s->'feedback';
  end if;
  if s->'users'->>'total' is null or s->'orders' is null then raise exception 'FAIL c2: %', s; end if;
  -- d. séries du tableau (0018) : 90 jours, paiements comptés
  if jsonb_array_length(s->'days') <> 90 or s->'payments'->>'count' is null then raise exception 'FAIL d1: %', s->'payments'; end if;
  -- e. localisations (0019)
  if jsonb_typeof(admin_places()->'users') <> 'array' then raise exception 'FAIL e1: %', admin_places(); end if;
end $$;

-- f. compte exclu du suivi (0020) : son avis disparaît du tableau
reset role;
insert into stats_excluded values ('00000000-0000-0000-0000-0000000000a2');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
do $$ begin
  if exists (select 1 from jsonb_array_elements(admin_stats()->'feedback') f where f->>'body' = 'Super idée') then
    raise exception 'FAIL f1: compte exclu encore compté';
  end if;
  raise notice 'ALL BETA OPS CHECKS PASSED';
end $$;

rollback;
