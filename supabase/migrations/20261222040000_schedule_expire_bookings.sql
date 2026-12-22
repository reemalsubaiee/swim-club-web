-- Every hour, at minute 0: call the expire-bookings edge function.
-- pg_cron runs the job; pg_net makes the HTTP call; the shared secret comes from Vault.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'expire-awaiting-bookings',
  '0 * * * *',
  $$
  select net.http_post(
    url     := 'https://vpqitddjwdkrvfgfgqhw.supabase.co/functions/v1/expire-bookings',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'expire_bookings_cron_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);
