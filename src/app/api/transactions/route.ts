import { NextRequest, NextResponse } from 'next/server'
import { sql } from '@/lib/db/client'
import { CATEGORIES } from '@/lib/categories'

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const year = searchParams.get('year')
  const month = searchParams.get('month')
  const category = searchParams.get('category')
  const type = searchParams.get('type')

  try {
    const rows = await sql`
      SELECT * FROM transactions
      WHERE 1=1
      ${year ? sql`AND statement_year = ${parseInt(year)}` : sql``}
      ${month ? sql`AND statement_month = ${parseInt(month)}` : sql``}
      ${category ? sql`AND category = ${category}` : sql``}
      ${type ? sql`AND type = ${type}` : sql``}
      ORDER BY date DESC
      LIMIT 500
    `
    return NextResponse.json(rows, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err: unknown) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  const { id, category, alias } = await req.json()

  if (category !== undefined) {
    if (!CATEGORIES.includes(category)) {
      return NextResponse.json({ error: 'Invalid category' }, { status: 400 })
    }
    try {
      await sql`UPDATE transactions SET category = ${category}, category_source = 'manual' WHERE id = ${id}`
    } catch (err: unknown) {
      return NextResponse.json({ error: (err as Error).message }, { status: 500 })
    }
  }

  if (alias !== undefined) {
    try {
      await sql`UPDATE transactions SET transaction_alias = ${alias || null} WHERE id = ${id}`
    } catch (err: unknown) {
      return NextResponse.json({ error: (err as Error).message }, { status: 500 })
    }
  }

  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const { id } = await req.json()
  try {
    await sql`DELETE FROM transactions WHERE id = ${id}`
    return NextResponse.json({ ok: true })
  } catch (err: unknown) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
