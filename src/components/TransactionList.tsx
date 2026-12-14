'use client'

import React, { useState } from 'react'
import { CATEGORIES } from '@/lib/categories'
import { recurringKey, aliasKey } from '@/lib/recurringKey'
import { AliasEditable } from '@/components/AliasEditable'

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
  transaction_alias?: string | null
}

const CATEGORY_COLORS: Record<string, string> = {
  'Food & Dining': 'bg-orange-100 text-orange-700',
  'Groceries': 'bg-green-100 text-green-700',
  'Shopping': 'bg-blue-100 text-blue-700',
  'Travel': 'bg-purple-100 text-purple-700',
  'Utilities': 'bg-yellow-100 text-yellow-700',
  'Housing': 'bg-red-100 text-red-700',
  'Fuel': 'bg-gray-100 text-gray-700',
  'Health': 'bg-pink-100 text-pink-700',
  'Education': 'bg-violet-100 text-violet-700',
  'Entertainment': 'bg-indigo-100 text-indigo-700',
  'Subscriptions': 'bg-cyan-100 text-cyan-700',
  'Investments': 'bg-teal-100 text-teal-700',
  'Transfer': 'bg-slate-100 text-slate-500',
  'Rewards': 'bg-emerald-100 text-emerald-700',
  'Government': 'bg-stone-100 text-stone-700',
}

const SOURCE_SHORT: Record<string, string> = {
  icici_bank: 'ICICI Bank',
  icici_amazon_cc: 'Amazon CC',
  icici_epm_cc: 'EPM CC',
  axis_airtel_cc: 'Airtel CC',
  axis_myzone_cc: 'MyZone CC',
  axis_bank: 'Axis Bank',
  union_bank: 'Union Bank',
  yes_klick_cc: 'Klick CC',
}

const HOLDER_LABEL: Record<'self' | 'spouse', string> = {
  self: 'Self',
  spouse: 'Spouse',
}

const HOLDER_STYLES: Record<'self' | 'spouse', string> = {
  self: 'bg-slate-100 text-slate-700',
  spouse: 'bg-rose-100 text-rose-700',
}

function trimFileName(fileName: string) {
  if (!fileName) return ''
  return fileName.length > 34 ? `${fileName.slice(0, 31)}...` : fileName
}

function fmt(n: number) {
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(n)
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

function CopyBadge({ fileName }: { fileName: string }) {
  const [copied, setCopied] = useState(false)

  function handleClick() {
    navigator.clipboard.writeText(fileName).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  return (
    <button
      onClick={handleClick}
      title={fileName}
      className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-amber-100 text-amber-700 hover:bg-amber-200 transition-colors truncate max-w-40 cursor-pointer"
    >
      {copied ? 'Copied!' : `PDF: ${trimFileName(fileName)}`}
    </button>
  )
}

function CategorySelect({ tx, onCategoryChange }: { tx: Transaction; onCategoryChange: (id: string, category: string) => void }) {
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<'idle' | 'saved' | 'error'>('idle')

  async function handleChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const category = e.target.value
    setSaving(true)
    setStatus('idle')
    try {
      const res = await fetch('/api/transactions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: tx.id, category }),
      })
      setSaving(false)
      if (res.ok) {
        onCategoryChange(tx.id, category)
        setStatus('saved')
      } else {
        setStatus('error')
      }
    } catch {
      setSaving(false)
      setStatus('error')
    }
    setTimeout(() => setStatus('idle'), 1500)
  }

  return (
    <div className="flex items-center gap-1.5">
      {status === 'saved' && <span className="text-[10px] text-green-600 font-medium">Saved</span>}
      {status === 'error' && <span className="text-[10px] text-red-600 font-medium">Failed</span>}
      <select
        value={tx.category}
        onChange={handleChange}
        disabled={saving}
        className={`text-xs pl-2 pr-1 py-0.5 rounded-full font-medium border-0 cursor-pointer disabled:opacity-50 ${CATEGORY_COLORS[tx.category] ?? 'bg-gray-100 text-gray-600'}`}
      >
        {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
      </select>
    </div>
  )
}

// Descriptions where the identical bank text can mean a different real-world
// purchase every time, so an alias must be set per-transaction, not per-payee.
const AMBIGUOUS_DESCRIPTION = /^I ?SHOP\b|^REWARD360\b/i

export const TransactionList = React.memo(function TransactionList({
  transactions,
  onCategoryChange,
  aliases = {},
  onAliasChange,
  onTransactionAliasChange,
  selectedIds,
  onToggleSelect,
}: {
  transactions: Transaction[]
  onCategoryChange: (id: string, category: string) => void
  aliases?: Record<string, string>
  onAliasChange?: (recKey: string, cardHolder: string, alias: string | null) => void
  onTransactionAliasChange?: (id: string, alias: string | null) => void
  selectedIds?: Set<string>
  onToggleSelect?: (id: string) => void
}) {
  if (!transactions.length) {
    return <p className="text-center text-gray-400 py-8">No transactions found</p>
  }

  const selectable = !!selectedIds && !!onToggleSelect

  return (
    <div className="divide-y divide-gray-50">
      {transactions.map(tx => {
        const recKey = recurringKey(tx.description)
        const alias = tx.transaction_alias ?? aliases[aliasKey(recKey, tx.card_holder)] ?? null
        const perTransaction = !!tx.transaction_alias || AMBIGUOUS_DESCRIPTION.test(tx.description)
        return (
        <div key={tx.id} className="flex items-start gap-3 py-3 px-1">
          {selectable && (
            <input
              type="checkbox"
              checked={selectedIds!.has(tx.id)}
              onChange={() => onToggleSelect!(tx.id)}
              className="mt-1.5 rounded border-gray-300"
            />
          )}
          <div className="flex-1 min-w-0">
            <AliasEditable
              recurringKey={recKey}
              cardHolder={tx.card_holder}
              rawDescription={tx.description}
              alias={alias}
              target={perTransaction ? { mode: 'transaction', transactionId: tx.id } : { mode: 'payee' }}
              onSaved={next => perTransaction
                ? onTransactionAliasChange?.(tx.id, next)
                : onAliasChange?.(recKey, tx.card_holder, next)
              }
            />
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-xs text-gray-400">{formatDate(tx.date)}</span>
              <span className="text-xs text-gray-300">·</span>
              <span className="text-xs text-gray-400">{SOURCE_SHORT[tx.source] ?? tx.source}</span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-medium uppercase tracking-wide ${HOLDER_STYLES[tx.card_holder] ?? 'bg-gray-100 text-gray-600'}`}
              >
                {HOLDER_LABEL[tx.card_holder] ?? tx.card_holder}
              </span>
              {tx.source_file_name && (
                <CopyBadge fileName={tx.source_file_name} />
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <CategorySelect tx={tx} onCategoryChange={onCategoryChange} />
            <span className={`text-sm font-semibold tabular-nums ${tx.type === 'credit' ? 'text-green-600' : 'text-gray-900'}`}>
              {tx.type === 'credit' ? '+' : '-'}₹{fmt(tx.amount)}
            </span>
          </div>
        </div>
        )
      })}
    </div>
  )
})
