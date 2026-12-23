'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { filterWards, type Ward } from '@agrimarket/core'
import { api } from '@/lib/api'

let request: Promise<Ward[]> | undefined
function loadWards() {
  return request ??= api<{ data: Ward[] }>('/locations/wards').then((r) => r.data, (error) => {
    request = undefined
    throw error
  })
}

export function useWards(enabled = true) {
  const [wards, setWards] = useState<Ward[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!enabled || wards) return
    let active = true
    setError(null)
    void loadWards().then(
      (items) => { if (active) setWards(items) },
      () => { if (active) setError('Không tải được danh sách xã/phường.') },
    )
    return () => { active = false }
  }, [enabled, wards, attempt])
  return { wards, error, retry: () => setAttempt((n) => n + 1) }
}

/**
 * Searchable ward combobox. The province is fixed (Hưng Yên) so the shopper only
 * types a commune name — no district step exists after the 2025 merger.
 */
export function WardPicker({
  value,
  onChange,
  id = 'ward',
  invalid,
}: {
  value: string
  onChange: (code: string, ward: Ward | null) => void
  id?: string
  invalid?: boolean
}) {
  const { wards, error, retry } = useWards()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  const selected = wards?.find((w) => w.code === value) ?? null
  const options = useMemo(() => {
    if (!wards) return []
    return filterWards(wards, query)
  }, [wards, query])

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  function choose(w: Ward) {
    onChange(w.code, w)
    setQuery('')
    setOpen(false)
  }

  return (
    <div className="relative" ref={box}>
      <label className="label" htmlFor={id}>Xã/Phường (Hưng Yên)</label>
      <input
        id={id}
        className="input"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-invalid={invalid || undefined}
        autoComplete="off"
        placeholder={selected ? selected.name : 'Gõ tên xã/phường, VD: pho hien'}
        value={open ? query : selected?.name ?? ''}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
            setActive((i) => Math.min(i + 1, options.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((i) => Math.max(i - 1, 0))
          } else if (e.key === 'Enter' && open && options[active]) {
            e.preventDefault()
            choose(options[active]!)
          } else if (e.key === 'Escape') setOpen(false)
        }}
      />
      {open && (
        <ul
          id={`${id}-list`}
          role="listbox"
          className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-ink-200 bg-white py-1 shadow-lg"
        >
          {error ? (
            <li className="px-3 py-2 text-sm error-text">{error} <button type="button" onClick={retry}>Thử lại</button></li>
          ) : (
            <li aria-hidden="true" className="sticky top-0 border-b border-ink-100 bg-white px-3 py-1.5 text-[11px] text-ink-500">
              {wards ? `${options.length} xã/phường` : 'Đang tải danh sách…'}
            </li>
          )}
          {wards && options.length === 0 && (
            <li className="px-3 py-2 text-sm text-ink-500">Không có xã/phường khớp “{query}”.</li>
          )}
          {options.map((w, i) => (
            <li key={w.code} role="option" aria-selected={w.code === value}>
              <button
                type="button"
                className={`block w-full px-3 py-2 text-left text-sm ${
                  i === active ? 'bg-brand-50 text-ink-900' : 'text-ink-700 hover:bg-ink-50'
                }`}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(w)}
              >
                {w.name}
                {/* Code is a visual hint only; keep it out of the option's accessible name. */}
                <span aria-hidden="true" className="ml-2 text-xs text-ink-400">{w.code}</span>
                {w.code === value && <span aria-hidden="true" className="ml-2 text-xs text-brand-600">✓</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
