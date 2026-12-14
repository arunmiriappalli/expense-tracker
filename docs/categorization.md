# How transactions get their category and alias

A transaction's category can come from four places. They are listed here in the
order they happen.

1. **Regex rules** run when a statement is parsed (`src/lib/categorize.ts`).
2. **Email resolvers** run on each Gmail sync and from buttons on `/upload`. They pair a
   transaction with an order or receipt email to fix its category and name it.
3. **Manual edits** happen in the UI.
4. **One-off backfills** are run when the rules change (see "Changing a rule").

## `category_source`: who set the category

There is a DB check constraint on this column in `supabase/schema.sql`. Adding a
value means changing the constraint there **and** in the live DB.

| value    | set by | may be overwritten by |
|----------|--------|-----------------------|
| `auto`   | `categorize()` at parse time | resolvers, rule backfills, the user |
| `manual` | user edit in the UI (`PATCH /api/transactions`) | nothing automatic. Resolvers may only *add an alias* |
| `ishop`  | `src/lib/ishop.ts` (iShop Rewards vouchers/flights/hotels) | the user |
| `uber`   | `src/lib/uber.ts` (Uber rides paid by UPI to the driver) | the user, or a later Uber resolve |
| `shop`   | `src/lib/shopOrders.ts` (online shop orders) | the user, or a later shop resolve |

**Rule of thumb:** code may freely change `auto` rows. It must never change the
category of a `manual` row. Matched resolver rows keep their own source so that a
re-run can recognise them, which keeps the resolvers idempotent.

## Aliases (display names)

These are separate from the category. `TransactionList` shows
`transaction_alias ?? payee alias ?? description`.

- **`transactions.transaction_alias`** is per transaction. Resolvers write it, e.g.
  "Uber" or a shop's name. Use it when the same bank descriptor hides a
  different purchase each time.
- **`payee_aliases`** is per payee, keyed by `(recurringKey(description), card_holder)`
  from `src/lib/recurringKey.ts`. The user sets these in the UI, e.g.
  "<payee name tokens>" → "Maid's Salary". It applies to every past and future payment
  to that payee.

## 1. Regex rules (`src/lib/categorize.ts`)

- `RULES` is an ordered list of `[matcher, category]`, and **the first match wins**.
  - Transfer comes first, so card bill payments and self-transfers never count as spend.
  - `^upi/` → `UPI` is the last catch-all.
  - Anything that matches no rule is `Other`.
- All rules are matched against `withoutPaymentRail(description)`, not the raw
  description (see below).
- **The repo is public. Never put household-specific data in `categorize.ts`**
  (or anywhere else in git): names of people paid (maid, landlord, vendors),
  phone numbers, UPI handles, local shops, stocks held, card digits, IFSCs.
  These go in `config/personal.local.json` (gitignored), under
  `categoryPatterns.<rule id>`. `withPersonal('<rule id>', …)` ORs those
  alternatives into that rule at startup. Rule ids: `transfer`, `investments`,
  `food`, `groceries`, `shopping`, `utilities`, `housing`, `health`, `education`.
  The file's shape is in `config/personal.example.json`, loaded by
  `src/lib/personalConfig.ts` (server-only; set `PERSONAL_CONFIG_PATH` to
  override the location). The server must be restarted after editing it.
- `categorize.ts` is server-only because it reads that file. Client components
  import `CATEGORIES` / `ESSENTIAL_CATEGORIES` from `src/lib/categories.ts`.
  Adding a category means adding it to that list too.
- Code comments and docs use made-up examples (Acme, Someshop), never real payees.

### Gotcha: the payee's *bank* is part of UPI descriptions

UPI descriptions include the payee's bank and UPI handle:

```
UPI/P2M/<ref>/<PAYEE>/<note>/<PAYEE'S BANK>            (Axis: payee is segment 3)
UPI/<payee>/<vpa or note>/<note>/<BANK>/<ref>/...      (ICICI: payee is segment 1)
SHOPNAME UPI/SHOPNAME/XXabcd@mairtel/...               (handle on Airtel)
```

A shop that banks with **Airtel Payments Bank** used to be categorised as an Airtel
phone bill (Utilities). One that banks with **NSDL Payments Bank** used to become
Investments. `withoutPaymentRail()` removes the `@mairtel` handle and any segment
*after the payee* that names one of these payments banks. Every rule runs on what
remains. The payee itself is kept, so the spouse's bill payments
(`UPI/P2M/<ref>/Airtel Bill Payments /…`) are still Utilities. Real Airtel bills
look like this:

- card: `AIRTEL PAYMENTS BANK L`, `BHARTI AIRTEL LTD`, `PTM*BHARTI AIRTEL`, `PAYAIRTEL`
- UPI: the payee is "Airtel Payments Bank" / "Airtel Bill Payments"

If another payments bank starts causing false matches, add it to `PAYMENTS_BANK_SEGMENT`.

## 2. Email resolvers

All three follow the same pattern:

1. Fetch the emails from Gmail and parse each into `{date, amount, name}`.
2. Load candidate transactions near those dates.
3. Score every plausible (email, transaction) pair and assign them greedily, one to
   one, best first.
4. Update the matched rows.

Each resolver takes a `lookbackDays` argument:

- Gmail sync (`src/app/api/gmail/sync/route.ts`) passes **60 days**, to cover the gap
  between a purchase and the statement that contains it.
- The `/upload` buttons pass `null`, which means the full history.

`resolveShopOrders` also supports `{ dryRun: true }`, which returns the planned
changes without writing anything. Use it before applying any change to the matching
logic.

### Uber: `src/lib/uber.ts`

- **Emails:** `from:noreply@uber.com subject:"trip with Uber"`, in the spouse's mailbox.
  Only rides paid "Cash" or "UPI" are used; "Cash" really means UPI to the driver.
  Uber Cash (wallet) rides are skipped.
- **Matching:** UPI debits from the same card holder. Amount within −₹1 to +₹2 of the
  fare (UPI is usually the fare rounded up), date within ±1 day. A fuzzy match between
  the driver name and the UPI payee breaks ties.
- **Result:** auto rows become `Travel` + alias "Uber" with source `uber`. Manual
  Travel rows only get the alias.

### Shop orders: `src/lib/shopOrders.ts`

**Emails:** two Gmail queries, combined.

- Shopify order confirmations (`*shopifyemail.com`) and Razorpay
  "Payment successful for X" receipts (`no-reply@razorpay.com`).
- "order confirmed/placed/received/thank you" emails from **any** sender. This
  excludes Shopify, Razorpay, Shiprocket and iShop, and subjects about shipping,
  delivery, returns or reviews.

**Email kinds:**

- **`shopify`:** sent from `shopifyemail.com`, or using the Shopify template on a
  shop's own domain. Always a shop.
- **`razorpay`:** Razorpay is a payment gateway used for anything. Seen in real data:
  medical council fees, insurance, NoBroker, smallcase, Rapido, NPTEL.
- **`email`:** any other shop's confirmation. The total is taken from the first
  "Grand Total / Order Total / Amount Paid / Total" label.

**Merging:** emails for the same purchase (amount within ₹1, date within 1 day) are
merged. The shop name is taken from Shopify first, then other email, then Razorpay.
The amount and date come from Razorpay when available.

**Matching:** any card holder, since spouses order on each other's cards. Amount
within ₹1, transaction date from 1 day before to 2 days after the order.

**What gets changed:**

- Only `auto` rows with a generic category (`Other`/`UPI`) are recategorised:
  - Shopify orders become Shopping.
  - Razorpay or other-email orders get the shop name's own rule category if it has
    one (Audible → Subscriptions). Otherwise they become Shopping, unless the name
    matches `NON_RETAIL` (insurance, council, hospital…), in which case they are
    left alone.
- `auto` rows that already have a specific category keep it. Shopify ones only get
  the alias (e.g. an online coffee roaster stays Food & Dining).
- `manual` Shopping rows only get the alias.
- `shop` rows that are already named are never renamed.
- **Loox** emails are review requests with no amount, so they are not used.

### iShop: `src/lib/ishop.ts`, `src/app/api/gmail/resolve-ishop`

This one only runs from the button. It matches `I SHOP` / `REWARD360` card charges
against iShopRewards order emails (vouchers, flights, hotels, buses) and sets the
category from the items.

## Changing a rule

New rules apply automatically only to **newly parsed** rows. To update existing data:

1. Keep a copy of the old `categorize.ts`.
2. For `category_source = 'auto'` rows where `stored category == oldCategorize(desc)`
   and `newCategorize(desc) != stored`, update the category. This changes only rows
   whose category came from the rule you edited, not ones a resolver or the user set.
3. Print the list and review it before writing.

## Dashboard semantics

- Spend totals use `type = 'debit'` and exclude `Transfer`, `Rewards` and `Investments`.
- The By Category and Month on Month pages show all debit categories.
