import { sql } from '@/lib/db/client'
import { searchMessages, getMessage } from '@/lib/gmail'

// Uber auto/cab rides paid "Cash" are in practice paid by UPI straight to the
// driver, so the bank statement shows a P2A/P2M UPI debit to the driver's name
// (auto-categorized as "UPI"). The Uber receipt email lets us recognise them.
//
// Observed on real data: the UPI amount is the fare rounded (almost always up,
// occasionally down by < ₹1), on the same day; the driver's name on the receipt
// often (not always) resembles the UPI payee name.

export const UBER_ALIAS = 'Uber'
const UBER_QUERY = 'from:noreply@uber.com subject:"trip with Uber"'

export interface UberRide {
  messageId: string
  date: string // YYYY-MM-DD
  total: number
  payment: string
  driver: string | null
}

interface Candidate {
  id: string
  date: string
  amount: string
  description: string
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
    .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
}

const pad = (n: number) => String(n).padStart(2, '0')

export function parseUberReceipt(messageId: string, html: string): UberRide | null {
  const flat = flatten(html)

  const totalMatch = flat.match(/^Total\n₹\s*([\d,]+(?:\.\d+)?)/m)
  if (!totalMatch) return null
  const total = parseFloat(totalMatch[1].replace(/,/g, ''))

  // "Payments\nCash\n₹176.74\n12/11/26 8:15 AM"
  const pay = flat.match(/^Payments\n([^\n]+)\n₹\s*[\d,.]+\n(\d{1,2})\/(\d{1,2})\/(\d{2})\b/m)
  let date: string | null = null
  let payment = pay?.[1] ?? ''
  if (pay) {
    date = `20${pay[4]}-${pad(+pay[2])}-${pad(+pay[3])}`
  } else {
    const head = flat.match(/^(\w{3}) (\d{1,2}), (\d{4})/m)
    const mi = head ? MONTHS.indexOf(head[1].toLowerCase()) : -1
    if (head && mi >= 0) date = `${head[3]}-${pad(mi + 1)}-${pad(+head[2])}`
    payment = flat.match(/^Payments\n([^\n]+)/m)?.[1] ?? ''
  }
  if (!date) return null

  const driver = flat.match(/You rode with ([^\n]+)/)?.[1]?.trim() ?? null
  return { messageId, date, total, payment, driver }
}

// Only rides paid outside Uber's wallet/card end up as a UPI debit to the driver.
function paidByUpiOrCash(payment: string): boolean {
  return /^(cash|upi)/i.test(payment.trim())
}

function nameTokens(s: string): string[] {
  return s.toLowerCase().replace(/[^a-z ]/g, ' ').split(' ')
    .filter(t => t.length >= 3 && !['mr', 'mrs', 'ms', 'upi', 'auto'].includes(t))
}

function commonPrefix(a: string, b: string): number {
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return i
}

// "Ramesh K" ~ "RAMESHA K V", "S GOPALA" ~ "S GOPALAN", "RAVIKUMAR" ~ "RAVI KUMAR M"
function namesResemble(driver: string | null, payee: string): boolean {
  if (!driver) return false
  const d = nameTokens(driver)
  const p = nameTokens(payee)
  const joinedP = p.join('')
  return d.some(dt => p.some(pt => commonPrefix(dt, pt) >= 4) || commonPrefix(dt, joinedP) >= 5)
}

function payeeOf(description: string): string {
  // UPI/P2A/<ref>/<PAYEE NAME>/UPI/<BANK>
  return description.split('/')[3] ?? ''
}

function dayDiff(a: string, b: string): number {
  return Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// One-to-one assignment: score every plausible (ride, debit) pair, then take
// the best pairs greedily so two rides with near-identical fares on adjacent
// days don't both claim the same debit.
export function matchRides(rides: UberRide[], candidates: Candidate[]): Map<string, UberRide> {
  const pairs: { ride: UberRide; tx: Candidate; score: number }[] = []
  for (const ride of rides) {
    for (const tx of candidates) {
      const diff = Number(tx.amount) - ride.total
      if (diff < -1 || diff > 2) continue
      const days = dayDiff(tx.date, ride.date)
      if (days > 1) continue
      let score = 0
      if (namesResemble(ride.driver, payeeOf(tx.description))) score += 100
      if (days === 0) score += 30
      if (diff >= 0 && diff < 1) score += 10 // the usual round-up
      score -= Math.abs(diff)
      pairs.push({ ride, tx, score })
    }
  }
  pairs.sort((a, b) => b.score - a.score)

  const usedRides = new Set<string>()
  const result = new Map<string, UberRide>() // tx id → ride
  for (const { ride, tx } of pairs) {
    if (usedRides.has(ride.messageId) || result.has(tx.id)) continue
    usedRides.add(ride.messageId)
    result.set(tx.id, ride)
  }
  return result
}

async function fetchRides(accessToken: string, after: string | null): Promise<UberRide[]> {
  const query = after ? `${UBER_QUERY} after:${after.replace(/-/g, '/')}` : UBER_QUERY
  const refs = await searchMessages(accessToken, query, 2000)
  const rides: UberRide[] = []
  for (let i = 0; i < refs.length; i += 10) {
    const batch = await Promise.all(refs.slice(i, i + 10).map(r => getMessage(accessToken, r.id).catch(() => null)))
    for (const msg of batch) {
      if (!msg?.htmlBody) continue
      const ride = parseUberReceipt(msg.id, msg.htmlBody)
      if (ride && paidByUpiOrCash(ride.payment)) rides.push(ride)
    }
  }
  return rides
}

export interface UberResolveResult { scanned: number; matched: number }

/**
 * Match Uber receipts in this Gmail account against the same household
 * member's UPI debits; set category Travel + alias "Uber".
 *
 * Candidates: UPI debits that are either still auto-categorized, or that were
 * manually set to Travel (those only get the alias — a manual category is never
 * overwritten). Rows already tagged "Uber" stay in the candidate pool so the
 * same receipt keeps claiming the same debit on re-runs (idempotent).
 *
 * @param lookbackDays limit to receipts from the last N days; null = all history.
 */
export async function resolveUberRides(
  accessToken: string,
  cardHolder: 'self' | 'spouse',
  lookbackDays: number | null,
): Promise<UberResolveResult> {
  const after = lookbackDays == null
    ? null
    : addDays(new Date().toISOString().slice(0, 10), -lookbackDays)
  const rides = await fetchRides(accessToken, after)
  if (rides.length === 0) return { scanned: 0, matched: 0 }

  const dates = rides.map(r => r.date).sort()
  const from = addDays(dates[0], -1)
  const to = addDays(dates[dates.length - 1], 1)

  const candidates = await sql<Candidate[]>`
    SELECT id, date::text AS date, amount::text AS amount, description, category_source, transaction_alias
    FROM transactions
    WHERE card_holder = ${cardHolder}
      AND type = 'debit'
      AND description ILIKE 'UPI/%'
      AND date BETWEEN ${from} AND ${to}
      AND (transaction_alias IS NULL OR transaction_alias = ${UBER_ALIAS})
      AND (category_source IN ('auto', 'uber') OR (category_source = 'manual' AND category = 'Travel'))
  `

  const matches = matchRides(rides, candidates)
  let matched = 0
  for (const [txId] of matches) {
    const tx = candidates.find(c => c.id === txId)!
    if (tx.transaction_alias === UBER_ALIAS) { matched++; continue }
    if (tx.category_source === 'manual') {
      await sql`UPDATE transactions SET transaction_alias = ${UBER_ALIAS} WHERE id = ${txId}`
    } else {
      await sql`
        UPDATE transactions
        SET category = 'Travel', category_source = 'uber', transaction_alias = ${UBER_ALIAS}
        WHERE id = ${txId}
      `
    }
    matched++
  }
  return { scanned: rides.length, matched }
}
