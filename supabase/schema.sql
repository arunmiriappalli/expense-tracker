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
