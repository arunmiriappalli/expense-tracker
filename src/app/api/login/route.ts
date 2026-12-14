import { NextRequest, NextResponse } from 'next/server'
import { SESSION_COOKIE, SESSION_MAX_AGE, appPassword, safeEqual, sessionToken } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const password = appPassword()
  if (!password) return NextResponse.json({ error: 'APP_PASSWORD is not set' }, { status: 503 })

  const { password: attempt } = await req.json().catch(() => ({ password: '' }))
  if (typeof attempt !== 'string' || !safeEqual(attempt, password)) {
    await new Promise(r => setTimeout(r, 750)) // slow down guessing
    return NextResponse.json({ error: 'Wrong password' }, { status: 401 })
  }

  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, sessionToken(password), {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.nextUrl.protocol === 'https:',
    path: '/',
    maxAge: SESSION_MAX_AGE,
  })
  return res
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true })
  res.cookies.delete(SESSION_COOKIE)
  return res
}
