'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { TransactionList } from '@/components/TransactionList'
import { aliasKey, recurringKey } from '@/lib/recurringKey'
import { CATEGORIES } from '@/lib/categories'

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

export default function SearchPage() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Transaction[]>([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const [aliases, setAliases] = useState<Record<string, string>>({})
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkCategory, setBulkCategory] = useState(CATEGORIES[0] ?? '')
  const [bulkAlias, setBulkAlias] = useState('')
  const [bulkBusy, setBulkBusy] = useState(false)

  useEffect(() => { document.title = 'Search · Spends' }, [])

  useEffect(() => {
    fetch('/api/aliases').then(r => r.json()).then((rows: { recurringKey: string; cardHolder: string; alias: string }[]) => {
      if (Array.isArray(rows)) {
        setAliases(Object.fromEntries(rows.map(r => [aliasKey(r.recurringKey, r.cardHolder), r.alias])))
      }
    }).catch(() => {})
  }, [])

  // Resets happen in the change handler; the effect only runs the debounced fetch.
  function handleQueryChange(value: string) {
    setQuery(value)
    setSelectedIds(new Set())
    if (value.trim().length < 2) {
      setResults([])
      setSearched(false)
      setLoading(false)
    } else {
      setLoading(true)
    }
  }

  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) return
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}`)
        .then(r => r.json())
        .then(data => {
          setResults(Array.isArray(data) ? data : [])
          setLoading(false)
          setSearched(true)
          setSelectedIds(new Set())
        })
        .catch(() => { setLoading(false); setSearched(true) })
    }, 300)
    return () => clearTimeout(timer)
  }, [query])

  const handleCategoryChange = useCallback((id: string, category: string) => {
    setResults(prev => prev.map(tx => tx.id === id ? { ...tx, category } : tx))
  }, [])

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
    setResults(prev => prev.map(tx => tx.id === id ? { ...tx, transaction_alias: alias } : tx))
  }, [])

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const allSelected = results.length > 0 && selectedIds.size === results.length

  const selectedTransactions = useMemo(
    () => results.filter(tx => selectedIds.has(tx.id)),
    [results, selectedIds]
  )

  async function applyBulkCategory() {
    if (selectedIds.size === 0 || bulkBusy) return
    setBulkBusy(true)
    const ids = Array.from(selectedIds)
    await Promise.all(ids.map(id =>
      fetch('/api/transactions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, category: bulkCategory }),
      })
    ))
    setResults(prev => prev.map(tx => selectedIds.has(tx.id) ? { ...tx, category: bulkCategory } : tx))
    setBulkBusy(false)
  }

  async function applyBulkAlias() {
    if (selectedIds.size === 0 || bulkBusy || !bulkAlias.trim()) return
    setBulkBusy(true)
    const pairs = new Map<string, { recurringKey: string; cardHolder: string }>()
    for (const tx of selectedTransactions) {
      const recKey = recurringKey(tx.description)
      if (!recKey) continue
      pairs.set(aliasKey(recKey, tx.card_holder), { recurringKey: recKey, cardHolder: tx.card_holder })
    }
    await Promise.all(Array.from(pairs.values()).map(p =>
      fetch('/api/aliases', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recurringKey: p.recurringKey, cardHolder: p.cardHolder, alias: bulkAlias.trim() }),
      })
    ))
    setAliases(prev => {
      const next = { ...prev }
      for (const k of pairs.keys()) next[k] = bulkAlias.trim()
      return next
    })
    setBulkBusy(false)
    setBulkAlias('')
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-gray-900">Search</h1>
        <p className="text-sm text-gray-500">Search transactions by description or alias, across all time.</p>
      </div>

      <input
        autoFocus
        type="text"
        value={query}
        onChange={e => handleQueryChange(e.target.value)}
        placeholder="Search e.g. rent, Swiggy, Amazon…"
        className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white"
      />

      {results.length > 0 && (
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-sm text-gray-600">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelectedIds(allSelected ? new Set() : new Set(results.map(r => r.id)))}
              className="rounded border-gray-300"
            />
            Select all ({results.length})
          </label>
        </div>
      )}

      {selectedIds.size > 0 && (
        <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 flex flex-wrap items-center gap-3">
          <span className="text-sm font-medium text-blue-900">{selectedIds.size} selected</span>

          <div className="flex items-center gap-1.5">
            <select
              value={bulkCategory}
              onChange={e => setBulkCategory(e.target.value)}
              disabled={bulkBusy}
              className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white"
            >
              {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <button
              onClick={applyBulkCategory}
              disabled={bulkBusy}
              className="text-sm px-3 py-1.5 rounded-lg bg-blue-600 text-white disabled:opacity-50"
            >
              Set category
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={bulkAlias}
              onChange={e => setBulkAlias(e.target.value)}
              placeholder="Alias…"
              disabled={bulkBusy}
              className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white w-40"
            />
            <button
              onClick={applyBulkAlias}
              disabled={bulkBusy || !bulkAlias.trim()}
              className="text-sm px-3 py-1.5 rounded-lg bg-blue-600 text-white disabled:opacity-50"
            >
              Set alias
            </button>
          </div>

          <button
            onClick={() => setSelectedIds(new Set())}
            disabled={bulkBusy}
            className="text-sm text-gray-500 hover:text-gray-700 ml-auto"
          >
            Clear selection
          </button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-gray-100 px-1">
        {loading ? (
          <p className="text-center text-gray-400 py-8 text-sm">Searching…</p>
        ) : !searched ? (
          <p className="text-center text-gray-400 py-8 text-sm">Type at least 2 characters to search.</p>
        ) : (
          <TransactionList
            transactions={results}
            onCategoryChange={handleCategoryChange}
            aliases={aliases}
            onAliasChange={handleAliasChange}
            onTransactionAliasChange={handleTransactionAliasChange}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
          />
        )}
      </div>
    </div>
  )
}
