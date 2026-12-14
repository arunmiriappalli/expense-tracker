import { NextResponse } from 'next/server'
import { sql } from '@/lib/db/client'
import { getAccessToken, searchMessages, getMessage } from '@/lib/gmail'
import { parseIshopEmail } from '@/lib/ishop'

const ISHOP_QUERY = [
  'from:donotreply@ishoprewards.com',
  '(subject:"Shopping Voucher Booking" OR subject:"Flight Booking" OR subject:"Hotel Booking" OR subject:"Bus Booking")',
].join(' ')

async function resolveForAccount(refreshToken: string, results: { scanned: number; matched: number; errors: string[] }) {
  const accessToken = await getAccessToken(refreshToken)
  const refs = await searchMessages(accessToken, ISHOP_QUERY, 500)
  results.scanned += refs.length

  // Candidate transactions this feature can resolve: iShop charges can post
  // under either merchant descriptor — "I SHOP HTTPS://ISHOP" or "REWARD360
  // GLOBAL SERVI..." (R360 operates iShop; see the voucher email T&Cs).
  // 'auto' rows get both category + alias set. 'manual' rows (e.g. you already
  // corrected the category by hand before this existed) only get the alias
  // filled in — the category you chose is never overwritten. Either way,
  // re-running is safe/idempotent: rows that already have an alias set this
  // way aren't touched again.
  const candidates = await sql<{ id: string; date: string; amount: string; category_source: string }[]>`
    SELECT id, date, amount, category_source FROM transactions
    WHERE (description ILIKE '%ISHOP%' OR description ILIKE '%REWARD360%')
      AND type = 'debit'
      AND category_source IN ('auto', 'manual')
      AND transaction_alias IS NULL
  `

  for (const ref of refs) {
    let msg
    try {
      msg = await getMessage(accessToken, ref.id)
    } catch {
      continue
    }
    if (!msg || !msg.htmlBody) continue

    const order = parseIshopEmail(msg.subject, msg.htmlBody)
    if (!order) continue

    const orderDate = new Date(order.date)
    const match = candidates.find(c => {
      if (Number(c.amount) !== order.amount) return false
      const dayDiff = Math.abs(new Date(c.date).getTime() - orderDate.getTime()) / 86_400_000
      return dayDiff <= 1.5
    })
    if (!match) continue

    try {
      if (match.category_source === 'manual') {
        await sql`UPDATE transactions SET transaction_alias = ${order.alias} WHERE id = ${match.id}`
      } else {
        await sql`
          UPDATE transactions
          SET category = ${order.category}, category_source = 'ishop', transaction_alias = ${order.alias}
          WHERE id = ${match.id}
        `
      }
      results.matched++
      candidates.splice(candidates.indexOf(match), 1)
    } catch (err: unknown) {
      results.errors.push((err as Error).message)
    }
  }
}

export async function POST() {
  const tokenRows = await sql<{ key: string; value: string }[]>`
    SELECT key, value FROM settings
    WHERE key = ANY(${['gmail_refresh_token_self', 'gmail_refresh_token_spouse']})
  `.catch(() => [] as { key: string; value: string }[])

  if (tokenRows.length === 0) {
    return NextResponse.json({ error: 'No Gmail accounts connected' }, { status: 401 })
  }

  const results = { scanned: 0, matched: 0, errors: [] as string[] }

  for (const row of tokenRows) {
    try {
      await resolveForAccount(row.value, results)
    } catch (err: unknown) {
      results.errors.push((err as Error).message)
    }
  }

  return NextResponse.json(results)
}
