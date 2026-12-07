-- Fil privé organisateur ↔ participant pour se retrouver à la remise (décision du 07/12/2026).
-- Un fil par participation ; lisible par ses deux parties, écrit tant que la remise n'a pas eu lieu.
create table messages (
  id bigint generated always as identity primary key,
  participation_id uuid not null references participations on delete cascade,
  author uuid not null references profiles default auth.uid(),
  body text not null check (length(trim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index on messages (participation_id, id);
alter table messages enable row level security;

-- Partie au fil : le participant lui-même ou l'organisateur de la commande.
create function chat_party(p_participation uuid, p_write boolean default false) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from participations pa join open_orders o on o.id = pa.order_id
    where pa.id = p_participation and not pa.is_organiser
      and auth.uid() in (pa.member, o.organiser)
      and (not p_write or (pa.status in ('accepted', 'paid') and o.status not in ('done', 'cancelled'))))
$$;
revoke execute on function chat_party(uuid, boolean) from public, anon;
grant execute on function chat_party(uuid, boolean) to authenticated;

create policy chat_read on messages for select using (chat_party(participation_id));
create policy chat_write on messages for insert with check (author = auth.uid() and chat_party(participation_id, true));
grant select, insert on messages to authenticated;

-- Temps réel (Realtime applique la RLS ci-dessus) et e-mail « nouveau message » via notify.
alter publication supabase_realtime add table messages;
create trigger notify_messages after insert on messages for each row execute function notify_webhook();
