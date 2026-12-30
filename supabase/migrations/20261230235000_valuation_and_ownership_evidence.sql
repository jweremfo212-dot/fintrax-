create table if not exists private.intelligence_valuations (
  id bigint generated always as identity primary key,
  entity_id uuid not null references private.intelligence_entities(id) on delete cascade,
  valuation_type text not null check (valuation_type in ('market_cap','enterprise_value','private_equity_valuation','asset_value','net_worth')),
  value_numeric numeric(30,4) not null check (value_numeric >= 0),
  currency_code char(3) not null,
  as_of timestamptz not null,
  published_at timestamptz,
  source_key text not null,
  source_url text not null,
  evidence_class text not null check (evidence_class in ('primary','reported','estimate','derived')),
  confidence numeric(4,3) check (confidence between 0 and 1),
  methodology text not null,
  assumptions jsonb not null default '{}'::jsonb,
  content_hash text not null,
  created_at timestamptz not null default now(),
  unique(entity_id,valuation_type,source_key,content_hash)
);
create index if not exists intelligence_valuations_latest_idx
  on private.intelligence_valuations(entity_id,valuation_type,as_of desc);
alter table private.intelligence_valuations enable row level security;
revoke all on table private.intelligence_valuations from anon, authenticated;

create table if not exists private.intelligence_ownership (
  id bigint generated always as identity primary key,
  owner_entity_id uuid references private.intelligence_entities(id) on delete set null,
  subject_entity_id uuid not null references private.intelligence_entities(id) on delete cascade,
  ownership_type text not null,
  stake_percent numeric(12,8) check (stake_percent between 0 and 100),
  shares numeric(30,4),
  as_of timestamptz not null,
  source_key text not null,
  source_url text not null,
  evidence_class text not null check (evidence_class in ('primary','reported','estimate','derived')),
  confidence numeric(4,3) check (confidence between 0 and 1),
  methodology text not null,
  content_hash text not null,
  created_at timestamptz not null default now(),
  unique(subject_entity_id,owner_entity_id,ownership_type,source_key,content_hash)
);
create index if not exists intelligence_ownership_subject_idx
  on private.intelligence_ownership(subject_entity_id,as_of desc);
alter table private.intelligence_ownership enable row level security;
revoke all on table private.intelligence_ownership from anon, authenticated;
