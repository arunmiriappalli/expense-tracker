import { NextRequest, NextResponse } from 'next/server'
import { sql } from '@/lib/db/client'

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
    return NextResponse.json(rows, { headers: { 'Cache-Control': 'private, max-age=60, stale-while-revalidate=300' } })
  } catch (err: unknown) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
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
