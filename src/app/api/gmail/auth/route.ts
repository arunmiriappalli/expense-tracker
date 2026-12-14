import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'

export const OAUTH_STATE_COOKIE = 'gmail_oauth_state'

export function GET(req: NextRequest) {
  const account = req.nextUrl.searchParams.get('account') === 'spouse' ? 'spouse' : 'self'
  // CSRF protection: a random nonce in `state` must come back matching the
  // cookie set here, so a callback we didn't start is rejected.
  const nonce = randomBytes(16).toString('hex')

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.searchParams.set('client_id', process.env.GOOGLE_CLIENT_ID!)
  url.searchParams.set('redirect_uri', process.env.GMAIL_REDIRECT_URI!)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', 'https://www.googleapis.com/auth/gmail.readonly')
  url.searchParams.set('access_type', 'offline')
  url.searchParams.set('prompt', 'consent') // required to always get a refresh_token
  url.searchParams.set('state', `${account}.${nonce}`) // passed back unchanged by Google

  const res = NextResponse.redirect(url.toString())
  res.cookies.set(OAUTH_STATE_COOKIE, nonce, {
    httpOnly: true,
    sameSite: 'lax', // sent on Google's top-level redirect back to us
    secure: req.nextUrl.protocol === 'https:',
    path: '/api/gmail',
    maxAge: 600,
  })
  return res
}
