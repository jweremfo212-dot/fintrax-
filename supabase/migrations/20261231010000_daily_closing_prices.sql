create table if not exists private.market_daily_prices (
  id bigserial primary key,
  symbol text not null,
  market text not null default 'US',
  trading_date date not null,
  open numeric,
  high numeric,
  low numeric,
  close numeric not null,
  volume numeric,
  vwap numeric,
  currency text not null default 'USD',
  provider text not null,
  feed text not null,
  retrieved_at timestamptz not null default now(),
  source_url text not null,
  unique(symbol, market, trading_date)
);
create index if not exists market_daily_prices_symbol_date_idx
  on private.market_daily_prices(symbol, trading_date desc);
create table if not exists private.market_daily_sync (
  market text primary key,
  trading_date date not null,
  status text not null,
  symbols_requested integer not null default 0,
  bars_saved integer not null default 0,
  completed_at timestamptz,
  error text
);
alter table private.market_daily_prices enable row level security;
alter table private.market_daily_sync enable row level security;
revoke all on private.market_daily_prices from anon, authenticated;
revoke all on private.market_daily_sync from anon, authenticated;
