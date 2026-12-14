'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'

function LoginForm() {
  const searchParams = useSearchParams()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    }).catch(() => null)
    if (res?.ok) {
      const next = searchParams.get('next')
      // Only same-site paths, never an absolute URL.
      window.location.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/')
      return
    }
    setError(res?.status === 401 ? 'Wrong password' : 'Sign-in failed')
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="max-w-xs mx-auto mt-16 space-y-3">
      <h1 className="text-lg font-semibold text-gray-900">Sign in</h1>
      <input
        type="password"
        autoFocus
        autoComplete="current-password"
        value={password}
        onChange={e => setPassword(e.target.value)}
        placeholder="Household password"
        className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2"
      />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={busy || !password}
        className="w-full text-sm font-medium px-4 py-2 rounded-lg bg-gray-900 text-white hover:bg-gray-700 disabled:opacity-50"
      >
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  )
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>
}
