import { NextResponse } from 'next/server'
import { sql } from '@/lib/db/client'

export async function GET() {
  const keys = ['gmail_refresh_token_self', 'gmail_refresh_token_spouse', 'gmail_last_sync_at_self', 'gmail_last_sync_at_spouse']
  const rows = await sql<{ key: string; value: string }[]>`
    SELECT key, value FROM settings WHERE key = ANY(${keys})
  `.catch(() => [] as { key: string; value: string }[])

  const get = (key: string) => rows.find(r => r.key === key)?.value ?? null

  return NextResponse.json({
    self: {
      connected: !!get('gmail_refresh_token_self'),
      lastSyncAt: get('gmail_last_sync_at_self'),
    },
    spouse: {
      connected: !!get('gmail_refresh_token_spouse'),
      lastSyncAt: get('gmail_last_sync_at_spouse'),
    },
  })
}
