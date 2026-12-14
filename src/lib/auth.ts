import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

// Single shared household password (APP_PASSWORD in .env.local). The session
// cookie holds an HMAC derived from it, so changing the password logs every
// device out. See src/proxy.ts.

export const SESSION_COOKIE = 'et_session'
export const SESSION_MAX_AGE = 60 * 60 * 24 * 90 // 90 days

export function appPassword(): string | null {
  return process.env.APP_PASSWORD?.trim() || null
}

export function sessionToken(password: string): string {
  return createHmac('sha256', password).update('expense-tracker-session-v1').digest('hex')
}

export function safeEqual(a: string, b: string): boolean {
  // Hash first so lengths always match and nothing leaks through timing.
  const ha = createHash('sha256').update(a).digest()
  const hb = createHash('sha256').update(b).digest()
  return timingSafeEqual(ha, hb)
}

export function isValidSession(cookieValue: string | undefined): boolean {
  const password = appPassword()
  if (!password || !cookieValue) return false
  return safeEqual(cookieValue, sessionToken(password))
}
