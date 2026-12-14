import { NextRequest, NextResponse } from 'next/server'
import { sql } from '@/lib/db/client'
import { safeEqual } from '@/lib/auth'
import { OAUTH_STATE_COOKIE } from '../auth/route'

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl
  const code = searchParams.get('code')
  const error = searchParams.get('error')

  if (error || !code) {
    return NextResponse.redirect(new URL('/upload?gmail=error', req.url))
  }

  const [stateAccount, nonce] = (searchParams.get('state') ?? '').split('.')
  const expected = req.cookies.get(OAUTH_STATE_COOKIE)?.value
  if (!nonce || !expected || !safeEqual(nonce, expected)) {
    return NextResponse.redirect(new URL('/upload?gmail=error&reason=state_mismatch', req.url))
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

  const account = stateAccount === 'spouse' ? 'spouse' : 'self'
  try {
    await sql`
      INSERT INTO settings (key, value) VALUES (${'gmail_refresh_token_' + account}, ${refresh_token})
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
    `
  } catch (err: unknown) {
    console.error('[gmail] failed to store refresh token:', (err as Error).message)
    return NextResponse.redirect(new URL('/upload?gmail=error&reason=db', req.url))
  }
  const ok = NextResponse.redirect(new URL(`/upload?gmail=connected&account=${account}`, req.url))
  ok.cookies.delete({ name: OAUTH_STATE_COOKIE, path: '/api/gmail' })
  return ok
}
