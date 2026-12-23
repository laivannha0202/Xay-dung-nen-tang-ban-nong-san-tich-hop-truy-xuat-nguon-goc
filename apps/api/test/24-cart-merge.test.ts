import { describe, expect, it } from 'vitest'
import {
  isPermanentCartRejection,
  mergeGuestLines,
  parseGuestLines,
  parseMergeRecord,
  unsentLines,
  type Cart,
  type GuestLine,
} from '@agrimarket/core'

function line(product_id: string, quantity: number, name = `SP ${product_id}`): GuestLine {
  return { product_id, quantity, sku: `SKU-${product_id}`, name, slug: product_id, unit: 'kg', base_price_vnd: 10_000, image: null, available: 100 }
}

// Only the item fields the merge helpers read; the rest of Cart is irrelevant here.
function serverCart(items: Array<[string, number]>): Cart {
  return { items: items.map(([product_id, quantity]) => ({ product_id, quantity })) } as unknown as Cart
}

describe('guest basket storage', () => {
  it('reads corrupt or non-list storage as an empty basket instead of replaying it', () => {
    expect(parseGuestLines('{not json')).toEqual([])
    expect(parseGuestLines('{"product_id":"a"}')).toEqual([])
    expect(parseGuestLines(null)).toEqual([])
  })

  it('drops malformed entries and keeps valid ones', () => {
    const raw = JSON.stringify([line('a', 2), { product_id: 'b', quantity: 0 }, { product_id: 'c' }, 'junk', line('d', 1)])
    expect(parseGuestLines(raw).map((l) => l.product_id)).toEqual(['a', 'd'])
  })

  it('collapses duplicate products to the larger quantity, never their sum', () => {
    const raw = JSON.stringify([line('a', 2), line('a', 5), line('a', 3)])
    expect(parseGuestLines(raw)).toEqual([line('a', 5)])
  })

  it('ignores a merge record whose lines are malformed but keeps its rejected notices', () => {
    const raw = JSON.stringify({ lines: [{ product_id: 'x' }], rejected: ['Cà chua: Sản phẩm đã ngừng bán', 7] })
    expect(parseMergeRecord(raw)).toEqual({ lines: [], rejected: ['Cà chua: Sản phẩm đã ngừng bán'] })
    expect(parseMergeRecord('[]')).toEqual({ lines: [], rejected: [] })
  })
})

describe('merging guest lines into an account', () => {
  it('is idempotent: re-running a merge that already landed changes nothing', () => {
    const pending = [line('a', 2), line('b', 4)]
    const once = mergeGuestLines([pending, [line('a', 2)]])
    const twice = mergeGuestLines([once, pending])
    expect(twice.map((l) => [l.product_id, l.quantity])).toEqual([['a', 2], ['b', 4]])
  })

  it('takes the larger quantity regardless of which list it came from', () => {
    const merged = mergeGuestLines([[line('a', 3)], [line('a', 1)]])
    expect(merged.map((l) => l.quantity)).toEqual([3])
  })

  it('does not mutate its inputs', () => {
    const device = [line('a', 1)]
    mergeGuestLines([device, [line('a', 9)]])
    expect(device[0].quantity).toBe(1)
  })
})

describe('deciding which pending lines still need sending', () => {
  it('never sends a line the server already holds at or above the pending quantity', () => {
    const pending = [line('a', 2), line('b', 3)]
    expect(unsentLines(pending, serverCart([['a', 5], ['b', 3]]))).toEqual([])
  })

  it('sends a line the server holds below the pending quantity, and any line it lacks', () => {
    const pending = [line('a', 4), line('b', 1), line('c', 2)]
    expect(unsentLines(pending, serverCart([['a', 1]])).map((l) => [l.product_id, l.quantity])).toEqual([
      ['a', 4],
      ['b', 1],
      ['c', 2],
    ])
  })

  it('treats an empty server cart as holding nothing', () => {
    expect(unsentLines([line('a', 1)], serverCart([]))).toHaveLength(1)
  })
})

describe('classifying server refusals', () => {
  it('treats 4xx refusals of the line itself as permanent', () => {
    expect(isPermanentCartRejection(404, 'NOT_FOUND')).toBe(true)
    expect(isPermanentCartRejection(409, 'PRODUCT_UNAVAILABLE')).toBe(true)
    expect(isPermanentCartRejection(422, 'INVALID_DATA')).toBe(true)
  })

  it('keeps lines for retry on auth, rate-limit, timeout, server and network failures', () => {
    expect(isPermanentCartRejection(409, 'CONCURRENT_UPDATE')).toBe(false)
    for (const status of [0, 401, 403, 408, 429, 500, 503]) expect(isPermanentCartRejection(status, 'UNKNOWN')).toBe(false)
  })
})
