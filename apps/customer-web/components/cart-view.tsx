'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useCart } from './cart-provider'
import { api } from '@/lib/api'
import { vnd, qty, FREE_SHIPPING_FROM_VND } from '@/lib/format'
import { qtyStep, type Cart, type Quote } from '@agrimarket/core'
import { mediaUrl } from '@/lib/config'
import { Icon, EmptyState } from '@agrimarket/ui'

export function CartView() {
  const { cart, loading, setQuantity, clear, authed, customerId, merge, syncError, retrySync, dismissRejected } = useCart()
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [hasPending, setHasPending] = useState(false)
  useEffect(() => {
    const updatePending = () => {
      try { setHasPending(Boolean(customerId && localStorage.getItem(`agri.checkout.pending.${customerId}`))) }
      catch { setHasPending(false) }
    }
    updatePending()
    window.addEventListener('storage', updatePending)
    window.addEventListener('focus', updatePending)
    return () => {
      window.removeEventListener('storage', updatePending)
      window.removeEventListener('focus', updatePending)
    }
  }, [customerId])

  // The server's own pricing of this basket: near-expiry lots are discounted per batch, and the
  // delivery rule applies to the discounted goods. Only a quote priced for the current cart counts.
  const [priced, setPriced] = useState<{ cart: Cart; quote: Quote } | null>(null)
  useEffect(() => {
    if (!authed || !cart || cart.items.length === 0) {
      setPriced(null)
      return
    }
    let alive = true
    const basket = cart
    api<Quote>('/checkout/preview', { method: 'POST', body: JSON.stringify({}) })
      .then((quote) => { if (alive) setPriced({ cart: basket, quote }) })
      .catch(() => { if (alive) setPriced(null) })
    return () => { alive = false }
  }, [authed, cart])

  if (hasPending) return (
    <EmptyState title="Đơn hàng đang chờ xác nhận" hint="Kiểm tra yêu cầu đặt hàng trước khi thay đổi giỏ hàng." icon="cart"
      action={<Link href="/thanh-toan" className="btn-primary mt-2">Kiểm tra đơn đang xử lý</Link>} />
  )

  if (loading && !cart) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => <div key={i} className="skeleton h-20" />)}
      </div>
    )
  }

  // Device lines still waiting for the account, refused lines, and failures are shown, never hidden.
  const notice = authed && (merge.lines.length > 0 || merge.rejected.length > 0 || syncError || actionError) ? (
    <div className="mb-4 space-y-2 text-sm">
      {merge.lines.length > 0 && (
        <p className="rounded-lg bg-sand-50 px-3 py-2 text-sand-700">
          Chưa lưu được {merge.lines.length} món từ giỏ trên thiết bị vào tài khoản: {merge.lines.map((l) => l.name).join(', ')}. Hệ thống sẽ thử lại khi có mạng.
        </p>
      )}
      {merge.rejected.length > 0 && (
        <div className="rounded-lg bg-rose-50 px-3 py-2 text-rose-700">
          <p className="font-medium">Một số món không thể thêm vào giỏ:</p>
          <ul className="list-disc pl-5">
            {merge.rejected.map((message, i) => <li key={i}>{message}</li>)}
          </ul>
          <button type="button" className="btn-ghost btn-sm mt-1" onClick={dismissRejected}>Đã hiểu</button>
        </div>
      )}
      {syncError && (
        <p className="text-rose-700">
          {syncError}.{' '}
          <button type="button" className="font-medium underline" onClick={retrySync}>Thử lại</button>
        </p>
      )}
      {actionError && <p className="text-rose-700">{actionError}</p>}
    </div>
  ) : null

  if (!cart || cart.items.length === 0) {
    return (
      <>
        {notice}
        <EmptyState
          title="Giỏ hàng đang trống"
          hint="Chọn nông sản theo lô, mỗi lô có mã truy xuất riêng."
          icon="cart"
          action={<Link href="/san-pham" className="btn-primary mt-2">Chọn nông sản</Link>}
        />
      </>
    )
  }

  async function attempt(action: () => Promise<void>) {
    setActionError(null)
    try {
      await action()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Không cập nhật được giỏ hàng.')
    }
  }

  async function update(productId: string, next: number) {
    setBusy(productId)
    try {
      await attempt(() => setQuantity(productId, next))
    } finally {
      setBusy(null)
    }
  }

  const quote = priced?.cart === cart ? priced.quote : null
  // Near-expiry discount is the gap between the list price of the allocated lots and what the
  // shopper pays for them; the server subtracts it before the delivery rule is applied.
  const nearExpiryDiscount = quote
    ? quote.lines.reduce((s, l) => s + l.allocations.reduce((a, x) => a + x.discount_vnd, 0), 0)
    : 0
  const goodsListed = quote ? quote.subtotal_vnd + nearExpiryDiscount : cart.subtotal_vnd
  const goodsNet = quote ? quote.subtotal_vnd : cart.subtotal_vnd
  const shipFee = quote ? quote.ship_fee_vnd : cart.ship_fee_estimate_vnd
  const total = quote ? quote.total_vnd : cart.total_estimate_vnd
  const untilFree = FREE_SHIPPING_FROM_VND - goodsNet

  return (
    <>
    {notice}
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px]">
      <ul className="divide-y divide-ink-100 overflow-hidden rounded-[var(--radius-panel)] bg-white">
        {cart.items.map((item) => (
          <li key={item.product_id} className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
            <span className="h-18 w-18 shrink-0 overflow-hidden rounded-[var(--radius-tile)] bg-ink-100">
              {item.image ? (
                <img src={mediaUrl(item.image) ?? ''} alt={item.name} className="h-full w-full object-cover" />
              ) : (
                <span className="grid h-full place-items-center text-brand-300">
                  <Icon name="leaf" className="h-5 w-5" />
                </span>
              )}
            </span>
            <div className="min-w-40 flex-1">
              <Link href={`/san-pham/${item.slug}`} className="font-medium text-ink-900 hover:underline">{item.name}</Link>
              <p className="text-xs text-ink-600">
                {vnd(item.base_price_vnd)}/{item.unit} · còn {qty(item.available)} {item.unit}
              </p>
              {!item.is_available && <p className="mt-0.5 text-xs text-rose-700">Không đủ hàng cho số lượng này.</p>}
            </div>
            <div className="flex items-center rounded-lg border border-ink-200">
              <button
                type="button"
                className="grid h-11 w-11 place-items-center text-lg text-ink-700 disabled:opacity-40"
                aria-label={`Giảm ${item.name}`}
                disabled={busy === item.product_id}
                onClick={() => update(item.product_id, Math.max(0, item.quantity - qtyStep(item.unit)))}
              >
                −
              </button>
              <span className="w-9 text-center text-sm tabular-nums" aria-live="polite">{qty(item.quantity)}</span>
              <button
                type="button"
                className="grid h-11 w-11 place-items-center text-lg text-ink-700 disabled:opacity-40"
                aria-label={`Tăng ${item.name}`}
                disabled={busy === item.product_id || item.quantity >= item.available}
                onClick={() => update(item.product_id, item.quantity + qtyStep(item.unit))}
              >
                +
              </button>
            </div>
            <p className="w-24 text-right font-medium text-ink-900">{vnd(item.line_total_vnd)}</p>
            <button
              type="button"
              className="btn-ghost btn-sm text-rose-700"
              aria-label={`Xoá ${item.name}`}
              disabled={busy === item.product_id}
              onClick={() => update(item.product_id, 0)}
            >
              <Icon name="trash" className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>

      <aside className="h-fit space-y-4 rounded-[var(--radius-panel)] bg-white p-5 lg:sticky lg:top-32">
        <h2 className="text-[17px] font-bold text-ink-900">Tạm tính</h2>
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-ink-600">Tiền hàng theo giá niêm yết ({cart.item_count} món)</dt>
            <dd className="font-medium tabular-nums">{vnd(goodsListed)}</dd>
          </div>
          {nearExpiryDiscount > 0 && (
            <div className="flex justify-between">
              <dt className="text-ink-600">Giảm lô cận hạn</dt>
              <dd className="font-medium tabular-nums text-brand-700">−{vnd(nearExpiryDiscount)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-ink-600">{quote ? 'Phí giao (theo giỏ hiện tại)' : 'Phí giao (ước tính)'}</dt>
            <dd className="tabular-nums">{shipFee === 0 ? <span className="text-brand-700">Miễn phí</span> : vnd(shipFee)}</dd>
          </div>
          <div className="flex justify-between border-t border-ink-100 pt-2.5 text-base font-semibold">
            <dt>{quote ? 'Tổng dự kiến' : 'Tổng ước tính'}</dt>
            <dd className="tabular-nums">{vnd(total)}</dd>
          </div>
        </dl>
        {!quote && authed && (
          <p className="text-xs text-ink-600">Chưa tính được giảm giá lô cận hạn. Tổng này theo giá niêm yết; bước thanh toán hiển thị giá chốt.</p>
        )}
        {!authed && (
          <p className="text-xs text-ink-600">Lô cận hạn có thể được giảm giá. Đăng nhập để xem giá đã tính theo lô.</p>
        )}

        {untilFree > 0 && (
          <div className="rounded-lg bg-sand-50 px-3 py-2 text-xs text-sand-700">
            <p>Thêm {vnd(untilFree)} để được miễn phí giao hàng.</p>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/70">
              <div
                className="h-full rounded-full bg-brand-500"
                style={{ width: `${Math.min(100, Math.round((goodsNet / FREE_SHIPPING_FROM_VND) * 100))}%` }}
              />
            </div>
          </div>
        )}

        {!authed ? (
          <Link href="/dang-nhap?next=/gio-hang" className="btn-buy w-full">Đăng nhập để đặt hàng</Link>
        ) : merge.lines.length > 0 ? (
          <p className="text-sm text-ink-600">Chưa thể đặt hàng: còn {merge.lines.length} món từ giỏ trên thiết bị chưa lưu vào tài khoản.</p>
        ) : (
          <Link href="/thanh-toan" className="btn-buy w-full">Tiến hành đặt hàng</Link>
        )}
        <button type="button" onClick={() => attempt(clear)} className="btn-ghost w-full text-sm">Xoá toàn bộ giỏ</button>
        <p className="text-xs text-ink-600">
          {authed
            ? `Miễn phí giao từ ${vnd(FREE_SHIPPING_FROM_VND)} tiền hàng sau giảm lô cận hạn. Giá và lô được xác nhận lại ở bước thanh toán.`
            : 'Giỏ đang lưu trên thiết bị này. Đăng nhập để kiểm tra lại giá, tồn và gộp vào giỏ tài khoản.'}
        </p>
        <p className="text-xs text-ink-600">
          {'Chỉ giao trong tỉnh Hưng Yên — '}
          {cart.service_area ? `${cart.service_area.serviceable_ward_count}/${cart.service_area.ward_count} xã/phường đang phục vụ.` : 'phí giao được chốt theo xã/phường bạn chọn.'}
        </p>
      </aside>
    </div>
    </>
  )
}
