create function my_location_text() returns text
language sql stable security definer set search_path = public, extensions as $$
  select st_astext(location::geometry) from profiles where id = auth.uid()
$$;

revoke execute on function my_location_text() from public, anon;
grant execute on function my_location_text() to authenticated;
