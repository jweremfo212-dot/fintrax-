create table if not exists private.intelligence_stake_valuations (
 id bigserial primary key,
 ownership_id bigint not null references private.intelligence_ownership(id) on delete cascade,
 owner_entity_id uuid not null references private.intelligence_entities(id) on delete cascade,
 subject_entity_id uuid not null references private.intelligence_entities(id) on delete cascade,
 valuation_date date not null,
 value_numeric numeric(30,2) not null check(value_numeric>=0),
 currency_code char(3) not null default 'USD',
 valuation_method text not null,
 share_price numeric(24,8),
 share_price_date date,
 company_value numeric(30,2),
 company_value_date timestamptz,
 as_of timestamptz not null default now(),
 source_key text not null,
 source_url text,
 confidence numeric(4,3) check(confidence is null or (confidence>=0 and confidence<=1)),
 created_at timestamptz not null default now(),
 unique(ownership_id,valuation_date)
);
create index if not exists intelligence_stake_values_owner_date_idx on private.intelligence_stake_valuations(owner_entity_id,valuation_date desc);
create index if not exists intelligence_stake_values_subject_date_idx on private.intelligence_stake_valuations(subject_entity_id,valuation_date desc);
alter table private.intelligence_stake_valuations enable row level security;
revoke all on table private.intelligence_stake_valuations from anon,authenticated;

insert into private.intelligence_entities(entity_type,canonical_name,slug,country_code,description,identifiers,attributes,verification_status)
select 'person',v.name,v.slug,v.country,v.description,'{}'::jsonb,
 jsonb_build_object('tracking_status','watchlist_seed','record_note','Watchlist identity only; no net-worth or ownership claim is implied.'),'unverified'
from (values
 ('Elon Musk','elon-musk','US','Technology entrepreneur and industrialist.'),
 ('Jeff Bezos','jeff-bezos','US','Amazon founder and investor.'),
 ('Mark Zuckerberg','mark-zuckerberg','US','Meta co-founder and executive.'),
 ('Larry Ellison','larry-ellison','US','Oracle co-founder and technology investor.'),
 ('Dario Amodei','dario-amodei','US','Anthropic co-founder and chief executive.'),
 ('Sam Altman','sam-altman','US','OpenAI co-founder, chief executive and investor.'),
 ('Warren Buffett','warren-buffett','US','Investor and Berkshire Hathaway leader.'),
 ('Bernard Arnault','bernard-arnault','FR','LVMH chairman and luxury-goods executive.'),
 ('Bill Gates','bill-gates','US','Microsoft co-founder and philanthropist.'),
 ('Steve Ballmer','steve-ballmer','US','Former Microsoft chief executive and sports-team owner.'),
 ('Jensen Huang','jensen-huang','US','NVIDIA co-founder and chief executive.'),
 ('Mukesh Ambani','mukesh-ambani','IN','Reliance Industries chairman.'),
 ('Zhong Shanshan','zhong-shanshan','CN','Chinese entrepreneur in consumer goods and healthcare.'),
 ('Aliko Dangote','aliko-dangote','NG','Nigerian industrialist and Dangote Group founder.')
) v(name,slug,country,description)
where not exists(select 1 from private.intelligence_entities e where e.entity_type='person' and (e.slug=v.slug or e.canonical_name=v.name));
