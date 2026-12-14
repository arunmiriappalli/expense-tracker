import { sql } from '@/lib/db/client'
import { searchMessages, getMessage, GmailMessage } from '@/lib/gmail'
import { categorize } from '@/lib/categorize'

// Online shop orders often reach the bank statement under an unrecognisable
// descriptor (the shop's legal entity, the owner's name, or the payment
// gateway's code). Shopify order confirmations and Razorpay payment
// receipts carry the shop name and the exact amount, so we can pair them up.
//
// - Shopify "Order … confirmed" emails are always a shop purchase → Shopping.
// - Razorpay is a payment gateway used for anything (medical council fees,
//   insurance, rent platforms, investments), so a Razorpay receipt alone only
//   recategorizes a transaction whose current category is generic.
// - Order confirmations from any other sender (shops on their own domain,
//   e.g. care@someshop.in): if the email is the Shopify template it is
//   treated like Shopify; otherwise like Razorpay (generic categories only).
// - Loox emails are review requests with no amount, so they can't be matched.

const ORDER_QUERIES = [
  [
    'from:(shopifyemail.com OR no-reply@razorpay.com)',
    '(subject:confirmed OR subject:"Payment successful" OR subject:"Great choice")',
  ].join(' '),
  [
    'subject:order',
    '(subject:confirmed OR subject:confirmation OR subject:placed OR subject:received OR subject:"thank you" OR subject:thanks OR subject:successful)',
    // iShop orders have their own resolver (src/lib/ishop.ts).
    '-from:(shopifyemail.com OR razorpay.com OR shiprocket.in OR ishoprewards.com)',
  ].join(' '),
]

// Subjects of order *updates* rather than the order itself.
const NOT_AN_ORDER = /ship|deliver|dispatch|cancel|refund|return|out for|track|review|how did it go|feedback|rate |invoice for your return/i
const IS_ORDER_CONFIRMATION = /order/i

const GENERIC_CATEGORIES = ['Other', 'UPI']

// Razorpay merchants seen in real receipts that are not shops.
const NON_RETAIL = /insurance|assurance|foundation|council|medical|hospital|clinic|neuro|radiology|diagnostic|health|nptel|\biit\b|university|school|academy|education|transport|software|technologies|defmacro|broker|smallcase|tickertape|matrimony|saavn|eventures|eazydiner|prepladder|salonsurf/i

export interface ShopOrder {
  messageIds: string[]
  date: string // YYYY-MM-DD
  amount: number
  shop: string
  /** True when a Shopify order confirmation backs this purchase. */
  shopify: boolean
  source: 'shopify' | 'razorpay' | 'email'
}

interface Candidate {
  id: string
  date: string
  amount: string
  description: string
  category: string
  category_source: string
  transaction_alias: string | null
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function flatten(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&#8377;/g, '₹')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
}

const GENERIC_SENDER = /^(no-?reply|orders?|order updates?|support|team|customer (care|support)|info|hello|care|notifications?|updates?|store)$/i

function senderName(from: string, fromEmail = ''): string {
  const name = from.replace(/<[^>]*>/, '').replace(/^"|"$/g, '').trim()
  if (name && !GENERIC_SENDER.test(name) && !name.includes('@')) return name
  // care@someshop.in → Someshop
  const domain = fromEmail.split('@')[1]?.split('.') ?? []
  const label = domain.length > 2 && ['mail', 'email', 'em', 'e', 'mailer', 'info', 'news', 'm', 't'].includes(domain[0]) ? domain[1] : domain[0]
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : name
}

function cleanShopName(name: string): string {
  const stripped = name
    .replace(/["“”]/g, '')
    .split(/\s+[-–|]\s+/)[0] // "Acme - Natural. Honest. Simple." → "Acme"
    .replace(/\s+(private limited|pvt\.? ltd\.?|limited|ltd\.?)$/i, '')
    .trim()
  // "ACMEWEAR" → "Acmewear"; leave mixed-case names ("Hello Acme") alone.
  if (stripped === stripped.toUpperCase()) {
    return stripped.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())
  }
  return stripped
}

// Shopify themes vary: "Total" / "Total:", "Rs. 1,599.00" / "₹1,993" / "₹ 1,043.00".
// The first Total line is the order total (a later "Total paid today Rs. 0.00"
// appears on cash-on-delivery orders).
function parseShopify(msg: GmailMessage): ShopOrder | null {
  const flat = flatten(msg.htmlBody)
  const m = flat.match(/^Total:?\n(?:Rs\.?|₹)\s*([\d,]+(?:\.\d+)?)/m)
  if (!m) return null
  const amount = parseFloat(m[1].replace(/,/g, ''))
  if (!amount) return null
  return { messageIds: [msg.id], date: msg.date, amount, shop: cleanShopName(senderName(msg.from, msg.fromEmail)), shopify: true, source: 'shopify' }
}

function looksLikeShopifyTemplate(flat: string): boolean {
  return /^View your order$/m.test(flat) && /^Order summary$/im.test(flat) && /^Total:?$/m.test(flat)
}

const CURRENCY_AMOUNT = String.raw`(?:Rs\.?|₹|INR)\s*([\d,]+(?:\.\d{1,2})?)`
const TOTAL_LABELS = [
  'Grand Total', 'Order Total', 'Total Amount', 'Amount Paid', 'Total Paid', 'Total Payable',
  'Amount Payable', 'Net Payable', 'Order Amount', 'Total',
]

// Any other shop's confirmation: take the first labelled total, with the amount
// on the same line or the next one.
function parseGenericOrder(msg: GmailMessage, flat: string): ShopOrder | null {
  if (!IS_ORDER_CONFIRMATION.test(msg.subject) || NOT_AN_ORDER.test(msg.subject)) return null
  for (const label of TOTAL_LABELS) {
    const re = new RegExp(`^${label}\\s*:?\\s*(?:\\n\\s*)?${CURRENCY_AMOUNT}`, 'im')
    const m = flat.match(re)
    if (!m) continue
    const amount = parseFloat(m[1].replace(/,/g, ''))
    if (!amount) return null
    return { messageIds: [msg.id], date: msg.date, amount, shop: cleanShopName(senderName(msg.from, msg.fromEmail)), shopify: false, source: 'email' }
  }
  return null
}

// "₹\n6,000\n.00\nPaid Successfully … Paid On\n13 Nov, 2026 09:45:31 PM IST"
function parseRazorpay(msg: GmailMessage): ShopOrder | null {
  const shop = msg.subject.match(/^Payment successful for (.+)$/i)?.[1]
  if (!shop) return null
  const flat = flatten(msg.htmlBody)
  const amt = flat.match(/₹\n?([\d,]+)\n?(?:\.(\d{2}))?\nPaid Successfully/)
  if (!amt) return null
  const amount = parseFloat(`${amt[1].replace(/,/g, '')}.${amt[2] ?? '00'}`)
  const d = flat.match(/Paid On\n(\d{1,2}) (\w{3}),? (\d{4})/)
  const mi = d ? MONTHS.indexOf(d[2].toLowerCase()) : -1
  const date = d && mi >= 0 ? `${d[3]}-${String(mi + 1).padStart(2, '0')}-${d[1].padStart(2, '0')}` : msg.date
  return { messageIds: [msg.id], date, amount, shop: cleanShopName(shop), shopify: false, source: 'razorpay' }
}

export function parseOrderEmail(msg: GmailMessage): ShopOrder | null {
  if (!msg.htmlBody) return null
  if (msg.fromEmail === 'no-reply@razorpay.com') return parseRazorpay(msg)
  if (msg.fromEmail.endsWith('shopifyemail.com')) return parseShopify(msg)
  if (NOT_AN_ORDER.test(msg.subject)) return null
  const flat = flatten(msg.htmlBody)
  if (looksLikeShopifyTemplate(flat)) return parseShopify(msg)
  return parseGenericOrder(msg, flat)
}

function dayDiff(a: string, b: string): number {
  return Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// A Shopify store checking out through Razorpay sends both emails for one
// purchase. Merge them, keeping the Shopify store name.
function mergeDuplicates(orders: ShopOrder[]): ShopOrder[] {
  const rank = { shopify: 0, email: 1, razorpay: 2 }
  const sorted = [...orders].sort((a, b) => rank[a.source] - rank[b.source])
  const merged: ShopOrder[] = []
  for (const o of sorted) {
    const same = merged.find(m => Math.abs(m.amount - o.amount) <= 1 && dayDiff(m.date, o.date) <= 1)
    if (same) {
      same.messageIds.push(...o.messageIds)
      // Razorpay has the exact paise amount and the payment date.
      if (o.source === 'razorpay') {
        same.amount = o.amount
        same.date = o.date
        if (same.shop.length > 30) same.shop = o.shop // "Natural & Handmade Skin Care Products By Acme Naturals"
      }
    } else {
      merged.push({ ...o, messageIds: [...o.messageIds] })
    }
  }
  return merged
}

// One-to-one: best (order, transaction) pairs first. The card posting date can
// trail the order by a couple of days.
export function matchOrders(orders: ShopOrder[], candidates: Candidate[]): Map<string, ShopOrder> {
  const pairs: { order: ShopOrder; tx: Candidate; score: number }[] = []
  for (const order of orders) {
    for (const tx of candidates) {
      const diff = Math.abs(Number(tx.amount) - order.amount)
      if (diff > 1) continue
      const lag = (Date.parse(tx.date) - Date.parse(order.date)) / 86_400_000
      if (lag < -1 || lag > 2) continue
      let score = 100 - Math.abs(lag) * 10 - diff * 20
      if (tx.transaction_alias === order.shop) score += 50 // keep earlier pairing stable
      pairs.push({ order, tx, score })
    }
  }
  pairs.sort((a, b) => b.score - a.score)

  const used = new Set<ShopOrder>()
  const result = new Map<string, ShopOrder>()
  for (const { order, tx } of pairs) {
    if (used.has(order) || result.has(tx.id)) continue
    used.add(order)
    result.set(tx.id, order)
  }
  return result
}

/**
 * Category to give an auto-categorized match, or null to leave it alone.
 * Only generic categories are replaced. Shopify orders are always Shopping;
 * other merchants use their own rule if the shop name has one (Audible →
 * Subscriptions) and Shopping unless they look non-retail.
 */
function newCategoryFor(order: ShopOrder, tx: Candidate): string | null {
  if (tx.category_source === 'shop') return tx.category
  if (!GENERIC_CATEGORIES.includes(tx.category)) return null
  if (order.shopify) return 'Shopping'
  const byName = categorize(order.shop)
  if (!GENERIC_CATEGORIES.includes(byName)) return byName
  return NON_RETAIL.test(order.shop) ? null : 'Shopping'
}

export interface ShopResolveResult {
  scanned: number
  matched: number
  /** Planned/applied changes, for previewing with dryRun. */
  changes: { date: string; amount: string; description: string; from: string; to: string; alias: string; source: ShopOrder['source'] }[]
}

/**
 * @param lookbackDays limit to emails from the last N days; null = all history.
 *
 * Who gets what:
 * - auto rows with a generic category (Other/UPI): → Shopping + shop alias, if
 *   Shopify-backed, or a Razorpay/other-email merchant that looks like a shop.
 * - auto rows with a specific category: Shopify-backed ones get the alias only.
 * - manual rows: never recategorized; get the shop alias if they are already
 *   Shopping and have no alias.
 * Orders aren't limited to the mailbox owner's cards — one person often orders
 * with the other's card.
 */
export async function resolveShopOrders(
  accessToken: string,
  lookbackDays: number | null,
  { dryRun = false }: { dryRun?: boolean } = {},
): Promise<ShopResolveResult> {
  const after = lookbackDays == null
    ? null
    : addDays(new Date().toISOString().slice(0, 10), -lookbackDays)
  const refs: { id: string }[] = []
  const seen = new Set<string>()
  for (const q of ORDER_QUERIES) {
    for (const r of await searchMessages(accessToken, after ? `${q} after:${after.replace(/-/g, '/')}` : q, 2000)) {
      if (!seen.has(r.id)) { seen.add(r.id); refs.push(r) }
    }
  }

  const parsed: ShopOrder[] = []
  for (let i = 0; i < refs.length; i += 10) {
    const batch = await Promise.all(refs.slice(i, i + 10).map(r => getMessage(accessToken, r.id).catch(() => null)))
    for (const msg of batch) {
      const order = msg && parseOrderEmail(msg)
      if (order) parsed.push(order)
    }
  }
  const orders = mergeDuplicates(parsed)
  if (orders.length === 0) return { scanned: 0, matched: 0, changes: [] }

  const dates = orders.map(o => o.date).sort()
  const shops = Array.from(new Set(orders.map(o => o.shop)))
  const candidates = await sql<Candidate[]>`
    SELECT id, date::text AS date, amount::text AS amount, description, category, category_source, transaction_alias
    FROM transactions
    WHERE type = 'debit'
      AND date BETWEEN ${addDays(dates[0], -1)} AND ${addDays(dates[dates.length - 1], 2)}
      AND (
        (category_source = 'auto' AND (transaction_alias IS NULL OR transaction_alias = ANY(${shops})))
        OR category_source = 'shop'
        OR (category_source = 'manual' AND category = 'Shopping'
            AND (transaction_alias IS NULL OR transaction_alias = ANY(${shops})))
      )
  `

  let matched = 0
  const changes: ShopResolveResult['changes'] = []
  for (const [txId, order] of matchOrders(orders, candidates)) {
    const tx = candidates.find(c => c.id === txId)!
    const from = `${tx.category}/${tx.category_source}`
    const note = { date: tx.date, amount: tx.amount, description: tx.description, from, alias: order.shop, source: order.source }
    if (tx.category_source === 'manual') {
      if (tx.transaction_alias !== order.shop) {
        changes.push({ ...note, to: 'alias only' })
        if (!dryRun) await sql`UPDATE transactions SET transaction_alias = ${order.shop} WHERE id = ${txId}`
      }
    } else if (tx.category_source === 'shop') {
      // Already named by an earlier run — keep that name so a later email
      // with a different sender name doesn't keep renaming it.
    } else if (newCategoryFor(order, tx)) {
      const category = newCategoryFor(order, tx)!
      changes.push({ ...note, to: `${category}/shop` })
      if (!dryRun) {
        await sql`
          UPDATE transactions
          SET category = ${category}, category_source = 'shop', transaction_alias = ${order.shop}
          WHERE id = ${txId}
        `
      }
    } else if (order.shopify) {
      // A shop order whose auto category is already specific (e.g. coffee
      // beans → Food & Dining): keep the category, just name the shop.
      if (tx.transaction_alias !== order.shop) {
        changes.push({ ...note, to: 'alias only' })
        if (!dryRun) await sql`UPDATE transactions SET transaction_alias = ${order.shop} WHERE id = ${txId}`
      }
    } else {
      continue // Razorpay-only payment with a specific category (Health, Housing, …)
    }
    matched++
  }
  return { scanned: orders.length, matched, changes }
}
