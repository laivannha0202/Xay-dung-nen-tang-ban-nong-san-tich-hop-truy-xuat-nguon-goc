import { beforeAll, describe, expect, it } from 'vitest'
import { bootstrap, setStock, type Ctx } from './helpers.js'
import { q } from '../src/db.js'
import {
  buildHomeRows,
  resolveHomeRows,
  uniqueById,
  type Category,
  type HomePayload,
  type HomeRowIds,
  type Product,
  type ProductList,
} from '@agrimarket/core'

/**
 * Regression for "Encountered two children with the same key": storefront rows key cards by
 * product id, so a product repeated inside one payload row (or across rows) duplicates the key.
 */
let ctx: Ctx
beforeAll(async () => {
  ctx = await bootstrap()
}, 180000)

async function home(): Promise<HomePayload> {
  const res = await ctx.app.inject({ method: 'GET', url: '/api/v1/home' })
  expect(res.statusCode).toBe(200)
  return res.json() as HomePayload
}

/** Every product id a payload's rows show, in row order. */
function rowIds(rows: HomeRowIds): string[] {
  return [...rows.deals, ...rows.rated, ...rows.aisles.flatMap((a) => a.ids), ...rows.arrivals]
}

function product(id: string, extra: Partial<Product> = {}): Product {
  return {
    id, name: id, slug: id, sku: id, unit: 'kg', base_price_vnd: 1, category_name: null,
    available: 1, in_stock: true, image: null, rating: 0, review_count: 0, has_batch_promo: false,
    ...extra,
  }
}

function category(slug: string): Category {
  return { id: slug, slug, name: slug, product_count: 0, image: null }
}

describe('home payload', () => {
  it('featured and newest do not overlap, and neither repeats itself', async () => {
    const body = await home()
    const featured = new Set(body.featured.map((p) => p.id))
    expect(body.newest.filter((p) => featured.has(p.id))).toEqual([])
    for (const list of [body.featured, body.newest]) expect(uniqueById(list)).toHaveLength(list.length)
  })

  it('rows show each product once and every id resolves to a card', async () => {
    const body = await home()
    const ids = rowIds(body.rows)
    expect(new Set(ids).size).toBe(ids.length)
    const resolved = resolveHomeRows(body)
    expect([...resolved.deals, ...resolved.rated, ...resolved.aisles.flatMap((a) => a.items), ...resolved.arrivals]
      .map((p) => p.id)).toEqual(ids)
  })

  it('catalog carries only shown products that featured and newest lack', async () => {
    const body = await home()
    const carried = new Set([...body.featured, ...body.newest].map((p) => p.id))
    const shown = new Set(rowIds(body.rows))
    expect(body.catalog.some((p) => carried.has(p.id))).toBe(false)
    expect(body.catalog.every((p) => shown.has(p.id))).toBe(true)
    expect(new Set(body.catalog.map((p) => p.id)).size).toBe(body.catalog.length)
    const extra = [...shown].filter((id) => !carried.has(id))
    expect(body.catalog.map((p) => p.id).sort()).toEqual(extra.sort())
  })

  it('takes candidates per category, so one category cannot fill the catalog', async () => {
    const body = await home()
    const perCategory = new Map<string, number>()
    for (const p of body.catalog) perCategory.set(p.category_slug ?? '', (perCategory.get(p.category_slug ?? '') ?? 0) + 1)
    for (const n of perCategory.values()) expect(n).toBeLessThanOrEqual(8)
    for (const aisle of body.rows.aisles) expect(aisle.ids.length).toBeLessThanOrEqual(5)
  })

  it('row cards carry the same availability as the product page', async () => {
    const body = await home()
    const first = resolveHomeRows(body).rated[0] ?? resolveHomeRows(body).arrivals[0]
    expect(first).toBeDefined()
    const detail = (await ctx.app.inject({ method: 'GET', url: `/api/v1/products/${first!.slug}` })).json() as Product
    expect(detail.available).toBe(first!.available)
    expect(detail.in_stock).toBe(first!.in_stock)
  })

  it('stock changes show on the next home load and drop the product from featured', async () => {
    const body = await home()
    const target = body.featured.find((p) => p.in_stock)
    expect(target).toBeDefined()
    const stock = await q<{ warehouse_id: string; batch_id: string; on_hand_qty: number; reserved_qty: number }>(
      `SELECT i.warehouse_id, i.batch_id, i.on_hand_qty, i.reserved_qty
         FROM inventory i JOIN batches b ON b.id = i.batch_id WHERE b.product_id = $1`,
      [target!.id],
    )
    try {
      for (const r of stock) await setStock(r.batch_id, 0)
      const after = await home()
      expect(after.featured.some((p) => p.id === target!.id)).toBe(false)
      expect(rowIds(after.rows)).not.toContain(target!.id)
    } finally {
      for (const r of stock) {
        await q(`UPDATE inventory SET on_hand_qty=$2, reserved_qty=$3 WHERE batch_id=$1 AND warehouse_id=$4`,
          [r.batch_id, r.on_hand_qty, r.reserved_qty, r.warehouse_id])
      }
    }
  })

  it('category counts match /categories', async () => {
    const body = await home()
    const cats = (await ctx.app.inject({ method: 'GET', url: '/api/v1/categories' })).json() as Category[]
    const counts = new Map(cats.map((c) => [c.id, c.product_count]))
    expect(body.categories.length).toBeGreaterThan(0)
    for (const c of body.categories) expect(c.product_count).toBe(counts.get(c.id))
  })

  it('/products totals agree across the stock filter', async () => {
    const total = async (query: string) =>
      ((await ctx.app.inject({ method: 'GET', url: `/api/v1/products?pageSize=1${query}` })).json() as ProductList).total
    const all = await total('')
    const inStock = await total('&in_stock=true')
    const outOfStock = await total('&in_stock=false')
    expect(inStock + outOfStock).toBe(all)
    expect(await total('&category_slug=no-such-category')).toBe(0)
  })
})

describe('buildHomeRows', () => {
  it('a list that repeats an id keeps one copy', () => {
    const a = { id: 'a' }
    const b = { id: 'b' }
    expect(uniqueById([a, b, a, b, a])).toEqual([a, b])
  })

  it('no product appears in two rows even when the catalog repeats featured and newest', () => {
    const featured = [product('f1', { has_batch_promo: true, category_slug: 'trai-cay' }), product('f2', { category_slug: 'rau-cu' })]
    const newest = [product('n1', { has_batch_promo: true, category_slug: 'rau-cu' }), product('n2', { category_slug: 'rau-cu' })]
    const catalog = [...featured, ...newest, product('c1', { category_slug: 'rau-cu' }), product('c2', { category_slug: 'rau-cu' })]
    const rows = buildHomeRows({ featured, newest, catalog, categories: [category('trai-cay'), category('rau-cu')] })
    const shown = rowIds(rows)
    expect(shown).toHaveLength(new Set(shown).size)
  })

  it('keeps featured order for the rated row', () => {
    const featured = ['f3', 'f1', 'f2'].map((id) => product(id))
    const rows = buildHomeRows({ featured, newest: [], catalog: [], categories: [] })
    expect(rows.rated).toEqual(['f3', 'f1', 'f2'])
  })

  it('an aisle needs at least two unshown products; a lone product still reaches arrivals', () => {
    const catalog = [product('c1', { category_slug: 'rau-cu' })]
    const rows = buildHomeRows({ featured: [], newest: [], catalog, categories: [category('rau-cu')] })
    expect(rows.aisles).toEqual([])
    expect(rows.arrivals).toEqual(['c1'])
  })

  it('deals come only from featured and newest, never from catalog-only rows', () => {
    const catalog = [product('c1', { has_batch_promo: true, category_slug: 'trai-cay' })]
    const rows = buildHomeRows({ featured: [], newest: [], catalog, categories: [category('trai-cay')] })
    expect(rows.deals).toEqual([])
  })

  it('empty candidates yield empty rows', () => {
    expect(buildHomeRows({ featured: [], newest: [], catalog: [], categories: [] })).toEqual({
      deals: [], rated: [], aisles: [], arrivals: [],
    })
  })
})

describe('resolveHomeRows', () => {
  it('null payload yields empty rows without throwing', () => {
    expect(resolveHomeRows(null)).toEqual({ deals: [], rated: [], aisles: [], arrivals: [] })
  })

  it('maps ids to the shared product objects and aisles to their category', () => {
    const featured = [product('f1', { has_batch_promo: true, category_slug: 'trai-cay' }), product('f2', { category_slug: 'rau-cu' })]
    const catalog = [product('c1', { category_slug: 'rau-cu' }), product('c2', { category_slug: 'rau-cu' })]
    const categories = [category('trai-cay'), category('rau-cu')]
    const payload: HomePayload = {
      featured, newest: [], catalog, categories, stats: { products: 0, batches: 0 },
      rows: buildHomeRows({ featured, newest: [], catalog, categories }),
    }
    const rows = resolveHomeRows(payload)
    expect(rows.deals.map((p) => p.id)).toEqual(['f1'])
    expect(rows.rated.map((p) => p.id)).toEqual(['f2'])
    expect(rows.aisles).toEqual([{ category: categories[1], items: [catalog[0], catalog[1]] }])
    expect(rows.arrivals).toEqual([])
  })
})
