import { FREE_SHIPPING_FROM_VND } from './format'
import type { Cart, CartLine } from './types'

export type GuestLine = Omit<CartLine, 'line_total_vnd' | 'status' | 'is_available'>

/** Logged-out baskets are estimates only. Checkout always prices live inventory. */
export function guestCart(lines: GuestLine[]): Cart {
  let subtotal = 0
  const items = lines.map((line) => {
    const total = Math.round(line.base_price_vnd * line.quantity)
    subtotal += total
    return { ...line, status: 'ACTIVE', is_available: line.available >= line.quantity, line_total_vnd: total }
  })
  const fee = subtotal >= FREE_SHIPPING_FROM_VND || items.length === 0 ? 0 : 20_000
  return { items, subtotal_vnd: subtotal, ship_fee_estimate_vnd: fee, total_estimate_vnd: subtotal + fee, item_count: items.length }
}

/** A basket waiting to reach an account, plus permanent rejections the shopper has not dismissed yet. */
export interface GuestMergeRecord {
  lines: GuestLine[]
  rejected: string[]
}

export const EMPTY_MERGE: GuestMergeRecord = { lines: [], rejected: [] }

function isGuestLine(value: unknown): value is GuestLine {
  if (!value || typeof value !== 'object') return false
  const l = value as Record<string, unknown>
  return (
    typeof l.product_id === 'string' &&
    typeof l.quantity === 'number' && Number.isFinite(l.quantity) && l.quantity > 0 &&
    typeof l.sku === 'string' &&
    typeof l.name === 'string' &&
    typeof l.slug === 'string' &&
    typeof l.unit === 'string' &&
    typeof l.base_price_vnd === 'number' && Number.isFinite(l.base_price_vnd) &&
    typeof l.available === 'number' && Number.isFinite(l.available) &&
    (l.image === null || l.image === undefined || typeof l.image === 'string')
  )
}

/**
 * Parses a stored basket. Corrupt JSON or malformed entries are dropped, never replayed onto
 * an account; duplicate products collapse to one line.
 */
export function parseGuestLines(raw: string | null | undefined): GuestLine[] {
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  return Array.isArray(parsed) ? mergeGuestLines([parsed.filter(isGuestLine)]) : []
}

/** Parses a stored account merge record; anything malformed reads as empty. */
export function parseMergeRecord(raw: string | null | undefined): GuestMergeRecord {
  if (!raw) return EMPTY_MERGE
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return EMPTY_MERGE
  }
  if (!parsed || typeof parsed !== 'object') return EMPTY_MERGE
  const r = parsed as Record<string, unknown>
  const rejected = Array.isArray(r.rejected) ? r.rejected.filter((m): m is string => typeof m === 'string') : []
  const lines = Array.isArray(r.lines) ? mergeGuestLines([r.lines.filter(isGuestLine)]) : []
  return { lines, rejected }
}

/**
 * Combines baskets by product with the largest quantity. Absolute quantities are idempotent:
 * re-running a merge that already landed on the server never doubles a line.
 * The first occurrence keeps its product details and position.
 */
export function mergeGuestLines(lists: readonly (readonly GuestLine[])[]): GuestLine[] {
  const byProduct = new Map<string, GuestLine>()
  for (const list of lists) {
    for (const line of list) {
      const seen = byProduct.get(line.product_id)
      if (!seen) byProduct.set(line.product_id, { ...line })
      else if (line.quantity > seen.quantity) seen.quantity = line.quantity
    }
  }
  return [...byProduct.values()]
}

/**
 * Pending lines the account's server cart does not yet hold at that quantity. Server lines at
 * or above the pending quantity are never lowered: they are simply not sent.
 */
export function unsentLines(pending: readonly GuestLine[], server: Cart): GuestLine[] {
  const held = new Map(server.items.map((item) => [item.product_id, item.quantity]))
  return pending.filter((line) => (held.get(line.product_id) ?? 0) < line.quantity)
}

/**
 * True when the server refused the line for good (unknown/unavailable product, bad unit).
 * Auth, rate-limit, timeout and network failures are retryable and return false.
 */
export function isPermanentCartRejection(status: number, code: string): boolean {
  return status === 404 || status === 422 || (status === 409 && code === 'PRODUCT_UNAVAILABLE')
}
