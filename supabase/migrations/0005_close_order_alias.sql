-- close_order : l'alias d du contrôle des parts entrait en conflit avec la variable d (42702).
create or replace function close_order(p_order uuid, p_shipping_cents int, p_tax_cents int, p_dues jsonb) returns open_orders
language plpgsql security definer set search_path = public, extensions as $$
declare o open_orders; d jsonb;
begin
  select * into o from open_orders where id = p_order and organiser = auth.uid() and status = 'open' for update;
  if o.id is null then raise exception 'not_allowed'; end if;
  -- Une part par participation acceptée (organisateur compris), ni plus ni moins, sans doublon.
  if (select coalesce(array_agg((e->>'participation_id')::uuid order by (e->>'participation_id')::uuid), '{}')
      from jsonb_array_elements(p_dues) e)
     is distinct from (select coalesce(array_agg(id order by id), '{}') from participations
                       where order_id = p_order and status = 'accepted') then
    raise exception 'not_allowed';
  end if;
  -- ponytail: parts calculées par l'extension de l'organisateur (shared/split.js) ;
  -- chaque membre voit le port total et son nombre de disques pour vérifier.
  for d in select * from jsonb_array_elements(p_dues) loop
    update participations set ship_cents = (d->>'ship_cents')::int, tax_cents = (d->>'tax_cents')::int,
      due_cents = (d->>'due_cents')::int
    where id = (d->>'participation_id')::uuid and order_id = p_order and status = 'accepted';
  end loop;
  -- Plafond de 60 € par participant, port compris, pour les 3 premières commandes de l'organisateur.
  if done_orders_count(o.organiser) < 3 and exists (
       select 1 from participations where order_id = p_order and status = 'accepted'
         and not is_organiser and due_cents > 6000) then
    raise exception 'over_cap';
  end if;
  update participations set status = 'removed' where order_id = p_order and status = 'requested';
  update participations set status = 'paid', paid_at = now() where order_id = p_order and is_organiser;
  update open_orders set status = 'closed', closed_at = now(), shipping_cents = p_shipping_cents, tax_cents = p_tax_cents
  where id = p_order returning * into o;
  return o;
end $$;
