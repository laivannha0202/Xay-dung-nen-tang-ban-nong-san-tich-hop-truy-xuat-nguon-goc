import Link from 'next/link'
import Image from 'next/image'
import { Icon } from '@agrimarket/ui'

/**
 * Storefront hero: one promise, one CTA, produce photo. Desktop keeps the text beside the photo in
 * a 380px band, so the first product row shows on a 900px viewport. Mobile uses the photo as the
 * backdrop under a dark wash with light text, the same look as the app's home banner.
 */
export function HomeHero({ freeShipLabel }: { freeShipLabel: string }) {
  return (
    <section className="relative overflow-hidden rounded-[var(--radius-hero)] bg-ink-900 text-white lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] lg:bg-ink-100 lg:text-ink-900">
      <div className="absolute inset-0 lg:relative lg:col-start-2 lg:row-start-1 lg:min-h-[380px]">
        <Image
          fill
          priority
          sizes="(min-width: 1440px) 680px, (min-width: 1024px) 47vw, 100vw"
          src="/images/banners/hero-produce.jpg"
          alt="Trái cây và rau củ tươi bày trên bàn gỗ sáng màu"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-ink-900/55 lg:hidden" />
      </div>
      <div className="relative flex flex-col justify-center gap-2 p-4 sm:gap-4 sm:px-9 sm:py-10 lg:col-start-1 lg:row-start-1">
        <p className="w-fit rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold text-white ring-1 ring-white/45 lg:bg-white lg:text-brand-700 lg:ring-brand-200">
          {freeShipLabel}
        </p>
        <h1 className="text-[26px] leading-[31px] font-bold tracking-[-0.02em] text-white sm:max-w-[18ch] sm:text-[38px] sm:leading-[1.1] lg:text-[42px] lg:text-ink-900">
          Nông sản tươi, giá tốt mỗi ngày
        </h1>
        <p className="text-[13.5px] leading-5 text-white/90 sm:max-w-[44ch] sm:text-[14.5px] sm:leading-relaxed lg:text-ink-700">
          Trái cây, rau củ và đặc sản Hưng Yên chọn lọc từ nông trại đối tác — giao tận cửa trong tỉnh.
        </p>
        <div className="mt-1 flex flex-wrap gap-2.5">
          <Link href="/san-pham" className="btn btn-lg bg-buy-500 text-ink-900 hover:bg-buy-600">
            Mua ngay <Icon name="chevronRight" className="h-4 w-4" />
          </Link>
          <Link
            href="/danh-muc/dac-san"
            className="btn btn-lg border border-white/50 bg-white/10 text-white hover:bg-white/20 lg:border-ink-300 lg:bg-white lg:text-ink-800 lg:hover:border-ink-400"
          >
            Đặc sản Hưng Yên
          </Link>
        </div>
      </div>
    </section>
  )
}
