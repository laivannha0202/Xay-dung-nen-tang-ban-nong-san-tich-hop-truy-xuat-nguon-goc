import type { MetadataRoute } from 'next'
import { serverFetch } from '@/lib/api'
import { POLICY_SLUGS } from '@/lib/policies'

const SITE = process.env.NEXT_PUBLIC_WEB_URL ?? 'http://localhost:3000'
export const dynamic = 'force-dynamic'

type ProductPage = { data: Array<{ slug: string; created_at?: string }>; total: number }

async function publishedProducts() {
  const products = new Map<string, ProductPage['data'][number]>()
  const pageSize = 100
  for (let page = 1; ; page++) {
    const list = await serverFetch<ProductPage>(`/products?page=${page}&pageSize=${pageSize}`)
    if (!list) throw new Error('Product catalogue unavailable')
    for (const product of list.data) products.set(product.slug, product)
    if (list.data.length === 0 || page * pageSize >= list.total) break
  }
  return [...products.values()]
}

/** Static routes plus every published product and active category; no admin/auth routes. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [categories, products] = await Promise.all([
    serverFetch<Array<{ slug: string }>>('/categories'),
    publishedProducts(),
  ])
  const now = new Date()
  return [
    { url: SITE, lastModified: now, priority: 1 },
    { url: `${SITE}/san-pham`, lastModified: now, priority: 0.9 },
    { url: `${SITE}/tim-kiem`, lastModified: now, priority: 0.5 },
    ...POLICY_SLUGS.map((s) => ({ url: `${SITE}/chinh-sach/${s}`, lastModified: now, priority: 0.3 })),
    ...(categories ?? []).map((c) => ({ url: `${SITE}/danh-muc/${c.slug}`, lastModified: now, priority: 0.8 })),
    ...products.map((p) => ({
      url: `${SITE}/san-pham/${p.slug}`,
      lastModified: p.created_at ? new Date(p.created_at) : now,
      priority: 0.7,
    })),
  ]
}
