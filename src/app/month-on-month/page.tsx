'use client'

import { useState, useEffect, useMemo } from 'react'
import { fmt, MONTHS } from '@/lib/utils'

type Holder = 'total' | 'self' | 'spouse'

interface MonthStats {
  byCategory: Record<string, number>
  byCategoryHolder: Record<string, Record<'self' | 'spouse', number>>
}

interface StatsData {
  byMonth: Record<string, MonthStats>
}

const WINDOW = 6
// Cells are tinted only when a category is big enough for swings to matter.
const MIN_AVG_FOR_TINT = 500

const HOLDERS: { key: Holder; label: string }[] = [
  { key: 'total', label: 'Total' },
  { key: 'self', label: 'Mine' },
  { key: 'spouse', label: 'Spouse' },
]

function monthKey(y: number, m: number) {
  return `${y}-${String(m).padStart(2, '0')}`
}

/** The WINDOW months ending at (year, month), oldest first. */
function windowMonths(year: number, month: number) {
  const out: { year: number; month: number; key: string }[] = []
  for (let i = WINDOW - 1; i >= 0; i--) {
    const d = new Date(year, month - 1 - i, 1)
    out.push({ year: d.getFullYear(), month: d.getMonth() + 1, key: monthKey(d.getFullYear(), d.getMonth() + 1) })
  }
  return out
}

function valueFor(stats: MonthStats | undefined, category: string, holder: Holder): number {
  if (!stats) return 0
  if (holder === 'total') return stats.byCategory[category] ?? 0
  return stats.byCategoryHolder[category]?.[holder] ?? 0
}

function tint(value: number, avg: number): string {
  if (avg < MIN_AVG_FOR_TINT) return ''
  const ratio = value / avg
  if (ratio >= 2) return 'bg-red-100 text-red-800'
  if (ratio >= 1.4) return 'bg-red-50 text-red-700'
  if (ratio <= 0.3) return 'bg-emerald-100 text-emerald-800'
  if (ratio <= 0.6) return 'bg-emerald-50 text-emerald-700'
  return ''
}

export default function MonthOnMonthPage() {
  const now = new Date()
  const currentKey = monthKey(now.getFullYear(), now.getMonth() + 1)
  const [endYear, setEndYear] = useState(now.getFullYear())
  const [endMonth, setEndMonth] = useState(now.getMonth() + 1)
  const [holder, setHolder] = useState<Holder>('total')
  const [availableYears, setAvailableYears] = useState<number[]>([now.getFullYear()])
  // Cache per year; a year is fetched once and reused as the window slides.
  const [statsByYear, setStatsByYear] = useState<Record<number, StatsData | null>>({})

  useEffect(() => { document.title = 'Month on Month · Spends' }, [])

  useEffect(() => {
    fetch('/api/years').then(r => r.json()).then((years: number[]) => {
      if (years.length) setAvailableYears(years)
    }).catch(() => {})
  }, [])

  const months = useMemo(() => windowMonths(endYear, endMonth), [endYear, endMonth])

  // The window can span two calendar years; /api/stats is per-year.
  const neededYears = useMemo(() => Array.from(new Set(months.map(m => m.year))), [months])
  const loading = neededYears.some(y => !(y in statsByYear))

  useEffect(() => {
    for (const y of neededYears) {
      if (y in statsByYear) continue
      fetch(`/api/stats?year=${y}`)
        .then(r => r.json())
        .then((d: StatsData) => setStatsByYear(prev => ({ ...prev, [y]: d })))
        .catch(() => setStatsByYear(prev => ({ ...prev, [y]: null })))
    }
  }, [neededYears, statsByYear])

  const monthStats = useMemo(
    () => months.map(m => statsByYear[m.year]?.byMonth?.[m.key]),
    [months, statsByYear],
  )

  // The in-progress month is shown but kept out of the average.
  const isPartial = useMemo(() => months.map(m => m.key === currentKey), [months, currentKey])
  const fullMonthCount = isPartial.filter(p => !p).length || 1

  const rows = useMemo(() => {
    const categories = new Set<string>()
    for (const s of monthStats) for (const c of Object.keys(s?.byCategory ?? {})) categories.add(c)

    return Array.from(categories)
      .map(category => {
        const values = monthStats.map(s => valueFor(s, category, holder))
        const fullSum = values.reduce((sum, v, i) => sum + (isPartial[i] ? 0 : v), 0)
        return {
          category,
          values,
          avg: fullSum / fullMonthCount,
          total: values.reduce((a, b) => a + b, 0),
        }
      })
      .filter(r => r.total > 0)
      .sort((a, b) => b.total - a.total)
  }, [monthStats, holder, isPartial, fullMonthCount])

  const columnTotals = months.map((_, i) => rows.reduce((sum, r) => sum + r.values[i], 0))
  const avgTotal = rows.reduce((sum, r) => sum + r.avg, 0)

  const holderColor = holder === 'spouse' ? 'text-rose-700' : 'text-gray-900'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold text-gray-900">Month on Month</h1>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
            {HOLDERS.map(h => (
              <button
                key={h.key}
                onClick={() => setHolder(h.key)}
                className={`text-sm px-3 py-1 rounded-md transition-colors ${
                  holder === h.key ? 'bg-gray-900 text-white' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {h.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-gray-400">ending</span>
          <select
            className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white"
            value={endMonth}
            onChange={e => setEndMonth(parseInt(e.target.value))}
          >
            {MONTHS.map((m, i) => (
              <option key={i} value={i + 1}>{m}</option>
            ))}
          </select>
          <select
            className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white"
            value={endYear}
            onChange={e => setEndYear(parseInt(e.target.value))}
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
        <p className="text-center text-gray-400 py-8 text-sm">No data for this period.</p>
      ) : (
        <>
          <div className="bg-white rounded-2xl border border-gray-100 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-xs text-gray-400 uppercase tracking-wide">
                  <th className="text-left px-4 py-3 font-medium sticky left-0 bg-white">Category</th>
                  {months.map((m, i) => (
                    <th key={m.key} className="text-right px-3 py-3 font-medium whitespace-nowrap">
                      {MONTHS[m.month - 1]} {String(m.year).slice(2)}
                      {isPartial[i] && <span className="block normal-case tracking-normal text-[10px] text-gray-400">so far</span>}
                    </th>
                  ))}
                  <th className="text-right px-4 py-3 font-medium border-l border-gray-100">Avg</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {rows.map(r => (
                  <tr key={r.category} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-2 text-gray-700 sticky left-0 bg-white whitespace-nowrap">{r.category}</td>
                    {r.values.map((v, i) => (
                      <td
                        key={months[i].key}
                        className={`px-3 py-2 text-right tabular-nums whitespace-nowrap ${
                          isPartial[i] ? 'text-gray-400' : tint(v, r.avg) || holderColor
                        }`}
                      >
                        {v > 0 ? fmt(v) : <span className="text-gray-300">–</span>}
                      </td>
                    ))}
                    <td className="px-4 py-2 text-right tabular-nums font-semibold text-gray-900 border-l border-gray-100 whitespace-nowrap">
                      {fmt(r.avg)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-gray-200 bg-gray-50 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  <td className="px-4 py-2.5 sticky left-0 bg-gray-50">Total</td>
                  {columnTotals.map((t, i) => (
                    <td
                      key={months[i].key}
                      className={`px-3 py-2.5 text-right tabular-nums whitespace-nowrap ${isPartial[i] ? 'text-gray-400' : holderColor}`}
                    >
                      {fmt(t)}
                    </td>
                  ))}
                  <td className="px-4 py-2.5 text-right tabular-nums text-gray-900 border-l border-gray-100 whitespace-nowrap">
                    {fmt(avgTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-xs text-gray-400 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>Compared with the category&apos;s average (in-progress month excluded):</span>
            <span className="px-1.5 rounded bg-red-100 text-red-800">≥ 2×</span>
            <span className="px-1.5 rounded bg-red-50 text-red-700">≥ 1.4×</span>
            <span className="px-1.5 rounded bg-emerald-50 text-emerald-700">≤ 0.6×</span>
            <span className="px-1.5 rounded bg-emerald-100 text-emerald-800">≤ 0.3×</span>
          </p>
        </>
      )}
    </div>
  )
}
