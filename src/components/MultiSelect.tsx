'use client'

import { useState, useRef, useEffect } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ESSENTIAL_CATEGORIES } from '@/lib/categories'

interface MultiSelectProps {
  label: string
  options: string[]
  selected: Set<string>
  onChange: (next: Set<string>) => void
  className?: string
}

export function MultiSelect({ label, options, selected, onChange, className }: MultiSelectProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [open])

  const toggle = (opt: string) => {
    const next = new Set(selected)
    if (next.has(opt)) next.delete(opt)
    else next.add(opt)
    onChange(next)
  }

  const summary =
    selected.size === 0
      ? 'None'
      : selected.size === options.length
      ? label
      : selected.size === 1
      ? Array.from(selected)[0]
      : `${selected.size} selected`

  return (
    <div className={cn('relative', className)} ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white flex items-center gap-1.5 text-gray-700"
      >
        <span className="max-w-[140px] truncate">{summary}</span>
        <ChevronDown className="size-3.5 text-gray-400" />
      </button>
      {open && (
        <div className="absolute z-20 mt-1 w-56 max-h-72 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg p-1.5">
          <div className="flex flex-wrap gap-x-2 gap-y-1 px-2 py-1 text-xs text-blue-600">
            <button type="button" onClick={() => onChange(new Set(options))}>All</button>
            <button type="button" onClick={() => onChange(new Set())}>None</button>
            <button type="button" onClick={() => onChange(new Set(options.filter(o => ESSENTIAL_CATEGORIES.has(o))))}>Essential</button>
            <button type="button" onClick={() => onChange(new Set(options.filter(o => !ESSENTIAL_CATEGORIES.has(o))))}>Non-essential</button>
          </div>
          {options.map(opt => (
            <label
              key={opt}
              className="flex items-center gap-2 px-2 py-1.5 text-sm text-gray-700 rounded hover:bg-gray-50 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={selected.has(opt)}
                onChange={() => toggle(opt)}
                className="rounded border-gray-300"
              />
              {opt}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}
