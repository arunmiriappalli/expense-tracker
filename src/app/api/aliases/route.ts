import { NextRequest, NextResponse } from 'next/server'
import { sql } from '@/lib/db/client'

export interface PayeeAlias {
  recurringKey: string
  cardHolder: string
  alias: string
}

export async function GET() {
  try {
    const rows = await sql`SELECT recurring_key, card_holder, alias FROM payee_aliases`
    const aliases: PayeeAlias[] = rows.map(r => ({
      recurringKey: r.recurring_key,
      cardHolder: r.card_holder,
      alias: r.alias,
    }))
    return NextResponse.json(aliases, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err: unknown) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  const { recurringKey, cardHolder, alias } = await req.json()
  if (!recurringKey || !cardHolder) {
    return NextResponse.json({ error: 'recurringKey and cardHolder are required' }, { status: 400 })
  }
  try {
    if (!alias || !alias.trim()) {
      await sql`DELETE FROM payee_aliases WHERE recurring_key = ${recurringKey} AND card_holder = ${cardHolder}`
      return NextResponse.json({ ok: true })
    }
    await sql`
      INSERT INTO payee_aliases (recurring_key, card_holder, alias)
      VALUES (${recurringKey}, ${cardHolder}, ${alias.trim()})
      ON CONFLICT (recurring_key, card_holder) DO UPDATE SET alias = ${alias.trim()}, updated_at = now()
    `
    return NextResponse.json({ ok: true })
  } catch (err: unknown) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
