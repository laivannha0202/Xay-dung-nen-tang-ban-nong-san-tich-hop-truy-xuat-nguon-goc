import Link from 'next/link'
import { authCookie, currentCustomer } from '@/lib/session'
import { serverFetch } from '@/lib/api'
import { Icon, type IconName } from '@agrimarket/ui'
import { AccountLogout } from '@/components/account-nav'

export const metadata = { title: 'Tài khoản của tôi' }

type Card = { href: string; title: string; hint: string; icon: IconName }

const CARDS: Card[] = [
  { href: '/tim-kiem', title: 'Quét mã QR truy xuất', hint: 'Quét tem trên bao bì để xem nguồn gốc', icon: 'qr' },
  { href: '/tai-khoan/don-hang', title: 'Đơn hàng của tôi', hint: 'Theo dõi đơn và trạng thái giao', icon: 'orders' },
  { href: '/yeu-thich', title: 'Sản phẩm yêu thích', hint: 'Lưu theo tài khoản — xem giá và tồn kho mới nhất', icon: 'heart' },
  { href: '/da-xem', title: 'Đã xem gần đây', hint: 'Theo tài khoản · mới nhất trước', icon: 'clock' },
  { href: '/tai-khoan/dia-chi', title: 'Địa chỉ giao hàng', hint: 'Thêm, sửa, xóa và chọn địa chỉ mặc định', icon: 'pin' },
  { href: '/tai-khoan/ho-so', title: 'Hồ sơ cá nhân', hint: 'Cập nhật họ tên và số điện thoại', icon: 'user' },
  { href: '/tai-khoan/bao-mat', title: 'Đăng nhập & bảo mật', hint: 'Đổi mật khẩu, đăng xuất thiết bị', icon: 'shield' },
  { href: '/tai-khoan/voucher', title: 'Ví voucher', hint: 'Mã giảm giá đã lưu — dùng ngay khi thanh toán', icon: 'promotion' },
  { href: '/tai-khoan/danh-gia', title: 'Đánh giá của tôi', hint: 'Đánh giá đã gửi', icon: 'review' },
  { href: '/tai-khoan/khieu-nai', title: 'Khiếu nại & hỗ trợ', hint: 'Theo dõi phản hồi và trạng thái xử lý', icon: 'complaint' },
]

/** First letter of the first and last name word — no avatar upload to store. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  return ((words[0]?.[0] ?? '') + (words.length > 1 ? words.at(-1)![0] : '')).toUpperCase() || '?'
}

export default async function AccountPage() {
  const user = await currentCustomer()
  if (!user) return null
  const display = user.name ?? user.email
  const cookie = await authCookie()

  // Counts come from the same endpoints the lists use, so the tiles never drift from the screens.
  // A failed count shows '—' rather than failing the whole overview.
  const [orders, reviews, complaints] = await Promise.all([
    serverFetch<{ data: unknown[]; total?: number }>('/me/orders', cookie).catch(() => null),
    serverFetch<unknown[]>('/me/reviews', cookie).catch(() => null),
    serverFetch<unknown[]>('/me/complaints', cookie).catch(() => null),
  ])
  const KPIS = [
    { label: 'Đơn hàng', href: '/tai-khoan/don-hang', count: orders ? (orders.total ?? orders.data.length) : null },
    { label: 'Đánh giá', href: '/tai-khoan/danh-gia', count: reviews?.length ?? null },
    { label: 'Khiếu nại', href: '/tai-khoan/khieu-nai', count: complaints?.length ?? null },
  ]

  return (
    <div className="space-y-5">
      <section className="card-pad flex items-center gap-4 py-5 sm:gap-5">
        <span
          aria-hidden="true"
          className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-brand-50 text-lg font-bold text-brand-700 ring-1 ring-brand-100 sm:h-16 sm:w-16 sm:text-[22px]"
        >
          {initials(display)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="hidden text-xs font-semibold tracking-wide text-brand-700 uppercase sm:block">Tài khoản của tôi</p>
          <h1 className="mt-0.5 truncate text-xl font-bold text-ink-900 sm:text-2xl">{display}</h1>
          <p className="truncate text-sm text-ink-600">{user.email}</p>
        </div>
        <Link
          href="/tai-khoan/ho-so"
          className="hidden shrink-0 items-center gap-1 rounded-lg border border-ink-200 px-3 py-2 text-sm font-semibold text-ink-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 sm:inline-flex"
        >
          Sửa hồ sơ <Icon name="chevronRight" className="h-3.5 w-3.5" />
        </Link>
      </section>

      <ul className="grid grid-cols-3 gap-3" aria-label="Tóm tắt tài khoản">
        {KPIS.map((k) => (
          <li key={k.href}>
            <Link
              href={k.href}
              className="flex flex-col items-center rounded-[var(--radius-card)] border border-ink-200 bg-white px-2 py-4 hover:border-brand-300"
            >
              <span className="text-[21px] font-bold text-brand-700 tabular-nums">{k.count ?? '—'}</span>
              <span className="mt-0.5 text-[11px] font-medium text-ink-600">{k.label}</span>
            </Link>
          </li>
        ))}
      </ul>

      <nav aria-label="Chức năng tài khoản">
        <ul className="overflow-hidden rounded-[var(--radius-card)] border border-ink-200 bg-white divide-y divide-ink-100 sm:grid sm:grid-cols-2 sm:gap-3 sm:overflow-visible sm:border-0 sm:bg-transparent sm:divide-y-0 lg:grid-cols-3">
          {CARDS.map((c) => (
            <li key={c.href}>
              <Link
                href={c.href}
                className="group flex h-full items-center gap-3 px-4 py-3.5 transition-colors hover:bg-brand-50/40 sm:items-start sm:rounded-[var(--radius-card)] sm:border sm:border-ink-200 sm:bg-white sm:p-5 sm:hover:border-brand-300"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700 ring-1 ring-brand-100 transition-colors group-hover:bg-brand-100">
                  <Icon name={c.icon} className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-ink-900 group-hover:text-brand-700">{c.title}</span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-ink-600">{c.hint}</span>
                </span>
                <Icon
                  name="chevronRight"
                  className="h-4 w-4 shrink-0 text-ink-400 transition-colors group-hover:text-brand-700 sm:mt-2"
                />
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="border-t border-ink-200 pt-4">
        <AccountLogout />
      </div>
    </div>
  )
}
