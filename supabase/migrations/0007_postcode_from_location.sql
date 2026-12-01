-- Profil localisé par géolocalisation sans code postal : on prend le code postal le plus proche
-- (affiché publiquement sur la commande à la place de la position).
create function fill_postcode() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  if coalesce(new.postcode, '') = '' and new.location is not null then
    select country, postcode into new.country, new.postcode from postcodes where postcode not like '%CEDEX%'
    order by (lat - st_y(new.location::geometry))^2 + (lng - st_x(new.location::geometry))^2 limit 1;
  end if;
  return new;
end $$;
create trigger profiles_fill_postcode before insert or update on profiles
  for each row execute function fill_postcode();
update profiles set postcode = postcode where coalesce(postcode, '') = '' and location is not null;
