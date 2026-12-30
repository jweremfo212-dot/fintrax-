create table if not exists private.intelligence_entities (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('person','company','asset','fund','organization')),
  canonical_name text not null,
  slug text,
  country_code text,
  description text,
  identifiers jsonb not null default '{}'::jsonb,
  attributes jsonb not null default '{}'::jsonb,
  verification_status text not null default 'unverified' check (verification_status in ('unverified','partially_verified','verified','disputed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists intelligence_entities_type_name_uq on private.intelligence_entities(entity_type, lower(canonical_name));
create index if not exists intelligence_entities_slug_idx on private.intelligence_entities(slug);

create table if not exists private.intelligence_observations (
  id bigserial primary key,
  entity_id uuid references private.intelligence_entities(id) on delete cascade,
  metric_key text not null,
  value_numeric numeric,
  value_text text,
  currency_code text,
  unit text,
  period_start date,
  period_end date,
  as_of timestamptz,
  published_at timestamptz,
  source_key text not null references private.intelligence_sources(source_key),
  source_url text not null,
  evidence_class text not null default 'reported' check (evidence_class in ('primary','reported','estimate','company_claim','allegation','analysis')),
  confidence numeric(4,3) check (confidence between 0 and 1),
  methodology text,
  raw_payload jsonb not null default '{}'::jsonb,
  retrieved_at timestamptz not null default now(),
  content_hash text,
  created_at timestamptz not null default now()
);
create index if not exists intelligence_observations_entity_metric_date_idx on private.intelligence_observations(entity_id, metric_key, as_of desc);
create index if not exists intelligence_observations_source_date_idx on private.intelligence_observations(source_key, retrieved_at desc);
create unique index if not exists intelligence_observations_dedupe_uq on private.intelligence_observations(source_key, content_hash) where content_hash is not null;

create table if not exists private.intelligence_relationships (
  id bigserial primary key,
  from_entity_id uuid not null references private.intelligence_entities(id) on delete cascade,
  relationship_type text not null,
  to_entity_id uuid not null references private.intelligence_entities(id) on delete cascade,
  ownership_percent numeric(9,5),
  value_numeric numeric,
  currency_code text,
  valid_from date,
  valid_to date,
  source_key text not null references private.intelligence_sources(source_key),
  source_url text not null,
  evidence_class text not null default 'reported' check (evidence_class in ('primary','reported','estimate','company_claim','allegation','analysis')),
  confidence numeric(4,3) check (confidence between 0 and 1),
  retrieved_at timestamptz not null default now(),
  raw_payload jsonb not null default '{}'::jsonb,
  check (from_entity_id <> to_entity_id)
);
create index if not exists intelligence_relationships_from_idx on private.intelligence_relationships(from_entity_id, relationship_type);
create index if not exists intelligence_relationships_to_idx on private.intelligence_relationships(to_entity_id, relationship_type);

create table if not exists private.intelligence_source_cursors (
  source_key text primary key references private.intelligence_sources(source_key) on delete cascade,
  cursor jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table private.intelligence_entities enable row level security;
alter table private.intelligence_observations enable row level security;
alter table private.intelligence_relationships enable row level security;
alter table private.intelligence_source_cursors enable row level security;
revoke all on table private.intelligence_entities, private.intelligence_observations, private.intelligence_relationships, private.intelligence_source_cursors from anon, authenticated;

insert into private.intelligence_sources(source_key,source_name,source_url,source_type,coverage,licensing_note,enabled)
values
('gleif_lei','Global Legal Entity Identifier Foundation','https://api.gleif.org/api/v1/lei-records','registry','Global legal entities with LEIs; not a complete company universe','Public GLEIF API; retain attribution and observe API terms',true),
('sec_edgar_companyfacts','US SEC EDGAR Company Facts','https://www.sec.gov/edgar/sec-api-documentation','regulatory','US SEC registrants and reported XBRL facts','Public SEC data; comply with SEC fair-access policy',true),
('world_bank_indicators','World Bank Open Data Indicators','https://api.worldbank.org/v2/','macro','Country-level macroeconomic indicators','World Bank open data; retain indicator and country metadata',true)
on conflict (source_key) do update set source_name=excluded.source_name,source_url=excluded.source_url,source_type=excluded.source_type,coverage=excluded.coverage,licensing_note=excluded.licensing_note,enabled=excluded.enabled,updated_at=now();
