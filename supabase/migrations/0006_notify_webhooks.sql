-- Webhooks vers l'Edge Function notify, en SQL (pg_net), sans l'interface Database Webhooks.
-- Authentification : secret aléatoire généré en base (Vault), lu par le trigger et par notify (service_role).
create extension if not exists pg_net;

select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'notify_secret')
where not exists (select 1 from vault.secrets where name = 'notify_secret');

create function notify_secret() returns text
language sql stable security definer set search_path = public, extensions as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'notify_secret'
$$;
revoke execute on function notify_secret() from public, anon, authenticated;
grant execute on function notify_secret() to service_role;

create function notify_webhook() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := 'https://hzuzkbqsrybadrfispbw.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || notify_secret()),
    body := jsonb_build_object('type', tg_op, 'table', tg_table_name,
      'record', to_jsonb(new), 'old_record', case when tg_op = 'UPDATE' then to_jsonb(old) end));
  return null;
end $$;
revoke execute on function notify_webhook() from public, anon, authenticated;

create trigger notify_participations after insert or update on participations
  for each row execute function notify_webhook();
create trigger notify_orders after update on open_orders
  for each row execute function notify_webhook();
