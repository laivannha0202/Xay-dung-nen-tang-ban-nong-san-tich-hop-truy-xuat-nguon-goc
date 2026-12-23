'use client'

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { bindMemory } from '@/lib/memory'
import {
  ApiFailure,
  EMPTY_MERGE,
  guestCart,
  isPermanentCartRejection,
  mergeGuestLines,
  parseGuestLines,
  parseMergeRecord,
  setGuestLineQuantity,
  unsentLines,
  type Cart,
  type GuestLine,
  type GuestMergeRecord,
} from '@agrimarket/core'

interface CartState {
  cart: Cart | null
  count: number
  loading: boolean
  authed: boolean
  customerId: string | null
  /** Device lines still waiting for this account, and lines the server refused for good. */
  merge: GuestMergeRecord
  /** Message of the last failed sync; waiting lines stay saved and resume on reconnect. */
  syncError: string | null
  refresh: () => Promise<void>
  setQuantity: (productId: string, quantity: number) => Promise<void>
  addGuest: (line: GuestLine, quantity: number) => Promise<void>
  clear: () => Promise<void>
  retrySync: () => void
  dismissRejected: () => void
}

// A refused quantity (non-positive, fractional for a countable unit, or no stock left) is reported, not saved.
function guestLinesOrThrow(next: GuestLine[] | null): GuestLine[] {
  if (!next) throw new Error('Số lượng không hợp lệ hoặc đã hết hàng trong giỏ.')
  return next
}

const GUEST_KEY = 'agri.guest-cart.v1'
const mergeKey = (customerId: string) => `agri.cart-merge.v1.${customerId}`
const RETRY_MIN_MS = 15_000
const RETRY_MAX_MS = 300_000

const CartCtx = createContext<CartState | null>(null)

function readKey(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeKey(key: string, value: string | null) {
  if (value === null) window.localStorage.removeItem(key)
  else window.localStorage.setItem(key, value)
}

function readGuest(): GuestLine[] {
  return parseGuestLines(readKey(GUEST_KEY))
}

function writeGuest(lines: GuestLine[]) {
  writeKey(GUEST_KEY, lines.length ? JSON.stringify(lines) : null)
}

function readMerge(customerId: string): GuestMergeRecord {
  return parseMergeRecord(readKey(mergeKey(customerId)))
}

function writeMerge(customerId: string, record: GuestMergeRecord) {
  writeKey(mergeKey(customerId), record.lines.length || record.rejected.length ? JSON.stringify(record) : null)
}

/** One synchronous read-modify-write, so concurrent edits from this tab never interleave. */
function editMerge(customerId: string, edit: (record: GuestMergeRecord) => GuestMergeRecord): GuestMergeRecord {
  const next = edit(readMerge(customerId))
  writeMerge(customerId, next)
  return next
}

/**
 * Moves the device basket into this account's record. The record is written first and the guest
 * key dropped after, so a crash between the two can only duplicate lines, which merge by product.
 */
function adoptGuestBasket(customerId: string) {
  const raw = readKey(GUEST_KEY)
  if (raw === null) return
  const record = readMerge(customerId)
  writeMerge(customerId, { ...record, lines: mergeGuestLines([record.lines, parseGuestLines(raw)]) })
  writeKey(GUEST_KEY, null)
}

export function CartProvider({ customerId, children }: { customerId: string | null; children: React.ReactNode }) {
  const authed = Boolean(customerId)
  const [server, setServer] = useState<Cart | null>(null)
  const [guest, setGuest] = useState<GuestLine[]>([])
  const [loading, setLoading] = useState(false)
  const [merge, setMerge] = useState<GuestMergeRecord>(EMPTY_MERGE)
  const [syncError, setSyncError] = useState<string | null>(null)
  // Account whose record this provider may touch; work started for another account stops.
  const owner = useRef<string | null>(null)
  // Moves on every user write and account change, so an in-flight sync stops before touching the record again.
  const epoch = useRef(0)
  const running = useRef(false)
  const rerun = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const backoff = useRef(RETRY_MIN_MS)

  const refresh = useCallback(async () => {
    if (!customerId) {
      setServer(null)
      return
    }
    setLoading(true)
    try {
      setServer(await api<Cart>('/me/cart'))
    } catch {
      setServer(null)
    } finally {
      setLoading(false)
    }
  }, [customerId])

  /**
   * Pushes this account's pending device lines to the server as absolute quantities. A line is sent
   * only when the server holds less; it leaves the record once the server has it or refused it for
   * good. Network and server-side failures keep every unsent line and retry with backoff.
   */
  const sync = useCallback(async (id: string) => {
    if (owner.current !== id) return
    if (running.current) {
      rerun.current = true
      return
    }
    running.current = true
    const started = epoch.current
    const current = () => started === epoch.current && owner.current === id
    clearTimeout(timer.current)
    setLoading(true)
    let retry = false
    try {
      adoptGuestBasket(id)
      // Pending lines show before the server answers, so a failed fetch still displays them.
      setMerge(readMerge(id))
      const latest = await api<Cart>('/me/cart')
      if (!current()) return
      setServer(latest)
      const pending = readMerge(id)
      const todo = unsentLines(pending.lines, latest)
      const todoIds = new Set(todo.map((line) => line.product_id))
      editMerge(id, (r) => ({ ...r, lines: r.lines.filter((l) => todoIds.has(l.product_id)) }))
      for (const line of todo) {
        if (!current()) return
        let next: Cart
        try {
          next = await api<Cart>(`/me/cart/items/${line.product_id}`, {
            method: 'PUT',
            body: JSON.stringify({ quantity: line.quantity, merge_customer_id: id }),
          })
        } catch (error) {
          if (!current()) return
          if (!(error instanceof ApiFailure) || !isPermanentCartRejection(error.status, error.payload.code)) throw error
          const reason = error.message
          editMerge(id, (r) => ({
            lines: r.lines.filter((l) => l.product_id !== line.product_id),
            rejected: [...r.rejected, `${line.name}: ${reason}`],
          }))
          continue
        }
        // A user write landed while this PUT was in flight; it already settled this product.
        if (!current()) return
        editMerge(id, (r) => ({ ...r, lines: r.lines.filter((l) => l.product_id !== line.product_id) }))
        // Every accepted line updates the shown cart, so partial progress survives a later failure.
        setServer(next)
      }
      if (current()) {
        setSyncError(null)
        backoff.current = RETRY_MIN_MS
      }
    } catch (error) {
      if (!current()) return
      setSyncError(error instanceof Error ? error.message : 'Không đồng bộ được giỏ hàng.')
      retry = true
    } finally {
      running.current = false
      if (owner.current === id) {
        setMerge(readMerge(id))
        setLoading(false)
      }
      if (rerun.current) {
        rerun.current = false
        // Runs against the owner current now, not the one this sync started with.
        if (owner.current) void sync(owner.current)
      } else if (retry && owner.current === id) {
        timer.current = setTimeout(() => void sync(id), backoff.current)
        backoff.current = Math.min(backoff.current * 2, RETRY_MAX_MS)
      }
    }
  }, [])

  // CUS-05-04: a guest cart lives in the browser until the shopper logs in.
  useEffect(() => {
    if (!customerId) {
      owner.current = null
      setGuest(readGuest())
      setServer(null)
      setMerge(EMPTY_MERGE)
      return
    }
    owner.current = customerId
    void sync(customerId)
    const resume = () => void sync(customerId)
    window.addEventListener('online', resume)
    return () => {
      window.removeEventListener('online', resume)
      owner.current = null
      epoch.current++
      clearTimeout(timer.current)
      backoff.current = RETRY_MIN_MS
    }
  }, [customerId, sync])

  // Favourites and recently viewed follow the same account as the cart: the layout remounts
  // this provider on login/logout, and the memory store merges the device's guest lists on login.
  useLayoutEffect(() => {
    void bindMemory(customerId)
  }, [customerId])

  const persist = useCallback((next: GuestLine[]) => {
    setGuest(next)
    writeGuest(next)
  }, [])

  const setQuantity = useCallback(
    async (productId: string, quantity: number) => {
      if (!customerId) {
        const line = guest.find((l) => l.product_id === productId)
        if (!line) return
        persist(guestLinesOrThrow(setGuestLineQuantity(guest, line, quantity)))
        return
      }
      epoch.current++
      try {
        const updated = await api<Cart>(`/me/cart/items/${productId}`, { method: 'PUT', body: JSON.stringify({ quantity }) })
        setServer(updated)
        // The shopper's own quantity wins over any device line for the same product.
        setMerge(editMerge(customerId, (r) => ({ ...r, lines: r.lines.filter((l) => l.product_id !== productId) })))
      } finally {
        // The write above stopped any running sync; resume it for the lines still waiting.
        if (readMerge(customerId).lines.length) void sync(customerId)
      }
    },
    [customerId, guest, persist, sync],
  )

  // `quantity` is what the shopper adds; the line is capped to stock including what it already holds.
  const addGuest = useCallback(
    async (line: GuestLine, quantity: number) => {
      const held = guest.find((l) => l.product_id === line.product_id)?.quantity ?? 0
      persist(guestLinesOrThrow(setGuestLineQuantity(guest, line, held + quantity)))
    },
    [guest, persist],
  )

  const clear = useCallback(async () => {
    if (!customerId) {
      persist([])
      return
    }
    epoch.current++
    try {
      const updated = await api<Cart>('/me/cart', { method: 'DELETE' })
      setServer(updated)
      setMerge(editMerge(customerId, () => EMPTY_MERGE))
    } finally {
      if (readMerge(customerId).lines.length) void sync(customerId)
    }
  }, [customerId, persist, sync])

  const retrySync = useCallback(() => {
    if (customerId) void sync(customerId)
  }, [customerId, sync])

  const dismissRejected = useCallback(() => {
    if (customerId) setMerge(editMerge(customerId, (r) => ({ ...r, rejected: [] })))
  }, [customerId])

  const cart = useMemo(() => {
    if (!authed) return guestCart(guest)
    if (server) return server
    // Server unreachable: the device lines still waiting are shown as an estimate, never hidden.
    return merge.lines.length ? guestCart(merge.lines) : null
  }, [authed, server, guest, merge])

  const count = useMemo(() => cart?.items.length ?? 0, [cart])

  const value = useMemo(
    () => ({
      cart,
      count,
      loading,
      authed,
      customerId,
      merge,
      syncError,
      refresh,
      setQuantity,
      addGuest,
      clear,
      retrySync,
      dismissRejected,
    }),
    [cart, count, loading, authed, customerId, merge, syncError, refresh, setQuantity, addGuest, clear, retrySync, dismissRejected],
  )
  return <CartCtx.Provider value={value}>{children}</CartCtx.Provider>
}

export function useCart(): CartState {
  const ctx = useContext(CartCtx)
  if (!ctx) throw new Error('useCart needs CartProvider')
  return ctx
}
