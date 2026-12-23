import Link from 'next/link'
import { serverFetch } from '@/lib/api'
import { vnd } from '@/lib/format'
import { resolveHomeRows, type Category, type HomePayload } from '@agrimarket/core'
import { DeliveryPicker } from '@/components/delivery-picker'
import { EmptyState, Icon } from '@agrimarket/ui'
import { ProductCard } from '@/components/product-card'
import { CategoryTile } from '@/components/category-tile'
import { HomeHero } from '@/components/home-hero'
import { PromoBanners } from '@/components/promo-banners'
import { RecentlyViewedRow } from '@/components/saved-products'
import { RecallAlerts } from '@/components/recall-alerts'

// The catalog is supplied by the API at runtime, which may be offline during a build.
export const dynamic = 'force-dynamic'

interface ServiceArea {
  province: { name: string }
  free_ship_threshold_vnd: number
}


const GRID = 'grid grid-cols-2 gap-x-2.5 gap-y-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'

function SeeAll({ href }: { href: string }) {
  return (
    <Link href={href} className="inline-flex min-h-9 items-center gap-1 text-[13px] font-semibold text-brand-700 hover:underline">
      Xem tất cả <Icon name="chevronRight" className="h-3.5 w-3.5" />
    </Link>
  )
}

function Row({ title, hint, href, children }: { title: string; hint?: string; href: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-ink-200 pb-2">
        <h2 className="text-[19px] leading-tight font-bold tracking-tight text-ink-900 sm:text-[21px]">
          {title}
          {hint && <span className="ml-2 text-[12.5px] font-medium text-ink-500">{hint}</span>}
        </h2>
        <SeeAll href={href} />
      </div>
      {children}
    </section>
  )
}

export default async function HomePage() {
  const [data, area] = await Promise.all([
    serverFetch<HomePayload>('/home'),
    serverFetch<ServiceArea>('/locations/service-area', undefined, 300),
  ])
  const categories: Category[] = data?.categories ?? []
  if (!data || categories.length === 0) {
    return <EmptyState title="Chưa có sản phẩm" hint="Cửa hàng đang cập nhật danh mục." icon="products" />
  }

  const { deals, rated: featured, aisles, arrivals: newest } = resolveHomeRows(data)
  const freeShip = area?.free_ship_threshold_vnd ?? 500_000

  return (
    <div className="-mt-3 space-y-4 sm:mt-0 sm:space-y-10">
      <RecallAlerts />
      <div className="flex items-center justify-between gap-2 text-[13px] text-ink-700 md:hidden">
        <DeliveryPicker compact />
        <Link href="/tim-kiem" className="inline-flex min-h-9 items-center font-semibold text-brand-700 hover:underline">
          <Icon name="qr" className="mr-1 size-4" /> Quét tem QR
        </Link>
      </div>
      <HomeHero freeShipLabel={`Miễn phí giao đơn từ ${vnd(freeShip)} · ${area?.province.name ?? 'Hưng Yên'}`} />

      <section aria-label="Danh mục sản phẩm" className="rounded-[var(--radius-card)] bg-ink-100 px-2 py-3 sm:px-4">
        {/* Columns follow the real category count, so four departments fill the bar instead of half of it. */}
        <div className="grid grid-cols-4 gap-1 sm:grid-cols-[repeat(auto-fit,minmax(130px,1fr))]">
          {categories.slice(0, 8).map((c) => (
            <CategoryTile key={c.id} href={`/danh-muc/${c.slug}`} name={c.name} image={c.image} count={c.product_count} />
          ))}
        </div>
      </section>
      <PromoBanners categories={categories} />

      <RecentlyViewedRow />

      {deals.length > 0 && (
        <section id="uu-dai" className="scroll-mt-32 overflow-hidden rounded-[var(--radius-panel)] bg-sand-50 ring-1 ring-sand-200">
          <div className="flex flex-wrap items-center gap-3 border-b border-sand-200 px-4 py-3">
            <p className="text-[17px] font-bold tracking-tight text-sand-700">
              <Icon name="promotion" className="mr-1.5 inline h-4.5 w-4.5" /> Ưu đãi hôm nay
            </p>
            <p className="text-[12.5px] text-ink-700">Giá tốt cho lô sắp hết hạn dùng — số lượng có hạn.</p>
            <Link href="/san-pham?con-hang=true&sort=price_asc" className="ml-auto text-[13px] font-semibold text-sand-700 hover:underline">
              Xem thêm ưu đãi
            </Link>
          </div>
          <div className={`${GRID} px-2 py-3`}>
            {deals.map((p) => <ProductCard key={p.id} product={p} />)}
          </div>
        </section>
      )}

      {featured.length > 0 && (
        <Row title="Khách đánh giá cao" hint="Theo điểm đánh giá thật" href="/san-pham?sort=rating">
          <div className={GRID}>{featured.map((p) => <ProductCard key={p.id} product={p} />)}</div>
        </Row>
      )}

      {aisles.map((a) => (
        <Row key={a.category.id} title={a.category.name} href={`/danh-muc/${a.category.slug}`}>
          <div className={GRID}>{a.items.map((p) => <ProductCard key={p.id} product={p} />)}</div>
        </Row>
      ))}

      {newest.length > 0 && (
        <Row title="Mới về cửa hàng" href="/san-pham?sort=newest">
          <div className={GRID}>{newest.map((p) => <ProductCard key={p.id} product={p} />)}</div>
        </Row>
      )}
    </div>
  )
}
