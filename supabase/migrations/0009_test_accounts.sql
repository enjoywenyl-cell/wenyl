-- Comptes Discogs de test dispensés de l'ancienneté de 3 mois pour participer.
-- Rempli à la main sur le projet de test uniquement ; doit rester vide en beta.
create table test_accounts (discogs_username text primary key, note text, created_at timestamptz not null default now());
alter table test_accounts enable row level security;

create or replace function request_join(p_code text, p_records jsonb) returns participations
language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; o open_orders; pa participations; goods int;
begin
  select * into me from profiles where id = auth.uid();
  if me.id is null then raise exception 'not_signed_in'; end if;
  if (me.discogs_since is null or me.discogs_since > current_date - interval '3 months')
     and not exists (select 1 from test_accounts where lower(discogs_username) = lower(me.discogs_username)) then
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
