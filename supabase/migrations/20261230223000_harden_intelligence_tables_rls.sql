-- Keep FINTRAX intelligence storage server-only.
-- The ingestion worker connects with the server-side POSTGRES_URL.
-- No browser-facing policies are created for these internal tables.

alter table private.intelligence_companies enable row level security;
alter table private.intelligence_runs enable row level security;
alter table private.intelligence_sources enable row level security;

revoke all on table
  private.intelligence_companies,
  private.intelligence_runs,
  private.intelligence_sources
from anon, authenticated;
