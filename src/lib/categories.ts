// Category names, safe to import from client components. The matching rules
// live in src/lib/categorize.ts (server-only — it reads the local personal
// config from disk).

export const CATEGORIES: string[] = [
  'Education', 'Entertainment', 'Food & Dining', 'Fuel', 'Government', 'Groceries',
  'Health', 'Housing', 'Investments', 'Other', 'Rewards', 'Shopping', 'Subscriptions',
  'Transfer', 'Travel', 'UPI', 'Utilities',
]

// Categories treated as non-discretionary (needs) vs discretionary (wants) for
// budgeting retrospection. Transfer/Investments/Rewards aren't real spend and
// are excluded from this split entirely, same as elsewhere in the app.
export const ESSENTIAL_CATEGORIES = new Set([
  'Housing', 'Utilities', 'Groceries', 'Health', 'Education', 'Fuel',
])
