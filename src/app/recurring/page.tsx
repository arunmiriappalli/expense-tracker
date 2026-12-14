'use client'

import { useState, useEffect, useMemo } from 'react'
import type { RecurringTransactionRow, RecentRecurringRow } from '@/app/api/recurring/route'
import { MultiSelect } from '@/components/MultiSelect'
import { AliasEditable } from '@/components/AliasEditable'
import { aliasKey } from '@/lib/recurringKey'
import { fmt, MONTHS } from '@/lib/utils'

const DEFAULT_EXCLUDED_CATEGORIES = ['Transfer']

export default function RecurringPage() {
  const [rows, setRows] = useState<RecurringTransactionRow[]>([])
  const [recentRows, setRecentRows] = useState<RecentRecurringRow[]>([])
  const [monthLabels, setMonthLabels] = useState<{ year: number; month: number }[]>([])
  const [aliasOverrides, setAliasOverrides] = useState<Record<string, string | null>>({})
  const [loading, setLoading] = useState(true)
  const [excludedCategories, setExcludedCategories] = useState<Set<string>>(new Set(DEFAULT_EXCLUDED_CATEGORIES))
  const [cardHolder, setCardHolder] = useState('all')

  useEffect(() => { document.title = 'Recurring · Spends' }, [])

  useEffect(() => {
    fetch('/api/recurring')
      .then(r => r.json())
      .then(data => {
        setRows(Array.isArray(data.rows) ? data.rows : [])
        setRecentRows(Array.isArray(data.recentRows) ? data.recentRows : [])
        setMonthLabels(Array.isArray(data.recentMonthLabels) ? data.recentMonthLabels : [])
        setLoading(false)
      })
  }, [])

  const getAlias = (r: { recurringKey: string; cardHolder: string; alias: string | null }) => {
    const k = aliasKey(r.recurringKey, r.cardHolder)
    return k in aliasOverrides ? aliasOverrides[k] : r.alias
  }
  const setAlias = (r: { recurringKey: string; cardHolder: string }, alias: string | null) => {
    setAliasOverrides(prev => ({ ...prev, [aliasKey(r.recurringKey, r.cardHolder)]: alias }))
  }

  const categories = useMemo(
    () => Array.from(new Set(rows.map(r => r.category))).sort(),
    [rows]
  )
  const cardHolders = useMemo(
    () => Array.from(new Set(rows.map(r => r.cardHolder))).sort(),
    [rows]
  )

  const filtered = rows.filter(
    r => !excludedCategories.has(r.category) && (cardHolder === 'all' || r.cardHolder === cardHolder)
  )

  const recentFiltered = recentRows.filter(
    r => !excludedCategories.has(r.category) && (cardHolder === 'all' || r.cardHolder === cardHolder)
  )

  const recentTotals = useMemo(() => {
    const monthlyTotals = monthLabels.map((_, i) =>
      recentFiltered.reduce((sum, r) => sum + r.monthlyAmounts[i], 0)
    )
    const avgTotal = recentFiltered.reduce((sum, r) => sum + r.avgAmount, 0)
    return { monthlyTotals, avgTotal }
  }, [recentFiltered, monthLabels])

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-gray-900">Recurring Expenses</h1>
        <p className="text-sm text-gray-500">Expenses seen in 3 or more different months.</p>
      </div>

      <div className="flex gap-3">
        <MultiSelect
          label="Categories"
          options={categories}
          selected={new Set(categories.filter(c => !excludedCategories.has(c)))}
          onChange={next => setExcludedCategories(new Set(categories.filter(c => !next.has(c))))}
        />
        <select
          value={cardHolder}
          onChange={e => setCardHolder(e.target.value)}
          className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 bg-white text-gray-700 capitalize"
        >
          <option value="all">Everyone</option>
          {cardHolders.map(c => <option key={c} value={c} className="capitalize">{c}</option>)}
        </select>
      </div>

      {!loading && recentRows.length > 0 && (
        <div>
          <p className="text-xs uppercase tracking-wide text-gray-400 mb-2">
            Recent recurring spend — last {monthLabels.length} months (seen in at least 3)
          </p>
          <div className="bg-white rounded-2xl border border-gray-100 overflow-x-auto">
            <table className="w-full text-sm min-w-[820px]">
              <thead>
                <tr className="border-b border-gray-100 text-xs text-gray-400 uppercase tracking-wide">
                  <th className="text-left px-4 py-3 font-medium">Description</th>
                  <th className="text-left px-3 py-3 font-medium">Category</th>
                  <th className="text-left px-3 py-3 font-medium">Who</th>
                  {monthLabels.map(m => (
                    <th key={`${m.year}-${m.month}`} className="text-right px-3 py-3 font-medium whitespace-nowrap">
                      {MONTHS[m.month - 1]} {m.year}
                    </th>
                  ))}
                  <th className="text-right px-4 py-3 font-medium">Avg (all-time)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {recentFiltered.map(r => (
                  <tr key={`${r.recurringKey}-${r.cardHolder}-${r.category}`} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-2.5 text-gray-700 max-w-[240px] overflow-hidden">
                      <AliasEditable
                        variant="compact"
                        recurringKey={r.recurringKey}
                        cardHolder={r.cardHolder}
                        rawDescription={r.description}
                        alias={getAlias(r)}
                        onSaved={alias => setAlias(r, alias)}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-gray-500 whitespace-nowrap">{r.category}</td>
                    <td className="px-3 py-2.5 text-gray-500 whitespace-nowrap capitalize">{r.cardHolder}</td>
                    {r.monthlyAmounts.map((amt, i) => (
                      <td key={i} className="px-3 py-2.5 text-right tabular-nums text-gray-900">
                        {amt > 0 ? fmt(amt) : <span className="text-gray-300">—</span>}
                      </td>
                    ))}
                    <td className="px-4 py-2.5 text-right tabular-nums text-gray-400">{fmt(r.avgAmount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-gray-200 bg-gray-50 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  <td className="px-4 py-2.5" colSpan={3}>Total</td>
                  {recentTotals.monthlyTotals.map((total, i) => (
                    <td key={i} className="px-3 py-2.5 text-right tabular-nums text-gray-900">{fmt(total)}</td>
                  ))}
                  <td className="px-4 py-2.5 text-right tabular-nums text-gray-500">{fmt(recentTotals.avgTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {loading ? (
        <p className="text-center text-gray-400 py-8 text-sm">Loading…</p>
      ) : filtered.length === 0 ? (
        <p className="text-center text-gray-400 py-8 text-sm">No recurring expenses found.</p>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-x-auto">
          <table className="w-full text-sm min-w-[720px]">
            <thead>
              <tr className="border-b border-gray-100 text-xs text-gray-400 uppercase tracking-wide">
                <th className="text-left px-4 py-3 font-medium">Description</th>
                <th className="text-left px-3 py-3 font-medium">Category</th>
                <th className="text-left px-3 py-3 font-medium">Who</th>
                <th className="text-right px-3 py-3 font-medium">Months</th>
                <th className="text-right px-3 py-3 font-medium">Avg</th>
                <th className="text-right px-3 py-3 font-medium">Range</th>
                <th className="text-right px-4 py-3 font-medium">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {filtered.map(r => (
                <tr key={`${r.recurringKey}-${r.cardHolder}-${r.category}`} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-2.5 text-gray-700 max-w-[240px] overflow-hidden">
                    <AliasEditable
                      variant="compact"
                      recurringKey={r.recurringKey}
                      cardHolder={r.cardHolder}
                      rawDescription={r.description}
                      alias={getAlias(r)}
                      onSaved={alias => setAlias(r, alias)}
                    />
                  </td>
                  <td className="px-3 py-2.5 text-gray-500 whitespace-nowrap">{r.category}</td>
                  <td className="px-3 py-2.5 text-gray-500 whitespace-nowrap capitalize">{r.cardHolder}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-gray-900">{r.occurrences}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-gray-900">{fmt(r.avgAmount)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-gray-400 whitespace-nowrap">
                    {r.minAmount === r.maxAmount ? '—' : `${fmt(r.minAmount)} – ${fmt(r.maxAmount)}`}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-gray-500 whitespace-nowrap">
                    {new Date(r.lastDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
