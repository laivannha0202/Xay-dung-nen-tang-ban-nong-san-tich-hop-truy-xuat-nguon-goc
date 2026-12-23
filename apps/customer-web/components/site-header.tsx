'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { BrandLogo, Icon } from '@agrimarket/ui'
import { useCart } from '@/components/cart-provider'
import { DeliveryPicker } from '@/components/delivery-picker'
import { SearchBox } from '@/components/search-box'
import type { SessionUser } from '@/lib/session'

const TABS = [
  { href: '/', label: 'Trang chủ', icon: 'home' },
  { href: '/san-pham', label: 'Danh mục', icon: 'categories' },
  { href: '/gio-hang', label: 'Giỏ hàng', icon: 'cart' },
  { href: '/tai-khoan/don-hang', label: 'Đơn hàng', icon: 'orders' },
  { href: '/tai-khoan', label: 'Tài khoản', icon: 'user' },
] as const

function currentTab(path: string) {
  if (path.startsWith('/tai-khoan/don-hang') || path.startsWith('/dat-hang-thanh-cong')) return 'orders'
  if (path === '/gio-hang' || path === '/thanh-toan') return 'cart'
  if (/^\/(san-pham|danh-muc|uu-dai)(\/|$)/.test(path)) return 'categories'
  if (/^\/(tai-khoan|dang-nhap|dang-ky|doi-mat-khau|yeu-thich|da-xem)(\/|$)/.test(path)) return 'user'
  return path === '/' ? 'home' : null
}

const NAV: Array<{ href: string; label: string }> = [
  { href: '/danh-muc/trai-cay', label: 'Trái cây' },
  { href: '/danh-muc/rau-cu', label: 'Rau củ' },
  { href: '/danh-muc/gao-ngu-coc', label: 'Gạo' },
  { href: '/danh-muc/ngu-coc', label: 'Ngũ cốc' },
  { href: '/danh-muc/dac-san', label: 'Đặc sản Hưng Yên' },
  { href: '/uu-dai', label: 'Ưu đãi' },
]

/** Three jobs of a store header: find something, know where it ships, reach the basket. */
export function SiteHeader({ user }: { user: SessionUser | null }) {
  const { count } = useCart()
  const pathname = usePathname()
  const active = currentTab(pathname)
  const badge = count > 0 && (
    <span className="absolute -top-1.5 -right-2 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-brand-500 px-1 text-[10px] font-bold text-white">
      {count > 9 ? '9+' : count}
    </span>
  )

  return (
    <>
    <header className="sticky top-0 z-40 border-b border-ink-200 bg-white">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-2 px-3 py-2 sm:flex-nowrap sm:gap-4 sm:px-5 sm:py-2.5">
        <Link href="/" className="flex shrink-0 items-center gap-2 py-1" aria-label="AgriMarket — trang chủ">
          <BrandLogo size="md" />
          <span className="text-[17px] leading-none font-bold tracking-tight sm:hidden lg:block lg:text-[19px] lg:text-brand-700">
            AgriMarket
          </span>
        </Link>

        <DeliveryPicker />

        <SearchBox />

        <nav className="ml-auto flex shrink-0 items-center gap-0.5" aria-label="Tài khoản và giỏ hàng">
          <Link href="/tim-kiem" className="grid size-11 place-items-center lg:hidden" aria-label="Quét mã QR truy xuất">
            <Icon name="qr" className="size-5" />
          </Link>
          <Link href={user ? '/tai-khoan' : '/dang-nhap'} className="hidden items-start rounded-lg px-2 py-1.5 leading-tight hover:bg-ink-100 sm:flex sm:flex-col">
            <span className="text-[11px] text-ink-500">Xin chào, {user?.name?.split(' ').at(-1) ?? 'khách'}</span>
            <span className="text-[13px] font-semibold text-ink-900">Tài khoản</span>
          </Link>
          <Link href="/tai-khoan/don-hang" className="hidden items-start rounded-lg px-2 py-1.5 leading-tight hover:bg-ink-100 md:flex md:flex-col">
            <span className="text-[11px] text-ink-500">Theo dõi</span>
            <span className="text-[13px] font-semibold text-ink-900">Đơn hàng</span>
          </Link>
          <Link
            href="/gio-hang"
            className="relative flex items-center gap-1.5 rounded-lg px-2 py-1.5 hover:bg-ink-100"
            aria-label={`Giỏ hàng, ${count} sản phẩm`}
          >
            <span className="relative">
              <Icon name="cart" className="h-6 w-6 text-ink-900" />
              {badge}
            </span>
            <span className="hidden text-[13px] font-semibold text-ink-900 sm:block">Giỏ</span>
          </Link>
        </nav>
      </div>

      <div className="hidden border-t border-ink-200 bg-ink-100/70 sm:block">
        <div className="mx-auto flex max-w-[1440px] items-center gap-0.5 overflow-x-auto px-3 sm:px-5">
          <Link
            href="/san-pham"
            className="flex shrink-0 items-center gap-1.5 py-2 pr-2 text-[13px] font-semibold text-ink-900 hover:text-brand-700"
          >
            <Icon name="menu" className="h-4 w-4" /> Danh mục
          </Link>
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={pathname === n.href ? 'page' : undefined}
              className={`shrink-0 rounded-md px-2.5 py-2 text-[13px] whitespace-nowrap hover:text-brand-700 ${
                pathname === n.href ? 'font-semibold text-brand-700' : 'text-ink-700'
              }`}
            >
              {n.label}
            </Link>
          ))}
          <Link
            href="/san-pham?sort=newest"
            className="shrink-0 rounded-md px-2.5 py-2 text-[13px] font-semibold whitespace-nowrap text-sand-700 hover:text-sand-700/80"
          >
            Hàng mới về
          </Link>
          <Link
            href="/tim-kiem"
            className="ml-auto hidden shrink-0 items-center gap-1 px-2.5 py-2 text-[12.5px] whitespace-nowrap text-ink-600 hover:text-brand-700 lg:flex"
          >
            <Icon name="qr" className="h-3.5 w-3.5" /> Tra cứu nguồn gốc
          </Link>
        </div>
      </div>

    </header>
    <nav aria-label="Điều hướng chính" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-ink-200 bg-white pb-[env(safe-area-inset-bottom)] sm:hidden">
      {TABS.map(({ href, label, icon }) => (
        <Link key={href} href={href} aria-current={active === icon ? 'page' : undefined}
          className={`flex h-[60px] flex-col items-center justify-center gap-1 text-[11px] ${active === icon ? 'font-bold text-brand-600' : 'text-ink-600'}`}>
          <span className="relative">
            <Icon name={icon} className="size-5" />
            {icon === 'cart' && badge}
          </span>
          {label}
        </Link>
      ))}
    </nav>
    </>
  )
}
