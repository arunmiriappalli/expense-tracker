create table if not exists transactions (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  description text not null,
  amount numeric(12,2) not null,
  type text not null check (type in ('debit', 'credit')),
  category text not null default 'Other',
  source text not null,
  source_file_name text not null default '',
  card_holder text not null default 'self',
  statement_month int not null,
  statement_year int not null,
  created_at timestamptz default now(),

  unique(date, amount, description, source)
);

alter table transactions
  add column if not exists source_file_name text not null default '';

-- Tracks whether `category` was set by the regex-based auto-categorizer or
-- manually overridden by the user, so bulk re-categorization (e.g. after
-- adding a new rule) never clobbers a manual correction.
alter table transactions
  add column if not exists category_source text not null default 'auto'
  check (category_source in ('auto', 'manual'));

create index if not exists idx_transactions_date on transactions (date);
create index if not exists idx_transactions_year_month on transactions (statement_year, statement_month);
create index if not exists idx_transactions_category on transactions (category);
create index if not exists idx_transactions_year_type on transactions (statement_year, type);

create or replace function get_annual_stats(p_year int)
returns table(statement_month int, category text, card_holder text, total numeric)
language sql stable as $$
  select statement_month, category, card_holder, sum(amount)::numeric
  from transactions
  where statement_year = p_year and type = 'debit'
  group by statement_month, category, card_holder;
$$;

create or replace function get_distinct_years()
returns table(yr int)
language sql stable as $$
  select distinct statement_year from transactions order by statement_year;
$$;

create or replace function get_monthly_summary()
returns table(year int, month int, spend_self numeric, spend_spouse numeric, invest_self numeric, invest_spouse numeric)
language sql stable as $$
  select
    statement_year,
    statement_month,
    sum(case when card_holder = 'self'   and category not in ('Transfer', 'Rewards', 'Investments') then amount else 0 end),
    sum(case when card_holder = 'spouse' and category not in ('Transfer', 'Rewards', 'Investments') then amount else 0 end),
    sum(case when card_holder = 'self'   and category = 'Investments' then amount else 0 end),
    sum(case when card_holder = 'spouse' and category = 'Investments' then amount else 0 end)
  from transactions
  where type = 'debit'
  group by statement_year, statement_month
  order by statement_year, statement_month;
$$;

-- statement_month/statement_year used to be derived from the latest transaction
-- date in each upload batch; they are now derived per-row from each transaction's
-- own `date`. Backfill existing rows to match.
update transactions
set statement_month = extract(month from date)::int,
    statement_year = extract(year from date)::int
where statement_month <> extract(month from date)::int
   or statement_year <> extract(year from date)::int;

-- Human-readable nicknames for recurring payees (e.g. "JOHN DOE" ->
-- "House Rent"), set once per payee instead of per transaction.
-- recurring_key matches src/lib/recurringKey.ts's grouping so the alias applies
-- across statements even as reference numbers/masked handles change.
create table if not exists payee_aliases (
  id uuid primary key default gen_random_uuid(),
  recurring_key text not null,
  card_holder text not null,
  alias text not null,
  updated_at timestamptz default now(),

  unique(recurring_key, card_holder)
);

-- 'ishop' marks category/alias set by matching an iShopRewards order confirmation
-- email (src/lib/ishop.ts) — distinct from a user-typed manual edit, but still
-- protected from blind auto-recategorization the same way 'manual' is.
alter table transactions drop constraint if exists transactions_category_source_check;
-- 'uber' = UPI payment to a driver matched against an Uber trip receipt email
-- (src/lib/uber.ts).
-- 'shop' = matched to a Shopify order confirmation / Razorpay payment receipt
-- email (src/lib/shopOrders.ts).
alter table transactions add constraint transactions_category_source_check
  check (category_source in ('auto', 'manual', 'ishop', 'uber', 'shop'));

-- Per-transaction alias override. payee_aliases is keyed by (recurring_key,
-- card_holder) which is the same for every charge from a given payee — correct
-- for most recurring payments, but wrong for e.g. "I SHOP HTTPS://ISHOP", where
-- the identical bank description hides a different real-world purchase (a
-- flight, a grocery voucher, ...) every time. transaction_alias overrides the
-- payee-level alias for one specific row.
alter table transactions
  add column if not exists transaction_alias text;

