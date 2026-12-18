-- Paiement en retard : après 6 h sans paiement, l'extension retire les disques du membre du panier
-- (pending_cart_removals) et efface cart_added_at, ce qui bloquait ensuite « payé » (not_allowed).
-- L'organisateur peut désormais marquer payé un membre accepté même retiré ; son extension remet alors
-- les disques au panier (pending_cart_adds) s'ils sont encore en vente.

create or replace function set_participation_status(p_id uuid, p_status text) returns participations
language plpgsql security definer set search_path = public, extensions as $$
declare pa participations; o open_orders;
begin
  select * into o from open_orders where id = (select order_id from participations where id = p_id) for update;
  select * into pa from participations where id = p_id;
  if pa.id is null then raise exception 'not_allowed'; end if;
  if o.organiser = auth.uid() and p_status = 'accepted' and o.status = 'open' and pa.status = 'requested' and not pa.is_organiser then
    update participations set status = 'accepted', accepted_at = now() where id = p_id returning * into pa;
  elsif o.organiser = auth.uid() and p_status = 'removed' and o.status = 'open' and pa.status in ('requested','accepted') and not pa.is_organiser then
    update participations set status = 'removed', accepted_at = null where id = p_id returning * into pa;
  elsif o.organiser = auth.uid() and p_status = 'paid' and o.status = 'closed' and pa.status = 'accepted' then
    update participations set status = 'paid', paid_at = now() where id = p_id returning * into pa;
    update profiles set free_join_used = true where id = pa.member;
  elsif pa.member = auth.uid() and p_status = 'withdrawn' and o.status = 'open' and not pa.is_organiser and pa.status in ('requested','accepted') then
    update participations set status = 'withdrawn' where id = p_id returning * into pa;
  else
    raise exception 'not_allowed';
  end if;
  return pa;
end $$;

create or replace function pending_cart_adds() returns table(participation_id uuid, records jsonb, seller text)
language sql stable security definer set search_path = public, extensions as $$
  select pa.id, confirmed_records(pa.records), o.seller from participations pa join open_orders o on o.id = pa.order_id
  where o.organiser = auth.uid() and (
    (o.status = 'open' and pa.status = 'accepted'
      and (pa.cart_added_at is null or exists (select 1 from jsonb_array_elements(pa.records) r where coalesce((r->>'fresh')::boolean, false))))
    or (o.status = 'closed' and pa.status = 'paid' and pa.cart_added_at is null and not pa.is_organiser))
$$;

create or replace function mark_cart_added(p_id uuid, p_records jsonb) returns void
language sql security definer set search_path = public, extensions as $$
  update participations pa set cart_added_at = now(),
    records = p_records || (select coalesce(jsonb_agg(r), '[]') from jsonb_array_elements(pa.records) r where coalesce((r->>'pending')::boolean, false))
  from open_orders o where pa.id = p_id and o.id = pa.order_id and o.organiser = auth.uid()
    and ((o.status = 'open' and pa.status = 'accepted') or (o.status = 'closed' and pa.status = 'paid'))
$$;

notify pgrst, 'reload schema';
