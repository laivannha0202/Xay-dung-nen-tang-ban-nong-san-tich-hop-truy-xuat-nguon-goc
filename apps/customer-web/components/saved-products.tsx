'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Icon } from '@agrimarket/ui'
import { api } from '@/lib/api'
import { ProductCard } from '@/components/product-card'
import { refreshMemory, useMemory } from '@/lib/memory'
import type { Product } from '@agrimarket/core'

const GRID = 'grid grid-cols-2 gap-x-2.5 gap-y-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5'

interface Loaded {
  key: string
  items: Product[]
}

/**
 * Products the shopper saved (account or this device), re-read from the API so price, stock and
 * "hết hàng" are today's facts, not yesterday's snapshot. Re-fetches whenever the list changes.
 */
export function SavedProducts({ kind, preview = false }: { kind: 'favourites' | 'viewed'; preview?: boolean }) {
  const memory = useMemory()
  const ids = preview ? memory.viewed.slice(0, 4) : memory[kind]
  useEffect(() => {
    if (!preview) void refreshMemory()
  }, [preview])
  const idsKey = ids.join(',')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (idsKey === '') return
    let stale = false
    void api<{ data: Product[] }>(`/products/by-ids?ids=${idsKey}`)
      .then((r) => {
        if (stale) return
        // Keep the shopper's own order: most recent / most wanted first.
        const byId = new Map(r.data.map((p) => [p.id, p]))
        setLoaded({ key: idsKey, items: idsKey.split(',').map((id) => byId.get(id)).filter((p): p is Product => !!p) })
        setFailed(false)
      })
      .catch(() => {
        if (!stale) setFailed(true)
      })
    return () => {
      stale = true
    }
  }, [idsKey, attempt])

  // A failed read is retried when the shopper comes back to the page or the connection returns.
  useEffect(() => {
    if (!failed) return
    const retry = () => setAttempt((n) => n + 1)
    window.addEventListener('focus', retry)
    window.addEventListener('online', retry)
    return () => {
      window.removeEventListener('focus', retry)
      window.removeEventListener('online', retry)
    }
  }, [failed])

  if (ids.length === 0) {
    return (
      <p className="rounded-[var(--radius-panel)] border border-dashed border-ink-200 px-4 py-8 text-center text-sm text-ink-600">
        {kind === 'favourites' ? (
          <>
            Chưa có sản phẩm yêu thích. Bấm <Icon name="heart" className="mx-0.5 inline h-4 w-4" /> trên trang sản phẩm để lưu lại.{' '}
            <Link href="/san-pham" className="font-semibold text-brand-700 underline">Xem sản phẩm</Link>
          </>
        ) : (
          'Chưa có sản phẩm nào. Hãy xem vài sản phẩm để chúng hiện lại ở đây.'
        )}
      </p>
    )
  }

  // Until the current ids are fetched, show what was already loaded for the ids still saved.
  const idSet = new Set(ids)
  const fresh = loaded?.key === idsKey
  const rows = (loaded?.items ?? []).filter((p) => idSet.has(p.id))

  if (!fresh && rows.length === 0) {
    return failed ? (
      <p className="rounded-[var(--radius-panel)] border border-dashed border-ink-200 px-4 py-8 text-center text-sm text-ink-600">
        Chưa tải được sản phẩm. Kiểm tra kết nối rồi{' '}
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="font-semibold text-brand-700 underline">thử lại</button>.
      </p>
    ) : (
      <div className={GRID}>
        {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton aspect-[3/4]" />)}
      </div>
    )
  }

  if (rows.length === 0) {
    return (
      <p className="rounded-[var(--radius-panel)] border border-dashed border-ink-200 px-4 py-8 text-center text-sm text-ink-600">
        Chưa có sản phẩm nào. Hãy xem vài sản phẩm để chúng hiện lại ở đây.
      </p>
    )
  }

  return (
    <div className={GRID}>
      {rows.map((p) => <ProductCard key={p.id} product={p} />)}
    </div>
  )
}

/** Home-page strip: hides itself entirely until the shopper has viewed something. */
export function RecentlyViewedRow() {
  const viewed = useMemory().viewed
  if (viewed.length === 0) return null
  return (
    <section>
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-ink-200 pb-2">
        <h2 className="text-[19px] leading-tight font-bold tracking-tight text-ink-900 sm:text-[21px]">Đã xem gần đây</h2>
        <Link href="/da-xem" className="inline-flex min-h-9 items-center gap-1 text-[13px] font-semibold text-brand-700 hover:underline">
          Xem tất cả <Icon name="chevronRight" className="h-3.5 w-3.5" />
        </Link>
      </div>
      <SavedProducts kind="viewed" preview />
    </section>
  )
}
