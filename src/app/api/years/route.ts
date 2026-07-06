import { NextResponse } from 'next/server'
import { sql } from '@/lib/db/client'

export async function GET() {
  try {
    const rows = await sql<{ yr: number }[]>`SELECT * FROM get_distinct_years()`
    return NextResponse.json(
      rows.map(r => r.yr),
      { headers: { 'Cache-Control': 'private, max-age=60, stale-while-revalidate=300' } }
    )
  } catch (err: unknown) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
