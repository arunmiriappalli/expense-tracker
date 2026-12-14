'use client'

import { Suspense, useState, useEffect, useCallback, useMemo } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { UploadDropzone } from '@/components/UploadDropzone'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

interface AccountStatus {
  connected: boolean
  lastSyncAt: string | null
}

function ConnectButton({ account, label, status }: { account: 'self' | 'spouse'; label: string; status: AccountStatus | null }) {
  const lastSync = status?.lastSyncAt
    ? new Date(status.lastSyncAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    : null

  return (
    <div className="flex items-center justify-between py-1">
      <div>
        <p className="text-sm font-medium text-gray-800">{label}</p>
        {lastSync && <p className="text-xs text-gray-400">Last synced {lastSync}</p>}
        {status?.connected && !lastSync && <p className="text-xs text-gray-400">Never synced</p>}
      </div>
      <a
        href={`/api/gmail/auth?account=${account}`}
        className={`text-xs font-medium px-3 py-1.5 rounded-lg transition-colors ${
          status?.connected
            ? 'bg-green-50 text-green-700 hover:bg-green-100'
            : 'bg-gray-900 text-white hover:bg-gray-700'
        }`}
      >
        {status?.connected ? 'Reconnect' : 'Connect'}
      </a>
    </div>
  )
}

function GmailSection() {
  const searchParams = useSearchParams()
  const [status, setStatus] = useState<{ self: AccountStatus; spouse: AccountStatus } | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [syncResult, setSyncResult] = useState<{
    scanned: number; parsed: number; inserted: number; skipped: number; uberMatched?: number; shopMatched?: number; errors: string[]
  } | null>(null)
  const [flashMsg, setFlashMsg] = useState<string | null>(null)
  // Result of the Gmail OAuth redirect, read from the URL (?gmail=…).
  const oauthMsg = useMemo(() => {
    const gmailParam = searchParams.get('gmail')
    if (gmailParam === 'connected') {
      return `${searchParams.get('account') === 'spouse' ? "Spouse's" : 'Your'} Gmail connected successfully.`
    }
    if (gmailParam === 'error') {
      return searchParams.get('reason') === 'state_mismatch'
        ? 'Gmail connection could not be verified — start it again from this page.'
        : 'Gmail connection failed — check your Google Cloud credentials.'
    }
    return null
  }, [searchParams])
  const shownMsg = flashMsg ?? oauthMsg
  const [resolvingIshop, setResolvingIshop] = useState(false)
  const [ishopResult, setIshopResult] = useState<{ scanned: number; matched: number; errors: string[] } | null>(null)
  const [resolvingUber, setResolvingUber] = useState(false)
  const [uberResult, setUberResult] = useState<{ scanned: number; matched: number; errors: string[] } | null>(null)
  const [resolvingShop, setResolvingShop] = useState(false)
  const [shopResult, setShopResult] = useState<{ scanned: number; matched: number; errors: string[] } | null>(null)

  useEffect(() => { document.title = 'Upload · Spends' }, [])

  useEffect(() => {
    fetch('/api/gmail/status')
      .then(r => r.json())
      .then(setStatus)
      .catch(() => setStatus({ self: { connected: false, lastSyncAt: null }, spouse: { connected: false, lastSyncAt: null } }))
  }, [searchParams])

  async function handleSync() {
    setSyncing(true)
    setSyncResult(null)
    try {
      const res = await fetch('/api/gmail/sync', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        setFlashMsg(data.error ?? 'Sync failed')
      } else {
        setSyncResult(data)
        // Refresh last-sync timestamps
        fetch('/api/gmail/status').then(r => r.json()).then(setStatus).catch(() => {})
      }
    } catch {
      setFlashMsg('Sync failed — check the server logs.')
    } finally {
      setSyncing(false)
    }
  }

  async function handleResolveIshop() {
    setResolvingIshop(true)
    setIshopResult(null)
    try {
      const res = await fetch('/api/gmail/resolve-ishop', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) setFlashMsg(data.error ?? 'Resolve failed')
      else setIshopResult(data)
    } catch {
      setFlashMsg('Resolve failed — check the server logs.')
    } finally {
      setResolvingIshop(false)
    }
  }

  async function handleResolveUber() {
    setResolvingUber(true)
    setUberResult(null)
    try {
      const res = await fetch('/api/gmail/resolve-uber', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) setFlashMsg(data.error ?? 'Resolve failed')
      else setUberResult(data)
    } catch {
      setFlashMsg('Resolve failed — check the server logs.')
    } finally {
      setResolvingUber(false)
    }
  }

  async function handleResolveShop() {
    setResolvingShop(true)
    setShopResult(null)
    try {
      const res = await fetch('/api/gmail/resolve-shop', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) setFlashMsg(data.error ?? 'Resolve failed')
      else setShopResult(data)
    } catch {
      setFlashMsg('Resolve failed — check the server logs.')
    } finally {
      setResolvingShop(false)
    }
  }

  const anyConnected = status?.self.connected || status?.spouse.connected

  return (
    <Card>
      <CardHeader className="pb-2 pt-4">
        <CardTitle className="text-sm text-gray-500 font-medium">Sync from Gmail</CardTitle>
      </CardHeader>
      <CardContent className="pb-4 space-y-3">
        {shownMsg && (
          <p className="text-sm px-3 py-2 rounded-lg bg-blue-50 text-blue-700">{shownMsg}</p>
        )}

        {status === null ? (
          <p className="text-sm text-gray-400">Checking Gmail connections…</p>
        ) : (
          <div className="divide-y divide-gray-100">
            <ConnectButton account="self" label="Your Gmail" status={status.self} />
            <ConnectButton account="spouse" label="Spouse's Gmail" status={status.spouse} />
          </div>
        )}

        {anyConnected && (
          <div className="space-y-2 pt-1">
            <button
              onClick={handleSync}
              disabled={syncing}
              className="inline-flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-lg bg-gray-900 text-white hover:bg-gray-700 disabled:opacity-50 transition-colors"
            >
              {syncing ? 'Syncing…' : 'Sync both accounts'}
            </button>
            {syncResult && (
              <div className="text-sm space-y-1">
                <p className="text-gray-700">
                  Scanned <span className="font-medium">{syncResult.scanned}</span> emails →{' '}
                  <span className="font-medium">{syncResult.parsed}</span> statements →{' '}
                  <span className="font-medium text-green-700">{syncResult.inserted}</span> new transactions
                  {syncResult.skipped > 0 && <span className="text-gray-400"> · {syncResult.skipped} skipped</span>}
                  {!!syncResult.uberMatched && <span className="text-gray-400"> · {syncResult.uberMatched} Uber rides tagged</span>}
                  {!!syncResult.shopMatched && <span className="text-gray-400"> · {syncResult.shopMatched} shop orders named</span>}
                </p>
                {syncResult.errors.length > 0 && (
                  <ul className="text-xs text-red-600 space-y-0.5 mt-1">
                    {syncResult.errors.map((e, i) => <li key={i}>{e}</li>)}
                  </ul>
                )}
              </div>
            )}

            <div className="pt-2 border-t border-gray-100">
              <button
                onClick={handleResolveIshop}
                disabled={resolvingIshop}
                className="inline-flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
              >
                {resolvingIshop ? 'Resolving…' : 'Resolve iShop vouchers'}
              </button>
              <p className="text-xs text-gray-400 mt-1">
                Matches &quot;I SHOP&quot; card charges against iShopRewards order emails (vouchers, flights, hotels, buses) to set the right category and a readable alias.
              </p>
              {ishopResult && (
                <div className="text-sm space-y-1 mt-2">
                  <p className="text-gray-700">
                    Scanned <span className="font-medium">{ishopResult.scanned}</span> emails →{' '}
                    <span className="font-medium text-green-700">{ishopResult.matched}</span> transactions resolved
                  </p>
                  {ishopResult.errors.length > 0 && (
                    <ul className="text-xs text-red-600 space-y-0.5 mt-1">
                      {ishopResult.errors.map((e, i) => <li key={i}>{e}</li>)}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-gray-100">
              <button
                onClick={handleResolveUber}
                disabled={resolvingUber}
                className="inline-flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
              >
                {resolvingUber ? 'Resolving…' : 'Resolve Uber rides (full history)'}
              </button>
              <p className="text-xs text-gray-400 mt-1">
                Matches UPI payments to drivers against Uber trip receipts and tags them Travel · &quot;Uber&quot;. Recent rides are matched automatically on every sync.
              </p>
              {uberResult && (
                <div className="text-sm space-y-1 mt-2">
                  <p className="text-gray-700">
                    Scanned <span className="font-medium">{uberResult.scanned}</span> receipts →{' '}
                    <span className="font-medium text-green-700">{uberResult.matched}</span> UPI payments tagged
                  </p>
                  {uberResult.errors.length > 0 && (
                    <ul className="text-xs text-red-600 space-y-0.5 mt-1">
                      {uberResult.errors.map((e, i) => <li key={i}>{e}</li>)}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-gray-100">
              <button
                onClick={handleResolveShop}
                disabled={resolvingShop}
                className="inline-flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
              >
                {resolvingShop ? 'Resolving…' : 'Resolve shop orders (full history)'}
              </button>
              <p className="text-xs text-gray-400 mt-1">
                Matches card/UPI payments against Shopify order confirmations and Razorpay receipts to name the shop and mark them Shopping. Recent orders are matched automatically on every sync.
              </p>
              {shopResult && (
                <div className="text-sm space-y-1 mt-2">
                  <p className="text-gray-700">
                    Scanned <span className="font-medium">{shopResult.scanned}</span> orders →{' '}
                    <span className="font-medium text-green-700">{shopResult.matched}</span> transactions updated
                  </p>
                  {shopResult.errors.length > 0 && (
                    <ul className="text-xs text-red-600 space-y-0.5 mt-1">
                      {shopResult.errors.map((e, i) => <li key={i}>{e}</li>)}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <p className="text-xs text-gray-400 border-t border-gray-100 pt-3">
          Only statement emails with PDF attachments are fetched. Gmail is accessed read-only; no emails are modified or deleted.
        </p>
      </CardContent>
    </Card>
  )
}

export default function UploadPage() {
  const router = useRouter()
  const onComplete = useCallback(() => { setTimeout(() => router.push('/'), 1500) }, [router])

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-gray-900">Upload Statement</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          PDF statements from ICICI, Axis, Union Bank, or Yes Bank
        </p>
      </div>

      <Card>
        <CardContent className="pt-5 pb-5">
          <UploadDropzone onComplete={onComplete} />
        </CardContent>
      </Card>

      <Suspense fallback={null}>
        <GmailSection />
      </Suspense>

      <Card>
        <CardHeader className="pb-2 pt-4">
          <CardTitle className="text-sm text-gray-500 font-medium">How to export statements</CardTitle>
        </CardHeader>
        <CardContent className="pb-4 space-y-3 text-sm text-gray-600">
          <div>
            <p className="font-medium text-gray-800">ICICI Bank Account</p>
            <p>iMobile Pay → Account → Statements → Download PDF</p>
          </div>
          <div>
            <p className="font-medium text-gray-800">ICICI Credit Cards (Amazon / Emeralde)</p>
            <p>Email from ICICI → Statement PDF attachment · Or: iMobile Pay → Credit Card → Statements</p>
          </div>
          <div>
            <p className="font-medium text-gray-800">Axis Bank / Credit Cards</p>
            <p>Email from Axis → Statement PDF · Or: Axis Mobile → Statements</p>
          </div>
          <div>
            <p className="font-medium text-gray-800">Union Bank / Yes Bank</p>
            <p>Email from bank → Statement PDF attachment</p>
          </div>
          <div className="border-t border-gray-100 pt-3">
            <p className="text-xs text-gray-400">
              Statements are processed on-device and only transaction data is stored. PDFs are not retained.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
