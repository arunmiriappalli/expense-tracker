import { NextRequest, NextResponse } from 'next/server'
import { sql } from '@/lib/db/client'
import { recurringKey, aliasKey } from '@/lib/recurringKey'

export async function GET(req: NextRequest) {
  const q = new URL(req.url).searchParams.get('q')?.trim() ?? ''
  if (q.length < 2) return NextResponse.json([])

  try {
    const [txns, aliasRows] = await Promise.all([
      sql`SELECT * FROM transactions ORDER BY date DESC`,
      sql`SELECT recurring_key, card_holder, alias FROM payee_aliases`,
    ])

    const aliasMap = new Map(aliasRows.map(a => [aliasKey(a.recurring_key, a.card_holder), a.alias as string]))
    const needle = q.toLowerCase()

    const matches = txns.filter(t => {
      const alias = aliasMap.get(aliasKey(recurringKey(t.description), t.card_holder))
      return t.description.toLowerCase().includes(needle) || (alias?.toLowerCase().includes(needle) ?? false)
    }).slice(0, 200)

    return NextResponse.json(matches, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err: unknown) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
