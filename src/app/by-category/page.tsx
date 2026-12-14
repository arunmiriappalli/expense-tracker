'use client'

import { useState, useEffect, useMemo } from 'react'
import { fmt, MONTHS } from '@/lib/utils'

interface StatsData {
  byMonth: Record<string, {
    byCategory: Record<string, number>
    byCategoryHolder: Record<string, Record<'self' | 'spouse', number>>
  }>
}

export default function ByCategoryPage() {
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [availableYears, setAvailableYears] = useState<number[]>([now.getFullYear()])
  // Stats tagged with the year they belong to; loading = not loaded for this year yet.
  const [loaded, setLoaded] = useState<{ year: number; stats: StatsData | null } | null>(null)
  const loading = loaded?.year !== year
  const stats = loading ? null : loaded.stats

  useEffect(() => { document.title = 'By Category · Spends' }, [])

  useEffect(() => {
    fetch('/api/years').then(r => r.json()).then((years: number[]) => {
      if (years.length) setAvailableYears(years)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    let cancelled = false
    fetch(`/api/stats?year=${year}`)
      .then(r => r.json())
      .then((data: StatsData) => { if (!cancelled) setLoaded({ year, stats: data }) })
      .catch(() => { if (!cancelled) setLoaded({ year, stats: null }) })
    return () => { cancelled = true }
  }, [year])

  const monthKey = `${year}-${String(month).padStart(2, '0')}`
  const monthData = stats?.byMonth[monthKey]
  const availableMonths = useMemo(() =>
    Object.keys(stats?.byMonth ?? {}).map(k => parseInt(k.split('-')[1])),
    [stats]
  )

  const rows = useMemo(() => {
    const byCategory = monthData?.byCategory ?? {}
    const byCategoryHolder = monthData?.byCategoryHolder ?? {}
    return Object.entries(byCategory)
      .map(([category, total]) => ({
        category,
        self: byCategoryHolder[category]?.self ?? 0,
        spouse: byCategoryHolder[category]?.spouse ?? 0,
        total,
      }))
      .sort((a, b) => b.total - a.total)
  }, [monthData])

  const totals = useMemo(() => ({
    self: rows.reduce((sum, r) => sum + r.self, 0),
    spouse: rows.reduce((sum, r) => sum + r.spouse, 0),
    total: rows.reduce((sum, r) => sum + r.total, 0),
  }), [rows])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-gray-900">By Category</h1>
        <div className="flex items-center gap-2">
          <select
            className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white"
            value={month}
            onChange={e => setMonth(parseInt(e.target.value))}
          >
            {MONTHS.map((m, i) => (
              <option key={i} value={i + 1} disabled={!availableMonths.includes(i + 1)}>
                {m}
              </option>
            ))}
          </select>
          <select
            className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white"
            value={year}
            onChange={e => setYear(parseInt(e.target.value))}
          >
            {availableYears.map(y => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <p className="text-center text-gray-400 py-8 text-sm">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-center text-gray-400 py-8 text-sm">No data for {MONTHS[month - 1]} {year}.</p>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-xs text-gray-400 uppercase tracking-wide">
                <th className="text-left px-4 py-3 font-medium">Category</th>
                <th className="text-right px-3 py-3 font-medium">Mine</th>
                <th className="text-right px-3 py-3 font-medium">Spouse</th>
                <th className="text-right px-4 py-3 font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map(r => (
                <tr key={r.category} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-2.5 text-gray-700">{r.category}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-gray-900">{fmt(r.self)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-rose-700">{fmt(r.spouse)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-gray-900">{fmt(r.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-gray-200 bg-gray-50 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                <td className="px-4 py-2.5">Total</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-gray-900">{fmt(totals.self)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-rose-700">{fmt(totals.spouse)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-gray-900">{fmt(totals.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  )
}
