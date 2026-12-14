-- Beta (14/12/2026) : avis des utilisateurs et tableau de suivi réservé aux admins.
-- Admin : ligne dans admins, posée à la main dans le SQL Editor (insert into admins select id from auth.users where email = '…').

create table if not exists feedback (
  id bigint generated always as identity primary key,
  author uuid references auth.users on delete set null default auth.uid(),
  body text not null check (length(body) between 1 and 2000),
  context jsonb not null default '{}',
  created_at timestamptz not null default now()
);
alter table feedback enable row level security;

create table if not exists admins (user_id uuid primary key references auth.users on delete cascade);
alter table admins enable row level security;

-- 20 avis par jour et par compte au plus ; context = { where, version, code } fourni par l'appelant (≤ 1 ko).
create or replace function send_feedback(p_body text, p_context jsonb default '{}') returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if (select count(*) from feedback where author = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'too_many';
  end if;
  insert into feedback (author, body, context)
  values (auth.uid(), trim(p_body), case when length(coalesce(p_context, '{}')::text) <= 1000 then coalesce(p_context, '{}') else '{}' end);
end $$;

create or replace function admin_stats() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from admins where user_id = auth.uid()) then raise exception 'not_allowed'; end if;
  return jsonb_build_object(
    'users', (select jsonb_build_object(
      'total', count(*),
      'discogs', count(discogs_username),
      'located', count(location),
      'new7', count(*) filter (where created_at > now() - interval '7 days')) from profiles),
    'orders', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from open_orders group by status) s),
    'orders7', (select count(*) from open_orders where created_at > now() - interval '7 days'),
    'members', (select coalesce(jsonb_object_agg(status, n), '{}')
                from (select status, count(*) n from participations where not is_organiser group by status) s),
    -- Commandes passées (au-delà de la clôture) : combien de membres acceptés en moyenne.
    'avg_members', (select round(avg(n), 1) from (
      select count(*) filter (where pa.status in ('accepted', 'paid', 'handed', 'not_collected') and not pa.is_organiser) n
      from open_orders o join participations pa on pa.order_id = o.id
      where o.status in ('closed', 'ordered', 'arrived', 'done') group by o.id) s),
    'savings', (select coalesce(jsonb_object_agg(currency, cents), '{}') from (
      select o.currency, sum(pa.solo_ship_cents - pa.ship_cents) cents
      from participations pa join open_orders o on o.id = pa.order_id
      where pa.status in ('paid', 'handed') and pa.solo_ship_cents > pa.ship_cents group by o.currency) s),
    'weeks', (select coalesce(jsonb_agg(jsonb_build_object('week', w, 'orders', n) order by w), '[]') from (
      select to_char(date_trunc('week', created_at), 'YYYY-MM-DD') w, count(*) n
      from open_orders where created_at > now() - interval '8 weeks' group by 1) s),
    'recent', (select coalesce(jsonb_agg(r order by r.created_at desc), '[]') from (
      select o.code, o.seller, o.station, o.status, o.currency, o.created_at,
        (select discogs_username from profiles where id = o.organiser) organiser,
        (select count(*) from participations pa where pa.order_id = o.id and not pa.is_organiser
           and pa.status in ('requested', 'accepted', 'paid', 'handed')) members
      from open_orders o order by o.created_at desc limit 30) r),
    'feedback', (select coalesce(jsonb_agg(f order by f.created_at desc), '[]') from (
      select fb.created_at, fb.body, fb.context, p.discogs_username username, u.email
      from feedback fb left join profiles p on p.id = fb.author left join auth.users u on u.id = fb.author
      order by fb.created_at desc limit 100) f));
end $$;

revoke all on function send_feedback(text, jsonb), admin_stats() from public, anon;
grant execute on function send_feedback(text, jsonb), admin_stats() to authenticated;

notify pgrst, 'reload schema';
