import type { Category, HomePayload, HomeRowIds, Product } from './types'

/**
 * Home payloads overlap on purpose (a product can be featured and new), and a React list
 * keyed by id crashes on the repeat. One product, one card: every storefront row uses this.
 */
export function uniqueById<T extends { id: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>()
  return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)))
}

const AISLE_ORDER = ['trai-cay', 'rau-cu', 'nam', 'gao-ngu-coc', 'ngu-coc', 'cac-loai-dau', 'dac-san']

export const CATEGORY_BANNERS = [
  { slug: 'trai-cay', file: 'trai-cay.jpg', title: 'Trái cây tươi mỗi ngày', note: 'Cam sành, nhãn lồng, xoài cát — chọn lô đang bán' },
  { slug: 'rau-cu', file: 'rau-cu.jpg', title: 'Rau củ thu hoạch trong ngày', note: 'Rau ăn lá, củ quả và nấm tươi từ nhà màng' },
  { slug: 'dac-san', file: 'dac-san.jpg', title: 'Đặc sản Hưng Yên', note: 'Mật ong, gạo nếp, tương bần và quà biếu' },
]

/** Candidate products the API ranks; buildHomeRows picks what each row shows from these. */
export type HomeCandidates = Pick<HomePayload, 'featured' | 'newest' | 'catalog' | 'categories'>

/**
 * Decide which product each row shows. A product belongs to one row; single-item aisles are
 * skipped so new arrivals keep them. Runs on the API so the payload carries only shown products.
 */
export function buildHomeRows(data: HomeCandidates): HomeRowIds {
  const shown = new Set<string>()
  function claim(list: Product[], count = 5): string[] {
    const picked: string[] = []
    for (const p of list) {
      if (shown.has(p.id)) continue
      shown.add(p.id)
      picked.push(p.id)
      if (picked.length === count) break
    }
    return picked
  }
  const { categories, featured, newest, catalog } = data
  const deals = claim([...featured, ...newest].filter((p) => p.has_batch_promo), 4)
  const rated = claim(featured)
  const aisles: HomeRowIds['aisles'] = []
  const order = new Set([...AISLE_ORDER, ...categories.map((c) => c.slug)])
  for (const slug of order) {
    if (!categories.some((c) => c.slug === slug)) continue
    const pool = catalog.filter((p) => p.category_slug === slug && !shown.has(p.id))
    if (pool.length >= 2) aisles.push({ slug, ids: claim(pool) })
  }
  return { deals, rated, aisles, arrivals: claim([...newest, ...catalog]) }
}

/** Storefront row shape: product cards and the category each aisle belongs to. */
export interface HomeRows {
  deals: Product[]
  rated: Product[]
  aisles: { category: Category; items: Product[] }[]
  arrivals: Product[]
}

/**
 * Storefront: turn the API's row ids back into product cards. featured, newest and catalog
 * hold each product once, so the lookup is unambiguous.
 */
export function resolveHomeRows(data: HomePayload | null): HomeRows {
  if (!data) return { deals: [], rated: [], aisles: [], arrivals: [] }
  const byId = new Map<string, Product>()
  for (const p of [...data.featured, ...data.newest, ...data.catalog]) byId.set(p.id, p)
  const bySlug = new Map(data.categories.map((c) => [c.slug, c] as const))
  const pick = (ids: string[]) => ids.map((id) => byId.get(id)!)
  const { rows } = data
  return {
    deals: pick(rows.deals),
    rated: pick(rows.rated),
    aisles: rows.aisles.map((a) => ({ category: bySlug.get(a.slug)!, items: pick(a.ids) })),
    arrivals: pick(rows.arrivals),
  }
}
