create table if not exists settings (
  key text primary key,
  value text not null,
  updated_at timestamptz default now()
);

-- Tracks Gmail message IDs that have already been processed.
-- Prevents re-downloading and re-parsing emails on subsequent syncs.
-- A message is NOT recorded if extraction failed due to a wrong/missing password,
-- so fixing the password in .env.local and re-syncing will retry it automatically.
create table if not exists gmail_synced_messages (
  message_id text primary key,
  account text not null,
  synced_at timestamptz default now()
);
