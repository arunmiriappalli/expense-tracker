import { NextResponse } from 'next/server'
import { sql } from '@/lib/db/client'

export interface MonthlySummaryRow {
  year: number
  month: number
  spendSelf: number
  spendSpouse: number
  investSelf: number
  investSpouse: number
}

export async function GET() {
  let data: { year: number; month: number; spend_self: number; spend_spouse: number; invest_self: number; invest_spouse: number }[]
  try {
    data = await sql`SELECT * FROM get_monthly_summary()`
  } catch (err: unknown) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }

  const rows: MonthlySummaryRow[] = data.map(r => ({
    year: r.year,
    month: r.month,
    spendSelf: Number(r.spend_self),
    spendSpouse: Number(r.spend_spouse),
    investSelf: Number(r.invest_self),
    investSpouse: Number(r.invest_spouse),
  }))

  return NextResponse.json(rows, { headers: { 'Cache-Control': 'private, max-age=60, stale-while-revalidate=300' } })
}
