import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import {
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
  type Product,
} from '@agrimarket/core'
import { api, ApiError } from './api'
import { useAuth } from './auth'
import { storage } from './storage'

interface CartCtx {
  cart: Cart | null
  count: number
  /** Device lines still waiting for this account, and lines the server refused for good. */
  merge: GuestMergeRecord
  /** Message of the last failed sync; waiting lines stay saved and resume on retry. */
  syncError: string | null
  add: (product: Product, quantity: number) => Promise<void>
  setQty: (productId: string, quantity: number) => Promise<void>
  reload: () => Promise<void>
  clear: () => Promise<void>
  retrySync: () => void
  dismissRejected: () => void
}

interface Account {
  owner?: string
  server: Cart | null
  merge: GuestMergeRecord
  syncError: string | null
}

const KEY = 'agri.guest-cart.v1'
const mergeKey = (id: string) => `agri.cart-merge.v1.${id}`
const RETRY_MIN_MS = 15_000
const RETRY_MAX_MS = 300_000
const EMPTY_ACCOUNT: Account = { server: null, merge: EMPTY_MERGE, syncError: null }

const CartState = createContext<CartCtx | null>(null)

// Storage is async, so every read-modify-write runs one at a time; concurrent edits never interleave.
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task)
  queue = run.catch(() => undefined)
  return run
}

async function readMerge(id: string): Promise<GuestMergeRecord> {
  return parseMergeRecord(await storage.get(mergeKey(id)))
}

async function writeMerge(id: string, record: GuestMergeRecord) {
  if (record.lines.length || record.rejected.length) await storage.set(mergeKey(id), JSON.stringify(record))
  else await storage.del(mergeKey(id))
}

function editMerge(id: string, edit: (record: GuestMergeRecord) => GuestMergeRecord): Promise<GuestMergeRecord> {
  return serial(async () => {
    const next = edit(await readMerge(id))
    await writeMerge(id, next)
    return next
  })
}

function writeGuest(lines: GuestLine[]): Promise<void> {
  return serial(() => (lines.length ? storage.set(KEY, JSON.stringify(lines)) : storage.del(KEY)))
}

function readGuest(): Promise<GuestLine[]> {
  return serial(async () => parseGuestLines(await storage.get(KEY)))
}

/**
 * Moves the device basket into this account's record. The record is written first and the guest key
 * dropped after, so a crash between the two can only duplicate lines, which merge by product.
 */
function adoptGuest(id: string): Promise<void> {
  return serial(async () => {
    const raw = await storage.get(KEY)
    if (raw === null) return
    const record = await readMerge(id)
    await writeMerge(id, { ...record, lines: mergeGuestLines([record.lines, parseGuestLines(raw)]) })
    await storage.del(KEY)
  })
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user, booting } = useAuth()
  const id = user?.id
  const [guest, setGuest] = useState<GuestLine[]>([])
  const [account, setAccount] = useState<Account>(EMPTY_ACCOUNT)
  // Account whose record this provider may touch; work started for another account stops.
  const ownerRef = useRef<string | undefined>(undefined)
  // Moves on every user write and account change, so an in-flight sync stops before touching the record again.
  const epoch = useRef(0)
  const guestVersion = useRef(0)
  const running = useRef(false)
  const rerun = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const backoff = useRef(RETRY_MIN_MS)

  const patch = useCallback((owner: string, next: Partial<Account>) => {
    setAccount((a) => (a.owner === owner ? { ...a, ...next } : a))
  }, [])

  const reloadGuest = useCallback(async () => {
    const version = guestVersion.current
    const lines = await readGuest()
    if (version === guestVersion.current) setGuest(lines)
  }, [])

  /**
   * Pushes this account's pending device lines to the server as absolute quantities. A line is sent
   * only when the server holds less; it leaves the record once the server has it or refused it for
   * good. Network and server-side failures keep every unsent line and retry with backoff.
   */
  const sync = useCallback(
    async (owner: string) => {
      if (ownerRef.current !== owner) return
      if (running.current) {
        rerun.current = true
        return
      }
      running.current = true
      const started = epoch.current
      const current = () => started === epoch.current && ownerRef.current === owner
      clearTimeout(timer.current)
      let retry = false
      try {
        await adoptGuest(owner)
        // Pending lines show before the server answers, so a failed fetch still displays them.
        patch(owner, { merge: await readMerge(owner) })
        const latest = await api<Cart>('/me/cart')
        if (!current()) return
        patch(owner, { server: latest })
        const pending = await readMerge(owner)
        const todo = unsentLines(pending.lines, latest)
        const todoIds = new Set(todo.map((line) => line.product_id))
        const covered = new Set(pending.lines.map((l) => l.product_id).filter((p) => !todoIds.has(p)))
        if (covered.size && current()) {
          const next = await editMerge(owner, (r) => ({ ...r, lines: r.lines.filter((l) => !covered.has(l.product_id)) }))
          patch(owner, { merge: next })
        }
        for (const line of todo) {
          if (!current()) return
          let next: Cart
          try {
            next = await api<Cart>(`/me/cart/items/${line.product_id}`, {
              method: 'PUT',
              body: { quantity: line.quantity, merge_customer_id: owner },
            })
          } catch (error) {
            if (!current()) return
            if (!(error instanceof ApiError) || !isPermanentCartRejection(error.status, error.code)) throw error
            const reason = error.message
            const merged = await editMerge(owner, (r) => ({
              lines: r.lines.filter((l) => l.product_id !== line.product_id),
              rejected: [...r.rejected, `${line.name}: ${reason}`],
            }))
            patch(owner, { merge: merged })
            continue
          }
          // A user write landed while this PUT was in flight; it already settled this product.
          if (!current()) return
          const merged = await editMerge(owner, (r) => ({ ...r, lines: r.lines.filter((l) => l.product_id !== line.product_id) }))
          // Every accepted line updates the shown cart, so partial progress survives a later failure.
          patch(owner, { merge: merged, server: next })
        }
        if (current()) patch(owner, { syncError: null })
        backoff.current = RETRY_MIN_MS
      } catch (error) {
        if (!current()) return
        patch(owner, { syncError: error instanceof Error ? error.message : 'Không đồng bộ được giỏ hàng.' })
        retry = true
      } finally {
        running.current = false
        if (rerun.current) {
          rerun.current = false
          // Runs against the owner current now, not the one this sync started with.
          if (ownerRef.current) void sync(ownerRef.current)
        } else if (retry && ownerRef.current === owner) {
          timer.current = setTimeout(() => void sync(owner), backoff.current)
          backoff.current = Math.min(backoff.current * 2, RETRY_MAX_MS)
        }
      }
    },
    [patch],
  )

  useEffect(() => {
    if (booting) return
    ownerRef.current = id
    if (!id) {
      setAccount(EMPTY_ACCOUNT)
      void reloadGuest()
      return
    }
    setAccount({ owner: id, server: null, merge: EMPTY_MERGE, syncError: null })
    void sync(id)
    // Resumes when the app returns to the foreground; lines still waiting go up without a restart.
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync(id)
    })
    return () => {
      foreground.remove()
      ownerRef.current = undefined
      epoch.current++
      clearTimeout(timer.current)
      backoff.current = RETRY_MIN_MS
    }
  }, [booting, id, reloadGuest, sync])

  // Resumes sync only when the write just made left device lines waiting.
  const resume = useCallback(
    async (owner: string) => {
      try {
        if ((await readMerge(owner)).lines.length) await sync(owner)
      } catch (error) {
        patch(owner, { syncError: error instanceof Error ? error.message : 'Không đồng bộ được giỏ hàng.' })
      }
    },
    [patch, sync],
  )

  const persistGuest = useCallback(async (lines: GuestLine[]) => {
    guestVersion.current++
    await writeGuest(lines)
    setGuest(lines)
  }, [])

  const owned = account.owner === id ? account : EMPTY_ACCOUNT
  const cart = useMemo(() => {
    if (!id) return guestCart(guest)
    if (owned.server) return owned.server
    // Server unreachable: the device lines still waiting are shown as an estimate, never hidden.
    return owned.merge.lines.length ? guestCart(owned.merge.lines) : null
  }, [id, guest, owned])

  const setQty = useCallback(
    async (productId: string, quantity: number) => {
      if (!id) {
        const line = guest.find((item) => item.product_id === productId)
        const next = line ? setGuestLineQuantity(guest, line, quantity) : null
        if (!next) throw new Error('Số lượng không hợp lệ hoặc đã hết hàng trong giỏ.')
        await persistGuest(next)
        return
      }
      epoch.current++
      try {
        const updated = await api<Cart>(`/me/cart/items/${productId}`, { method: 'PUT', body: { quantity } })
        // The shopper's own quantity wins over any device line for the same product.
        const merge = await editMerge(id, (r) => ({ ...r, lines: r.lines.filter((l) => l.product_id !== productId) }))
        patch(id, { server: updated, merge })
      } finally {
        void resume(id)
      }
    },
    [guest, id, patch, persistGuest, resume],
  )

  const add = useCallback(
    async (product: Product, amount: number) => {
      const current = (id ? cart : guestCart(guest))?.items.find((i) => i.product_id === product.id)
      if (id) return setQty(product.id, Math.min((current?.quantity ?? 0) + amount, product.available))
      const { sku, name, slug, unit, base_price_vnd, image, available } = product
      const next = setGuestLineQuantity(
        guest,
        { product_id: product.id, quantity: 0, sku, name, slug, unit, base_price_vnd, image, available },
        (current?.quantity ?? 0) + amount,
      )
      if (!next) throw new Error('Số lượng không hợp lệ hoặc đã hết hàng trong giỏ.')
      await persistGuest(next)
    },
    [cart, guest, id, persistGuest, setQty],
  )

  const clear = useCallback(async () => {
    if (!id) return persistGuest([])
    epoch.current++
    try {
      const updated = await api<Cart>('/me/cart', { method: 'DELETE' })
      const merge = await editMerge(id, () => EMPTY_MERGE)
      patch(id, { server: updated, merge })
    } finally {
      void resume(id)
    }
  }, [id, patch, persistGuest, resume])

  const reload = useCallback(async () => {
    if (booting) return
    if (!id) return reloadGuest()
    await sync(id)
  }, [booting, id, reloadGuest, sync])

  const retrySync = useCallback(() => {
    if (id) void sync(id)
  }, [id, sync])

  const dismissRejected = useCallback(() => {
    if (id) void editMerge(id, (r) => ({ ...r, rejected: [] })).then((merge) => patch(id, { merge }))
  }, [id, patch])

  const count = useMemo(() => cart?.items.length ?? 0, [cart])

  const value = useMemo<CartCtx>(
    () => ({
      cart,
      count,
      merge: owned.merge,
      syncError: owned.syncError,
      add,
      setQty,
      reload,
      clear,
      retrySync,
      dismissRejected,
    }),
    [cart, count, owned, add, setQty, reload, clear, retrySync, dismissRejected],
  )

  return <CartState.Provider value={value}>{children}</CartState.Provider>
}

export function useCart(): CartCtx {
  const ctx = useContext(CartState)
  if (!ctx) throw new Error('useCart needs CartProvider')
  return ctx
}
