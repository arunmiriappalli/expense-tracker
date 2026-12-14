import { NextRequest, NextResponse } from 'next/server'
import { SESSION_COOKIE, appPassword, isValidSession } from '@/lib/auth'

// Every page and API route requires the shared household password, because the
// dev server listens on the LAN (see `npm run dev`). /login and /api/login are
// the only open routes.
const PUBLIC_PATHS = new Set(['/login', '/api/login'])

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl
  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next()

  if (!appPassword()) {
    return new NextResponse('APP_PASSWORD is not set in .env.local — refusing to serve.', { status: 503 })
  }
  if (isValidSession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next()

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  }
  const login = new URL('/login', req.url)
  login.searchParams.set('next', pathname + search)
  return NextResponse.redirect(login)
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|ico|webmanifest)$).*)'],
}
