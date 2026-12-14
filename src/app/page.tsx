'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { CategoryChart } from '@/components/CategoryChart'
import { TrendChart } from '@/components/TrendChart'
import { TransactionList } from '@/components/TransactionList'
import { MultiSelect } from '@/components/MultiSelect'
import { aliasKey } from '@/lib/recurringKey'
import { ESSENTIAL_CATEGORIES } from '@/lib/categories'
import { fmt, MONTHS } from '@/lib/utils'

const DEFAULT_EXCLUDED_CATEGORIES = ['Transfer', 'Investments']

interface StatsData {
  byMonth: Record<string, {
    total: number
    byCategory: Record<string, number>
    byHolder: Record<'self' | 'spouse', number>
    byCategoryHolder: Record<string, Record<'self' | 'spouse', number>>
  }>
  spendByMonth: Record<string, {
    total: number
    byCategory: Record<string, number>
    byHolder: Record<'self' | 'spouse', number>
  }>
  byCategory: Record<string, number>
  spendByCategory: Record<string, number>
  byHolder: Record<'self' | 'spouse', number>
  spendByHolder: Record<'self' | 'spouse', number>
  annualTotal: number
  annualActivityTotal: number
  year: number
}

interface Transaction {
  id: string
  date: string
  description: string
  amount: number
  type: string
  category: string
  source: string
  source_file_name: string
  card_holder: 'self' | 'spouse'
  statement_month: number
  statement_year: number
  transaction_alias?: string | null
}

export default function Dashboard() {
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [holderFilter, setHolderFilter] = useState<'all' | 'self' | 'spouse'>('all')
  const [excludedCategories, setExcludedCategories] = useState<Set<string>>(new Set(DEFAULT_EXCLUDED_CATEGORIES))
  const [stats, setStats] = useState<StatsData | null>(null)
  // Bumped to refetch stats after a category edit.
  const [statsVersion, setStatsVersion] = useState(0)
  // Rows tagged with the month they belong to; loading = not loaded for this month yet.
  const [loadedTx, setLoadedTx] = useState<{ key: string; rows: Transaction[] } | null>(null)
  const [availableYears, setAvailableYears] = useState<number[]>([now.getFullYear()])
  const [aliases, setAliases] = useState<Record<string, string>>({})

  const handleBarClick = useCallback((monthKey: string) => {
    const [y, m] = monthKey.split('-')
    setYear(parseInt(y))
    setMonth(parseInt(m))
  }, [setYear, setMonth])

  const txKey = `${year}-${month}`
  const loading = loadedTx?.key !== txKey
  const transactions = useMemo(() => (loading ? [] : loadedTx.rows), [loading, loadedTx])

  const updateTransaction = useCallback((id: string, patch: Partial<Transaction>) => {
    setLoadedTx(prev => prev && { ...prev, rows: prev.rows.map(tx => tx.id === id ? { ...tx, ...patch } : tx) })
  }, [setLoadedTx])

  const handleCategoryChange = useCallback((id: string, category: string) => {
    updateTransaction(id, { category })
    setStatsVersion(v => v + 1)
  }, [updateTransaction, setStatsVersion])

  const handleAliasChange = useCallback((recKey: string, cardHolder: string, alias: string | null) => {
    setAliases(prev => {
      const next = { ...prev }
      const k = aliasKey(recKey, cardHolder)
      if (alias) next[k] = alias
      else delete next[k]
      return next
    })
  }, [])

  const handleTransactionAliasChange = useCallback((id: string, alias: string | null) => {
    updateTransaction(id, { transaction_alias: alias })
  }, [updateTransaction])

  useEffect(() => {
    fetch('/api/years').then(r => r.json()).then((years: number[]) => {
      if (years.length) setAvailableYears(years)
    }).catch(() => {})
  }, [])
  useEffect(() => {
    fetch('/api/aliases').then(r => r.json()).then((rows: { recurringKey: string; cardHolder: string; alias: string }[]) => {
      if (Array.isArray(rows)) {
        setAliases(Object.fromEntries(rows.map(r => [aliasKey(r.recurringKey, r.cardHolder), r.alias])))
      }
    }).catch(() => {})
  }, [])
  useEffect(() => { document.title = `${MONTHS[month - 1]} ${year} · Spends` }, [month, year])
  useEffect(() => {
    let cancelled = false
    fetch(`/api/stats?year=${year}`)
      .then(r => (r.ok ? r.json() : null))
      .then((data: StatsData | null) => { if (!cancelled && data) setStats(data) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [year, statsVersion])
  useEffect(() => {
    let cancelled = false
    const key = `${year}-${month}`
    fetch(`/api/transactions?year=${year}&month=${month}&type=debit`)
      .then(r => (r.ok ? r.json() : []))
      .then((rows: Transaction[]) => { if (!cancelled) setLoadedTx({ key, rows: Array.isArray(rows) ? rows : [] }) })
      .catch(() => { if (!cancelled) setLoadedTx({ key, rows: [] }) })
    return () => { cancelled = true }
  }, [year, month])

  const currentMonthKey = `${year}-${String(month).padStart(2, '0')}`
  const currentMonthSpendData = stats?.spendByMonth[currentMonthKey]
  const currentMonthActivityData = stats?.byMonth[currentMonthKey]
  const monthSpendTotal = currentMonthSpendData?.total ?? 0
  const monthCategories = useMemo(() => currentMonthActivityData?.byCategory ?? {}, [currentMonthActivityData])
  const monthCategoryHolder = useMemo(() => currentMonthActivityData?.byCategoryHolder ?? {}, [currentMonthActivityData])
  const monthByHolder = currentMonthSpendData?.byHolder ?? { self: 0, spouse: 0 }

  const trendData = useMemo(() =>
    Object.entries(stats?.spendByMonth ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([m, d]) => ({ month: m, total: d.total })),
    [stats]
  )

  const availableMonths = useMemo(() =>
    Object.keys(stats?.byMonth ?? {}).map(k => parseInt(k.split('-')[1])),
    [stats]
  )

  const transactionCategories = useMemo(() =>
    Array.from(new Set(transactions.map(tx => tx.category))).sort((a, b) => a.localeCompare(b)),
    [transactions]
  )

  const filteredTransactions = useMemo(() =>
    transactions
      .filter(tx => holderFilter === 'all' || tx.card_holder === holderFilter)
      .filter(tx => !excludedCategories.has(tx.category))
      .slice()
      .sort((a, b) => {
        const diff = b.amount - a.amount
        if (diff !== 0) return diff
        return b.date.localeCompare(a.date)
      }),
    [transactions, holderFilter, excludedCategories]
  )

  const { avgMonthly, avgDivisor } = useMemo(() => {
    if (!stats) return { avgMonthly: 0, avgDivisor: 1 }
    const divisor = Math.min(Object.keys(stats.spendByMonth).length, 12) || 1
    return { avgMonthly: stats.annualTotal / divisor, avgDivisor: divisor }
  }, [stats])

  const monthBaseTotal = useMemo(() =>
    Object.entries(monthCategories)
      .filter(([cat]) => cat !== 'Investments' && cat !== 'Transfer')
      .reduce((sum, [, amt]) => sum + amt, 0),
    [monthCategories]
  )

  const { essentialTotal, nonEssentialTotal, essentialByHolder, nonEssentialByHolder } = useMemo(() => {
    let essential = 0
    let nonEssential = 0
    const essentialByHolder = { self: 0, spouse: 0 }
    const nonEssentialByHolder = { self: 0, spouse: 0 }
    for (const [cat, amt] of Object.entries(monthCategories)) {
      if (cat === 'Investments' || cat === 'Transfer' || cat === 'Rewards') continue
      const holders = monthCategoryHolder[cat]
      if (ESSENTIAL_CATEGORIES.has(cat)) {
        essential += amt
        essentialByHolder.self += holders?.self ?? 0
        essentialByHolder.spouse += holders?.spouse ?? 0
      } else {
        nonEssential += amt
        nonEssentialByHolder.self += holders?.self ?? 0
        nonEssentialByHolder.spouse += holders?.spouse ?? 0
      }
    }
    return { essentialTotal: essential, nonEssentialTotal: nonEssential, essentialByHolder, nonEssentialByHolder }
  }, [monthCategories, monthCategoryHolder])

  const { monthCategoriesSelf, monthCategoriesSpouse } = useMemo(() => {
    const self: Record<string, number> = {}
    const spouse: Record<string, number> = {}
    for (const [cat, holders] of Object.entries(monthCategoryHolder)) {
      if (holders.self > 0) self[cat] = holders.self
      if (holders.spouse > 0) spouse[cat] = holders.spouse
    }
    return { monthCategoriesSelf: self, monthCategoriesSpouse: spouse }
  }, [monthCategoryHolder])

  return (
    <div className="space-y-4">
      {/* Header controls */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-gray-900">{MONTHS[month - 1]} {year}</h1>
          <p className="text-2xl font-bold text-gray-900 mt-0.5">{fmt(monthSpendTotal)}</p>
        </div>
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

      {/* Annual summary */}
      {stats && (
        <Card className="bg-blue-600 text-white border-0">
          <CardContent className="pt-4 pb-4">
            <p className="text-blue-100 text-sm">Annual spend {year}</p>
            <p className="text-3xl font-bold mt-0.5">{fmt(stats.annualTotal)}</p>
            <p className="text-blue-200 text-xs mt-1">
              Avg/month: {fmt(avgMonthly)} · over {avgDivisor} month{avgDivisor !== 1 ? 's' : ''}
            </p>
            <p className="text-blue-200 text-xs mt-0.5">
              All money out: {fmt(stats.annualActivityTotal)}
            </p>
          </CardContent>
        </Card>
      )}

      {/* Monthly split by person */}
      {(currentMonthSpendData || currentMonthActivityData) && (
        <Card>
          <CardHeader className="pb-2 pt-4">
            <CardTitle className="text-sm text-gray-500 font-medium">
              This month by person — {MONTHS[month - 1]}
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-2xl border border-gray-100 bg-gray-50/80 p-4">
                <p className="text-xs uppercase tracking-wide text-gray-500">Mine</p>
                <p className="mt-1 text-2xl font-semibold text-gray-900">{fmt(monthByHolder.self)}</p>
                <p className="mt-1 text-xs text-gray-500">
                  {monthSpendTotal > 0 ? Math.round((monthByHolder.self / monthSpendTotal) * 100) : 0}% of monthly spend
                </p>
              </div>
              <div className="rounded-2xl border border-rose-100 bg-rose-50/80 p-4">
                <p className="text-xs uppercase tracking-wide text-rose-500">Wife</p>
                <p className="mt-1 text-2xl font-semibold text-rose-900">{fmt(monthByHolder.spouse)}</p>
                <p className="mt-1 text-xs text-rose-500">
                  {monthSpendTotal > 0 ? Math.round((monthByHolder.spouse / monthSpendTotal) * 100) : 0}% of monthly spend
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Essential vs non-essential */}
      {(essentialTotal > 0 || nonEssentialTotal > 0) && (
        <Card>
          <CardHeader className="pb-2 pt-4">
            <CardTitle className="text-sm text-gray-500 font-medium">
              Essential vs non-essential — {MONTHS[month - 1]}
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-2xl border border-emerald-100 bg-emerald-50/80 p-4">
                <p className="text-xs uppercase tracking-wide text-emerald-600">Essential</p>
                <p className="mt-1 text-2xl font-semibold text-emerald-900">{fmt(essentialTotal)}</p>
                <p className="mt-1 text-xs text-emerald-600">
                  {essentialTotal + nonEssentialTotal > 0 ? Math.round((essentialTotal / (essentialTotal + nonEssentialTotal)) * 100) : 0}% of spend
                </p>
                <p className="mt-1 text-xs text-emerald-500">
                  Mine {fmt(essentialByHolder.self)}
                  <span className="mx-1">·</span>
                  Wife {fmt(essentialByHolder.spouse)}
                </p>
              </div>
              <div className="rounded-2xl border border-amber-100 bg-amber-50/80 p-4">
                <p className="text-xs uppercase tracking-wide text-amber-600">Non-essential</p>
                <p className="mt-1 text-2xl font-semibold text-amber-900">{fmt(nonEssentialTotal)}</p>
                <p className="mt-1 text-xs text-amber-600">
                  {essentialTotal + nonEssentialTotal > 0 ? Math.round((nonEssentialTotal / (essentialTotal + nonEssentialTotal)) * 100) : 0}% of spend
                </p>
                <p className="mt-1 text-xs text-amber-500">
                  Mine {fmt(nonEssentialByHolder.self)}
                  <span className="mx-1">·</span>
                  Wife {fmt(nonEssentialByHolder.spouse)}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Monthly trend */}
      {trendData.length > 1 && (
        <Card>
          <CardHeader className="pb-2 pt-4">
            <CardTitle className="text-sm text-gray-500 font-medium">Month on month</CardTitle>
          </CardHeader>
          <CardContent className="pb-4">
            <TrendChart data={trendData} activeMonth={currentMonthKey} onBarClick={handleBarClick} />
          </CardContent>
        </Card>
      )}

      {/* Category breakdown */}
      {Object.keys(monthCategories).length > 0 && (
        <Card>
          <CardHeader className="pb-2 pt-4">
            <CardTitle className="text-sm text-gray-500 font-medium">By category — all money out in {MONTHS[month - 1]}</CardTitle>
          </CardHeader>
          <CardContent className="pb-4">
            <CategoryChart data={monthCategories} />
          </CardContent>
        </Card>
      )}

      {/* Category breakdown by person */}
      {(Object.keys(monthCategoriesSelf).length > 0 || Object.keys(monthCategoriesSpouse).length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Card>
            <CardHeader className="pb-2 pt-4">
              <CardTitle className="text-sm text-gray-500 font-medium">Mine — by category</CardTitle>
            </CardHeader>
            <CardContent className="pb-4">
              {Object.keys(monthCategoriesSelf).length > 0
                ? <CategoryChart data={monthCategoriesSelf} />
                : <p className="text-center text-gray-400 py-8 text-sm">No spend</p>
              }
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2 pt-4">
              <CardTitle className="text-sm text-gray-500 font-medium">Wife — by category</CardTitle>
            </CardHeader>
            <CardContent className="pb-4">
              {Object.keys(monthCategoriesSpouse).length > 0
                ? <CategoryChart data={monthCategoriesSpouse} />
                : <p className="text-center text-gray-400 py-8 text-sm">No spend</p>
              }
            </CardContent>
          </Card>
        </div>
      )}

      {/* Top categories list */}
      {Object.keys(monthCategories).length > 0 && (
        <div className="space-y-2">
          {Object.entries(monthCategories)
            .sort((a, b) => b[1] - a[1])
            .map(([cat, amt]) => {
              const holders = monthCategoryHolder[cat]
              const selfAmt = holders?.self ?? 0
              const spouseAmt = holders?.spouse ?? 0
              const bothPresent = selfAmt > 0 && spouseAmt > 0
              return (
                <div key={cat} className="flex items-center justify-between bg-white rounded-xl px-4 py-3">
                  <span className="text-sm text-gray-700">{cat}</span>
                  <div className="text-right">
                    <div>
                      <span className="text-sm font-semibold text-gray-900">{fmt(amt)}</span>
                      {cat !== 'Investments' && cat !== 'Transfer' && (
                        <span className="text-xs text-gray-400 ml-2">
                          {monthBaseTotal > 0 ? Math.round((amt / monthBaseTotal) * 100) : 0}%
                        </span>
                      )}
                    </div>
                    {bothPresent && (
                      <div className="text-xs text-gray-400 mt-0.5">
                        <span>{fmt(selfAmt)}</span>
                        <span className="mx-1">·</span>
                        <span className="text-rose-400">{fmt(spouseAmt)}</span>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
        </div>
      )}

      {/* Transactions */}
      <Card>
        <CardHeader className="pb-2 pt-4">
          <CardTitle className="text-sm text-gray-500 font-medium">Transactions — {MONTHS[month - 1]}</CardTitle>
        </CardHeader>
        <CardContent className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
            <div className="flex flex-wrap items-center gap-2">
              <select
                className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white"
                value={holderFilter}
                onChange={e => setHolderFilter(e.target.value as 'all' | 'self' | 'spouse')}
              >
                <option value="all">All people</option>
                <option value="self">Self</option>
                <option value="spouse">Spouse</option>
              </select>
              <MultiSelect
                label="Categories"
                options={transactionCategories}
                selected={new Set(transactionCategories.filter(c => !excludedCategories.has(c)))}
                onChange={next => setExcludedCategories(new Set(transactionCategories.filter(c => !next.has(c))))}
              />
            </div>
            <p className="text-xs text-gray-400">
              Sorted by amount, highest first
            </p>
          </div>
          {loading
            ? <p className="text-center text-gray-400 py-6 text-sm">Loading…</p>
            : <TransactionList
                transactions={filteredTransactions}
                onCategoryChange={handleCategoryChange}
                aliases={aliases}
                onAliasChange={handleAliasChange}
                onTransactionAliasChange={handleTransactionAliasChange}
              />
          }
        </CardContent>
      </Card>

      {!stats && !loading && (
        <div className="text-center py-12 text-gray-400">
          <p className="text-4xl mb-3">📂</p>
          <p className="text-sm">No data yet.</p>
          <a href="/upload" className="text-sm text-blue-600 hover:underline mt-1 inline-block">
            Upload your first statement →
          </a>
        </div>
      )}
    </div>
  )
}
