import { NextResponse } from 'next/server'
import { sql } from '@/lib/db/client'
import { recurringKey, formatDescription, aliasKey } from '@/lib/recurringKey'

export interface RecurringTransactionRow {
  recurringKey: string
  description: string
  alias: string | null
  category: string
  cardHolder: string
  occurrences: number
  minAmount: number
  maxAmount: number
  avgAmount: number
  lastDate: string
}

export interface RecentRecurringRow {
  recurringKey: string
  description: string
  alias: string | null
  category: string
  cardHolder: string
  monthlyAmounts: number[]
  avgAmount: number
}

export interface RecurringResponse {
  rows: RecurringTransactionRow[]
  recentRows: RecentRecurringRow[]
  recentMonthLabels: { year: number; month: number }[]
}

// Window for the "recent recurring spend" table and how many of those months
// must have a spend for an item to count — not all 4, since the current
// (in-progress) month often hasn't posted a charge yet.
const RECENT_MONTHS_WINDOW = 4
const RECENT_MONTHS_MIN_HITS = 3

export async function GET() {
  let txns: { description: string; category: string; card_holder: string; amount: number; date: string; statement_year: number; statement_month: number }[]
  let aliasRows: { recurring_key: string; card_holder: string; alias: string }[]
  try {
    txns = await sql`
      SELECT description, category, card_holder, amount, date, statement_year, statement_month
      FROM transactions
      WHERE type = 'debit'
    `
    aliasRows = await sql`SELECT recurring_key, card_holder, alias FROM payee_aliases`
  } catch (err: unknown) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }

  const aliasMap = new Map(aliasRows.map(a => [aliasKey(a.recurring_key, a.card_holder), a.alias]))

  interface Group {
    key: string
    descriptionCounts: Map<string, number>
    categoryCounts: Map<string, number>
    cardHolder: string
    months: Set<number>
    amounts: number[]
    monthlyAmounts: Map<number, number>
    lastDate: string
  }

  const groups = new Map<string, Group>()

  for (const t of txns) {
    const key = recurringKey(t.description)
    if (!key) continue
    // Split by category too: the same payee can legitimately span categories
    // (e.g. a rewards portal used for both shopping and travel redemptions),
    // and lumping them together would hide that under a single majority label.
    const groupKey = `${key}|${t.card_holder}|${t.category}`
    let g = groups.get(groupKey)
    if (!g) {
      g = { key, descriptionCounts: new Map(), categoryCounts: new Map(), cardHolder: t.card_holder, months: new Set(), amounts: [], monthlyAmounts: new Map(), lastDate: t.date }
      groups.set(groupKey, g)
    }
    const monthKey = t.statement_year * 100 + t.statement_month
    g.descriptionCounts.set(t.description, (g.descriptionCounts.get(t.description) ?? 0) + 1)
    g.categoryCounts.set(t.category, (g.categoryCounts.get(t.category) ?? 0) + 1)
    g.months.add(monthKey)
    g.amounts.push(Number(t.amount))
    g.monthlyAmounts.set(monthKey, (g.monthlyAmounts.get(monthKey) ?? 0) + Number(t.amount))
    if (t.date > g.lastDate) g.lastDate = t.date
  }

  const mostCommon = (counts: Map<string, number>): string => {
    let best = ''
    let bestCount = -1
    for (const [k, c] of counts) if (c > bestCount) { best = k; bestCount = c }
    return best
  }

  const oneYearAgo = new Date()
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1)

  const qualifyingGroups = Array.from(groups.values())
    .filter(g => g.months.size >= 3 && new Date(g.lastDate) >= oneYearAgo)

  const rows: RecurringTransactionRow[] = qualifyingGroups
    .map(g => ({
      recurringKey: g.key,
      description: formatDescription(mostCommon(g.descriptionCounts)),
      alias: aliasMap.get(aliasKey(g.key, g.cardHolder)) ?? null,
      category: mostCommon(g.categoryCounts),
      cardHolder: g.cardHolder,
      occurrences: g.months.size,
      minAmount: Math.min(...g.amounts),
      maxAmount: Math.max(...g.amounts),
      avgAmount: g.amounts.reduce((a, b) => a + b, 0) / g.amounts.length,
      lastDate: g.lastDate,
    }))
    .sort((a, b) => b.avgAmount - a.avgAmount)

  const now = new Date()
  const recentMonthLabels = Array.from({ length: RECENT_MONTHS_WINDOW }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (RECENT_MONTHS_WINDOW - 1 - i), 1)
    return { year: d.getFullYear(), month: d.getMonth() + 1 }
  })
  const recentMonthKeys = recentMonthLabels.map(({ year, month }) => year * 100 + month)

  const recentRows: RecentRecurringRow[] = Array.from(groups.values())
    .map(g => ({ g, monthlyAmounts: recentMonthKeys.map(k => g.monthlyAmounts.get(k) ?? 0) }))
    .filter(({ monthlyAmounts }) => monthlyAmounts.filter(a => a > 0).length >= RECENT_MONTHS_MIN_HITS)
    .map(({ g, monthlyAmounts }) => ({
      recurringKey: g.key,
      description: formatDescription(mostCommon(g.descriptionCounts)),
      alias: aliasMap.get(aliasKey(g.key, g.cardHolder)) ?? null,
      category: mostCommon(g.categoryCounts),
      cardHolder: g.cardHolder,
      monthlyAmounts,
      avgAmount: g.amounts.reduce((a, b) => a + b, 0) / g.amounts.length,
    }))
    .sort((a, b) => b.monthlyAmounts.reduce((s, v) => s + v, 0) - a.monthlyAmounts.reduce((s, v) => s + v, 0))

  const response: RecurringResponse = { rows, recentRows, recentMonthLabels }
  return NextResponse.json(response, { headers: { 'Cache-Control': 'no-store' } })
}
