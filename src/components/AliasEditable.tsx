'use client'

import { useState } from 'react'
import { Pencil } from 'lucide-react'

interface Props {
  recurringKey: string
  cardHolder: string
  rawDescription: string
  alias: string | null
  onSaved: (alias: string | null) => void
  variant?: 'row' | 'compact'
  // 'payee' (default) sets the alias for every transaction from this payee
  // (src/lib/recurringKey.ts grouping). 'transaction' sets it for just this
  // one row — needed when an identical bank description can mean a different
  // real-world purchase each time (e.g. "I SHOP HTTPS://ISHOP").
  target?: { mode: 'payee' } | { mode: 'transaction'; transactionId: string }
}

export function AliasEditable({ recurringKey, cardHolder, rawDescription, alias, onSaved, variant = 'row', target = { mode: 'payee' } }: Props) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(alias ?? '')
  const [saving, setSaving] = useState(false)

  if (!recurringKey) {
    return variant === 'compact'
      ? <span className="truncate">{rawDescription}</span>
      : <p className="text-sm font-medium text-gray-900 break-words">{rawDescription}</p>
  }

  async function save(nextAlias: string) {
    setSaving(true)
    const res = target.mode === 'transaction'
      ? await fetch('/api/transactions', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: target.transactionId, alias: nextAlias }),
        })
      : await fetch('/api/aliases', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ recurringKey, cardHolder, alias: nextAlias }),
        })
    setSaving(false)
    if (res.ok) {
      onSaved(nextAlias.trim() || null)
      setEditing(false)
    }
  }

  if (editing) {
    return (
      <input
        autoFocus
        value={value}
        disabled={saving}
        placeholder={rawDescription}
        onChange={e => setValue(e.target.value)}
        onBlur={() => save(value)}
        onKeyDown={e => {
          if (e.key === 'Enter') save(value)
          if (e.key === 'Escape') { setValue(alias ?? ''); setEditing(false) }
        }}
        className="w-full text-sm border border-blue-300 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-blue-400"
      />
    )
  }

  if (variant === 'compact') {
    return (
      <span className="group flex w-full min-w-0 items-center gap-1">
        <span className="min-w-0 flex-1 truncate" title={rawDescription}>{alias ?? rawDescription}</span>
        <button
          onClick={() => { setValue(alias ?? ''); setEditing(true) }}
          className="opacity-0 group-hover:opacity-100 shrink-0 text-gray-400 hover:text-gray-600"
          title="Edit alias"
        >
          <Pencil className="size-3" />
        </button>
      </span>
    )
  }

  return (
    <div className="group/alias">
      {alias ? (
        <>
          <p className="text-sm font-medium text-gray-900 break-words">
            {alias}
            <button
              onClick={() => { setValue(alias ?? ''); setEditing(true) }}
              className="ml-1.5 opacity-0 group-hover/alias:opacity-100 text-gray-400 hover:text-gray-600 align-middle"
              title="Edit alias"
            >
              <Pencil className="size-3 inline" />
            </button>
          </p>
          <p className="text-xs text-gray-400 break-words">{rawDescription}</p>
        </>
      ) : (
        <p className="text-sm font-medium text-gray-900 break-words">
          {rawDescription}
          <button
            onClick={() => { setValue(''); setEditing(true) }}
            className="ml-1.5 opacity-0 group-hover/alias:opacity-100 text-gray-400 hover:text-gray-600 align-middle"
            title="Add alias"
          >
            <Pencil className="size-3 inline" />
          </button>
        </p>
      )}
    </div>
  )
}
