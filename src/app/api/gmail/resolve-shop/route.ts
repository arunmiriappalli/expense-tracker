import { NextResponse } from 'next/server'
import { sql } from '@/lib/db/client'
import { getAccessToken } from '@/lib/gmail'
import { resolveShopOrders } from '@/lib/shopOrders'

// Full-history backfill. Regular Gmail sync already runs this over a recent window.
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
    const account = row.key.endsWith('spouse') ? 'spouse' : 'self'
    try {
      const accessToken = await getAccessToken(row.value)
      const r = await resolveShopOrders(accessToken, null)
      results.scanned += r.scanned
      results.matched += r.changes.length
    } catch (err: unknown) {
      results.errors.push(`[${account}] ${(err as Error).message}`)
    }
  }
  return NextResponse.json(results)
}
