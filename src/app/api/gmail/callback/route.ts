import { NextRequest, NextResponse } from 'next/server'
import { sql } from '@/lib/db/client'

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl
  const code = searchParams.get('code')
  const error = searchParams.get('error')

  if (error || !code) {
    return NextResponse.redirect(new URL('/upload?gmail=error', req.url))
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: process.env.GMAIL_REDIRECT_URI!,
      grant_type: 'authorization_code',
    }),
  })

  if (!res.ok) return NextResponse.redirect(new URL('/upload?gmail=error', req.url))

  const { refresh_token } = await res.json()
  if (!refresh_token) {
    return NextResponse.redirect(new URL('/upload?gmail=error&reason=no_refresh_token', req.url))
  }

  const account = searchParams.get('state') === 'spouse' ? 'spouse' : 'self'
  try {
    await sql`
      INSERT INTO settings (key, value) VALUES (${'gmail_refresh_token_' + account}, ${refresh_token})
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
    `
  } catch (err: unknown) {
    return NextResponse.redirect(new URL(`/upload?gmail=error&reason=${encodeURIComponent((err as Error).message)}`, req.url))
  }
  return NextResponse.redirect(new URL(`/upload?gmail=connected&account=${account}`, req.url))
}
