import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { RECENTLY_VIEWED_MAX, type ProductMemory as Memory } from '@agrimarket/core'
import { bootstrap, json, type AuthHeaders, type Ctx } from './helpers.js'
import { q } from '../src/db.js'

// Edge cases only: who may read/write a list, unknown products, the caps, and the guest merge.
let ctx: Ctx

beforeAll(async () => {
  ctx = await bootstrap()
}, 180_000)

beforeEach(async () => {
  await q(`DELETE FROM customer_favourites`, [])
  await q(`DELETE FROM customer_recently_viewed`, [])
})

async function productIds(limit: number): Promise<string[]> {
  const rows = await q<{ id: string }>(`SELECT id FROM products ORDER BY slug LIMIT $1`, [limit])
  return rows.map((r) => r.id)
}

async function call(method: 'GET' | 'POST' | 'DELETE', url: string, headers?: AuthHeaders, payload?: Record<string, unknown>) {
  return ctx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers,
    payload,
  })
}

describe('favourites and recently viewed', () => {
  it('does not replay a stale tab’s edits after another account signs in', async () => {
    const [id] = await productIds(1)
    const first = await ctx.customer(1)
    const second = await ctx.customer(2)
    const { id: owner } = (await call('GET', '/me', first)).json()
    expect((await call('POST', `/me/favourites/${id}?owner=${owner}`, second)).statusCode).toBe(403)
    expect((await call('GET', '/me/memory', second)).json().favourites).toEqual([])
  })

  it('refuses anonymous callers and admins', async () => {
    expect((await call('GET', '/me/memory')).statusCode).toBe(401)
    expect((await call('GET', '/me/memory', await ctx.admin())).statusCode).toBe(403)
  })

  it('keeps a re-saved favourite once at the front and drops a removed one', async () => {
    const [p1, p2] = await productIds(2)
    const c1 = await ctx.customer(1)
    await call('POST', `/me/favourites/${p1}`, c1)
    await call('POST', `/me/favourites/${p2}`, c1)
    await call('POST', `/me/favourites/${p1}`, c1)
    expect((await json<Memory>(await call('GET', '/me/memory', c1))).favourites).toEqual([p1, p2])

    const removed = await json<Memory>(await call('DELETE', `/me/favourites/${p2}`, c1))
    expect(removed.favourites).toEqual([p1])
    expect((await json<Memory>(await call('GET', '/me/memory', c1))).favourites).toEqual([p1])
  })

  it('never shows one shopper a list saved by another', async () => {
    const [p1] = await productIds(1)
    expect((await call('POST', `/me/favourites/${p1}`, await ctx.customer(1))).statusCode).toBe(200)
    const c2 = await ctx.customer(2)
    expect((await json<Memory>(await call('GET', '/me/memory', c2))).favourites).not.toContain(p1)
  })

  it('rejects unknown products and malformed ids without writing', async () => {
    const c1 = await ctx.customer(1)
    const ghost = crypto.randomUUID()
    expect((await call('POST', `/me/favourites/${ghost}`, c1)).statusCode).toBe(404)
    expect((await call('POST', `/me/recently-viewed/${ghost}`, c1)).statusCode).toBe(404)
    expect((await call('POST', '/me/favourites/not-a-uuid', c1)).statusCode).toBe(422)
    expect((await json<Memory>(await call('GET', '/me/memory', c1))).favourites).not.toContain(ghost)
  })

  it('merges guest lists once, skipping unknown and duplicate ids', async () => {
    const [p1, p2] = await productIds(2)
    const c2 = await ctx.customer(2)
    const res = await call('POST', '/me/memory/merge', c2, {
      favourites: [p1, crypto.randomUUID(), p1, p2],
      viewed: [p2],
    })
    expect(res.statusCode).toBe(200)
    const mem = (await res.json()) as Memory
    expect(mem.favourites).toEqual([p1, p2])
    expect(mem.viewed).toEqual([p2])
  })

  it('resolves a favourites list longer than the recent-history limit', async () => {
    const ids = await productIds(RECENTLY_VIEWED_MAX + 1)
    const res = await call('GET', `/products/by-ids?ids=${ids.join(',')}`)
    expect(res.statusCode).toBe(200)
    expect(res.json().data.map((p: { id: string }) => p.id).sort()).toEqual(ids.sort())
  })

  it('caps recently viewed at the newest entries', async () => {
    const ids = await productIds(RECENTLY_VIEWED_MAX + 1)
    expect(ids.length).toBeGreaterThan(RECENTLY_VIEWED_MAX)
    const c2 = await ctx.customer(2)
    for (const id of ids) await call('POST', `/me/recently-viewed/${id}`, c2)
    const mem = await json<Memory>(await call('GET', '/me/memory', c2))
    expect(mem.viewed).toHaveLength(RECENTLY_VIEWED_MAX)
    expect(mem.viewed[0]).toBe(ids[ids.length - 1])
    expect(mem.viewed).not.toContain(ids[0])
  })

  it('rejects merge payloads over the caps', async () => {
    const c1 = await ctx.customer(1)
    const tooMany = Array.from({ length: RECENTLY_VIEWED_MAX + 1 }, () => crypto.randomUUID())
    expect((await call('POST', '/me/memory/merge', c1, { viewed: tooMany })).statusCode).toBe(422)
  })
})
