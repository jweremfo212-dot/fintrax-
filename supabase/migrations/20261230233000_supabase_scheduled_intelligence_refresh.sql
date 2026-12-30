-- Move scheduled intelligence ingestion off GitHub Actions.
-- Supabase Postgres Cron triggers the existing Render API; the token is stored in Vault.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create table if not exists private.intelligence_refresh_auth (
  singleton boolean primary key default true check (singleton),
  token_hash text not null,
  updated_at timestamptz not null default now()
);

alter table private.intelligence_refresh_auth enable row level security;
revoke all on table private.intelligence_refresh_auth from anon, authenticated;

do $$
declare
  refresh_token text;
begin
  select decrypted_secret
    into refresh_token
    from vault.decrypted_secrets
   where name = 'fintrax_intelligence_refresh_token'
   limit 1;

  if refresh_token is null then
    refresh_token := encode(gen_random_bytes(32), 'hex');
    perform vault.create_secret(
      refresh_token,
      'fintrax_intelligence_refresh_token',
      'Private token used by Supabase Cron to trigger FINTRAX intelligence refresh.'
    );
  end if;

  insert into private.intelligence_refresh_auth(singleton, token_hash, updated_at)
  values (true, encode(digest(refresh_token, 'sha256'), 'hex'), now())
  on conflict (singleton) do update
    set token_hash = excluded.token_hash,
        updated_at = excluded.updated_at;
end
$$;

select cron.unschedule(jobid)
  from cron.job
 where jobname = 'fintrax-intelligence-refresh';

select cron.schedule(
  'fintrax-intelligence-refresh',
  '*/15 * * * *',
  $cron$
    select net.http_post(
      url := 'https://fintrax-zfue.onrender.com/api/intelligence/refresh',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-fintrax-refresh-token',
        (select decrypted_secret
           from vault.decrypted_secrets
          where name = 'fintrax_intelligence_refresh_token')
      ),
      body := jsonb_build_object(
        'trigger', 'supabase-pg-cron',
        'scheduled_at', now()
      ),
      timeout_milliseconds := 120000
    );
  $cron$
);
