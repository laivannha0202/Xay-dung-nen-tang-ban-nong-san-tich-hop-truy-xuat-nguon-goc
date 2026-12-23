'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { api, ApiFailure } from '@/lib/api'
import { vnd, qty, dateVN, FREE_SHIPPING_FROM_VND } from '@/lib/format'
import { useCart } from './cart-provider'
import { addressLine } from './address-book'
import { WardPicker } from './ward-picker'
import { VoucherPicker } from './voucher-picker'
import type { Address, Voucher } from '@agrimarket/core'
import { Icon, Badge, SectionHeader, EmptyState, Alert } from '@agrimarket/ui'

interface Quote {
  lines: Array<{
    product_id: string
    product_name: string
    unit: string
    quantity: number
    unit_price_vnd: number
    total_vnd: number
    allocations: Array<{ batch_id: string; batch_code: string; qty: number; expiry_date: string; discount_percent: number; discount_vnd: number }>
  }>
  gross_subtotal_vnd: number
  batch_discount_vnd: number
  subtotal_vnd: number
  promotion_discount_vnd: number
  ship_fee_vnd: number
  total_vnd: number
  promotion: { code: string; name: string } | null
  version: string
  ship_fee_final: boolean
  address_status: 'MISSING' | 'OUTSIDE_SERVICE_AREA' | 'NEEDS_UPDATE' | 'OK'
  ward_name: string | null
  promotion_error: { code: string; state: Voucher['state']; reason: string } | null
  available_promotions: Voucher[]
}

const ADDRESS_ERROR: Record<Quote['address_status'], string | null> = {
  OK: null,
  MISSING: 'Chọn địa chỉ giao hàng trong tỉnh Hưng Yên để chốt phí giao.',
  OUTSIDE_SERVICE_AREA: 'AgriMarket chỉ giao trong tỉnh Hưng Yên. Chọn xã/phường khác hoặc thêm địa chỉ mới.',
  NEEDS_UPDATE: 'Địa chỉ này nhập trước khi cập nhật địa giới. Vui lòng chọn lại xã/phường.',
}

const newIdempotencyKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random()}`

type PendingCheckout = { key: string; body: string }

export function CheckoutFlow({ customerId, bankTransferAvailable }: { customerId: string; bankTransferAvailable: boolean }) {
  const { refresh } = useCart()
  const [addresses, setAddresses] = useState<Address[]>([])
  const [addressId, setAddressId] = useState('')
  const [quote, setQuote] = useState<Quote | null>(null)
  // The typed code and the code actually priced are separate: a rejected code must stay in the
  // box to be corrected, while the totals always reflect what the server last accepted.
  const [promoInput, setPromoInput] = useState('')
  const [applied, setApplied] = useState<string | null>(null)
  const [voucherError, setVoucherError] = useState<string | null>(null)
  const [quoting, setQuoting] = useState(false)
  const [method, setMethod] = useState<'COD' | 'BANK_TRANSFER'>('COD')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const storageKey = `agri.checkout.pending.${customerId}`
  const [pending, setPending] = useState<PendingCheckout | null>(null)
  const [ready, setReady] = useState(false)
  const submitting = useRef(false)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      if (saved) setPending(JSON.parse(saved))
      setReady(true)
    } catch {
      setError('Không đọc được trạng thái đặt hàng. Vui lòng bật bộ nhớ trình duyệt.')
    }
  }, [storageKey])
  const [showAddressForm, setShowAddressForm] = useState(false)
  const [wardCode, setWardCode] = useState('')
  const [addressError, setAddressError] = useState<string | null>(null)
  const [profile, setProfile] = useState<{ name: string | null; phone: string | null } | null>(null)
  // Latest selection, readable from the memoised preview without re-creating it per keystroke.
  const addressRef = useRef('')
  useEffect(() => {
    addressRef.current = addressId
  }, [addressId])

  // Only the latest preview may write: a slow quote for voucher A must not land after the
  // shopper already picked B and overwrite its totals.
  const previewSeq = useRef(0)
  const loadPreview = useCallback(async (code: string | null, addrId?: string) => {
    const own = ++previewSeq.current
    setQuoting(true)
    try {
      const q = await api<Quote>('/checkout/preview', {
        method: 'POST',
        // `||`: a new shopper has no address yet, and "" is not a valid id.
        body: JSON.stringify({ promotion_code: code ?? null, address_id: addrId || addressRef.current || null }),
      })
      if (own !== previewSeq.current) return null
      setQuote(q)
      // A rejected code is shown with its reason but never submitted with the order.
      setApplied(q.promotion ? code : null)
      setVoucherError(q.promotion_error?.reason ?? null)
      setError(null)
      return q
    } catch (e) {
      if (own !== previewSeq.current) return null
      if (e instanceof ApiFailure) {
        setQuote(null)
        const lines = (e.payload.lines as Array<{ product_name: string; requested: number; available: number }>) ?? []
        setError(
          lines.length
            ? lines.map((l) => `${l.product_name}: cần ${l.requested}, còn ${l.available}`).join('; ')
            : e.payload.message,
        )
      }
      return null
    } finally {
      if (own === previewSeq.current) setQuoting(false)
    }
  }, [])

  useEffect(() => {
    let alive = true
    void (async () => {
      let addrId: string | undefined
      try {
        const [list, me] = await Promise.all([
          api<Address[]>('/me/addresses'),
          api<{ name: string | null; phone: string | null }>('/me'),
        ])
        if (!alive) return
        setAddresses(list)
        setProfile({ name: me.name, phone: me.phone })
        const def = list.find((a) => a.is_default && a.ward_code) ?? list.find((a) => a.ward_code) ?? list[0]
        if (def) {
          setAddressId(def.id)
          addrId = def.id
        }
      } catch {
        /* logged-out users are handled by the caller page */
      }
      // The quote always reflects the address that is actually selected: changing it
      // re-quotes, so the fee the shopper confirms is the fee the order is charged.
      await loadPreview(null, addrId)
    })()
    return () => {
      alive = false
    }
  }, [loadPreview])

  async function addAddress(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    if (!wardCode) {
      setAddressError('Chọn xã/phường nhận hàng trong tỉnh Hưng Yên.')
      return
    }
    try {
      const created = await api<{ id: string }>('/me/addresses', {
        method: 'POST',
        body: JSON.stringify({ ...Object.fromEntries(form.entries()), ward_code: wardCode }),
      })
      const list = await api<Address[]>('/me/addresses')
      setAddresses(list)
      setAddressId(created.id)
      setShowAddressForm(false)
      setAddressError(null)
      setWardCode('')
      await loadPreview(applied, created.id)
    } catch (err) {
      setAddressError(err instanceof ApiFailure ? err.payload.message : 'Không thêm được địa chỉ.')
    }
  }

  /** Changing address must never silently drop a voucher that is still valid for it. */
  async function chooseAddress(id: string) {
    setAddressId(id)
    await loadPreview(applied, id)
  }

  async function applyVoucher(code: string) {
    setPromoInput(code)
    const q = await loadPreview(code)
    if (q && !q.promotion && q.promotion_error) setVoucherError(q.promotion_error.reason)
  }

  async function removeVoucher() {
    setPromoInput('')
    setVoucherError(null)
    await loadPreview(null)
  }

  async function submit() {
    if (typeof navigator !== 'undefined' && navigator.locks) {
      await navigator.locks.request(storageKey, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          setError('Đơn hàng đang được xử lý ở một tab khác. Vui lòng kiểm tra lại sau.')
          return
        }
        await submitLocked()
      })
      return
    }
    await submitLocked()
  }

  async function submitLocked() {
    if (!ready || submitting.current || (!pending && (!quote || !addressId || quoting || quote.address_status !== 'OK'))) return
    submitting.current = true
    setBusy(true)
    setError(null)
    let attempt = pending
    try {
      // Read again before sending, including attempts persisted by another browser tab.
      const saved = localStorage.getItem(storageKey)
      if (saved) attempt = JSON.parse(saved) as PendingCheckout
      if (!attempt) {
        if (!quote) return
        attempt = { key: newIdempotencyKey(), body: JSON.stringify({
          address_id: addressId, payment_method: method, promotion_code: applied ?? undefined,
          quote_version: quote.version, note,
        }) }
        localStorage.setItem(storageKey, JSON.stringify(attempt))
      }
      setPending(attempt)
      const found = await api<{ order_id: string | null }>(`/orders/by-request/${encodeURIComponent(attempt.key)}`)
      if (found.order_id) {
        localStorage.removeItem(storageKey)
        window.location.href = `/dat-hang-thanh-cong/${found.order_id}`
        return
      }
      const res = await api<{ order_id: string; code: string }>('/orders', {
        method: 'POST',
        headers: { 'idempotency-key': attempt.key },
        body: attempt.body,
      })
      localStorage.removeItem(storageKey)
      await refresh().catch(() => undefined)
      window.location.href = `/dat-hang-thanh-cong/${res.order_id}`
      return
    } catch (e) {
      if (e instanceof ApiFailure && e.status < 500 && ![401, 403, 429].includes(e.status) && !['IN_PROGRESS', 'IDEMPOTENCY_MISMATCH'].includes(e.payload.code)) {
        localStorage.removeItem(storageKey)
        setPending(null)
      }
      if (e instanceof ApiFailure && e.payload.code === 'PRICE_CHANGED') {
        // Re-show the fresh quote so the shopper sees the new total before confirming again.
        void loadPreview(applied)
        setError('Giá hoặc khuyến mãi vừa thay đổi. Vui lòng xem lại tổng tiền rồi xác nhận lần nữa.')
        setBusy(false)
        return
      }
      if (e instanceof ApiFailure && e.payload.code === 'IDEMPOTENCY_MISMATCH') {
        setError('Yêu cầu đã tồn tại. Vui lòng kiểm tra lại đơn đang xử lý.')
        setBusy(false)
        return
      }
      // No usable answer (offline, timeout, 5xx, request still in flight): the order may exist.
      // Ask by key — reusing it can never create a second order — instead of retrying blind.
      if (!(e instanceof ApiFailure) || e.status >= 500 || e.payload.code === 'IN_PROGRESS' || e.status === 429) {
        setError('Mất kết nối khi đặt hàng. Đang kiểm tra lại đơn của bạn…')
        try {
          const found = attempt && await api<{ order_id: string | null }>(`/orders/by-request/${encodeURIComponent(attempt.key)}`)
          if (found?.order_id) {
            localStorage.removeItem(storageKey)
            await refresh().catch(() => undefined)
            window.location.href = `/dat-hang-thanh-cong/${found.order_id}`
            return
          }
        } catch {
          /* still offline: fall through to the retry hint */
        }
        setError('Chưa xác nhận được đơn. Kiểm tra mạng rồi bấm "Xác nhận đặt hàng" lại — đơn không bị tạo trùng.')
        setBusy(false)
        return
      }
      setError(e.payload.message)
      if (e.payload.code === 'PROMOTION_EXPIRED') {
        setVoucherError(e.payload.message)
        setPromoInput('')
        setApplied(null)
      }
      // Stock/price moved under the confirmed total: show the cart's real state, not the stale quote.
      void loadPreview(e.payload.code === 'PROMOTION_EXPIRED' ? null : applied)
      setBusy(false)
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  if (pending) return (
    <div className="surface space-y-3 p-6 text-center">
      <p>Đang có một yêu cầu đặt hàng chưa xác nhận. Kiểm tra hoặc gửi lại đúng yêu cầu trước đó để tránh trùng đơn.</p>
      {error && <p className="error-text">{error}</p>}
      <button className="btn-primary" disabled={busy || !ready} onClick={submit}>Kiểm tra / gửi lại đơn trước</button>
    </div>
  )

  if (!quote && error) {
    return (
      <div className="surface space-y-3 p-6 text-center">
        <p className="error-text">{error}</p>
        <Link href="/gio-hang" className="btn-secondary">Về giỏ hàng</Link>
      </div>
    )
  }
  if (!quote) {
    return (
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <div className="skeleton h-40" />
          <div className="skeleton h-32" />
        </div>
        <div className="skeleton h-64" />
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
      <div className="space-y-4">
        <section className="surface p-5 sm:p-6">
          <SectionHeader
            title="1 · Địa chỉ giao hàng"
            hint="Chọn nơi nhận hàng cho đơn này."
            action={
              <button type="button" className="btn-ghost btn-sm" onClick={() => setShowAddressForm((v) => !v)}>
                <Icon name={showAddressForm ? 'close' : 'plus'} className="h-4 w-4" />
                {showAddressForm ? 'Đóng' : 'Thêm địa chỉ'}
              </button>
            }
          />
          {addresses.length === 0 && !showAddressForm && (
            <EmptyState title="Chưa có địa chỉ" hint="Thêm địa chỉ giao hàng để tiếp tục đặt hàng." icon="pin" />
          )}
          <div className="space-y-2">
            {addresses.map((a) => (
              <label
                key={a.id}
                className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm transition-colors ${
                  addressId === a.id ? 'border-brand-400 bg-brand-50' : 'border-ink-200 hover:border-ink-300'
                }`}
              >
                <input
                  type="radio"
                  name="address"
                  checked={addressId === a.id}
                  onChange={() => void chooseAddress(a.id)}
                  className="mt-1 h-4 w-4"
                />
                <span className="min-w-0">
                  <span className="font-medium text-ink-900">{a.recipient_name}</span>
                  <span className="text-ink-600"> · {a.phone}</span>
                  <span className="mt-0.5 block text-ink-600">{addressLine(a)}</span>
                  {(a.is_default || a.needs_confirmation || a.in_service_area === false) && (
                    <span className="mt-1 flex flex-wrap gap-1">
                      {a.is_default && <Badge tone="info">Mặc định</Badge>}
                      {a.needs_confirmation && <Badge tone="warning">Cần chọn lại xã/phường</Badge>}
                      {a.in_service_area === false && <Badge tone="danger">Ngoài vùng giao</Badge>}
                    </span>
                  )}
                </span>
              </label>
            ))}
          </div>
          {showAddressForm && (
            <form onSubmit={addAddress} className="mt-3 grid gap-2 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="co-province">Tỉnh/Thành</label>
                <input id="co-province" className="input bg-ink-50" value="Tỉnh Hưng Yên" readOnly aria-readonly />
              </div>
              <WardPicker value={wardCode} onChange={(code) => setWardCode(code)} id="co-ward" invalid={!wardCode} />
              <input
                name="recipient_name"
                className="input"
                placeholder="Tên người nhận"
                defaultValue={profile?.name ?? ''}
                required
              />
              <input
                name="phone"
                className="input"
                placeholder="Số điện thoại"
                inputMode="tel"
                defaultValue={profile?.phone ?? ''}
                required
              />
              <input
                name="street_detail"
                className="input sm:col-span-2"
                placeholder="Số nhà, đường, thôn/tổ dân phố"
                required
              />
              {addressError && <div className="sm:col-span-2"><Alert tone="danger">{addressError}</Alert></div>}
              <button className="btn-secondary sm:col-span-2">Lưu địa chỉ</button>
            </form>
          )}
        </section>

        <section className="surface p-5 sm:p-6">
          <SectionHeader
            title="2 · Thanh toán"
            hint="Hệ thống ưu tiên lô nhập trước; phần lấy từ lô cận hạn được giảm giá riêng và hiển thị minh bạch."
          />
          <div className="space-y-1.5 text-sm">
            {[
              { v: 'COD' as const, label: 'Thanh toán khi nhận hàng (COD)' },
              ...(bankTransferAvailable
                ? [{ v: 'BANK_TRANSFER' as const, label: 'Chuyển khoản ngân hàng (Admin xác nhận thủ công)' }]
                : []),
            ].map((o) => (
              <label key={o.v} className="flex items-center gap-2 text-ink-700">
                <input type="radio" name="method" checked={method === o.v} onChange={() => setMethod(o.v)} />
                {o.label}
              </label>
            ))}
          </div>
          <label className="label mt-4" htmlFor="note">Ghi chú cho người bán</label>
          <textarea
            id="note"
            maxLength={500}
            className="input"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ví dụ: giao ngoài giờ hành chính"
          />
        </section>

        <VoucherPicker
          current={quote.promotion ? { code: quote.promotion.code, name: quote.promotion.name } : null}
          vouchers={quote.available_promotions}
          subtotal={quote.subtotal_vnd}
          busy={quoting || busy}
          onApply={(code) => void applyVoucher(code)}
          onRemove={() => void removeVoucher()}
          error={voucherError}
        />

        <section className="surface p-5 sm:p-6">
          <SectionHeader title="3 · Xem lại" hint="Các lô hàng sẽ được lấy cho đơn của bạn." />
          <div className="overflow-x-auto rounded-lg border border-ink-100">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th>Lô</th>
                  <th className="text-right">Số lượng</th>
                  <th>Hạn dùng</th>
                  <th className="text-right">Giảm giá</th>
                </tr>
              </thead>
              <tbody>
                {quote.lines.map((l) =>
                  l.allocations.map((a) => (
                    <tr key={`${l.product_id}-${a.batch_id}`}>
                      <td className="font-medium text-ink-900">{l.product_name}</td>
                      <td className="text-ink-600">{a.batch_code}</td>
                      <td className="text-right tabular-nums">
                        {qty(a.qty)} {l.unit}
                      </td>
                      <td className="text-ink-600">{dateVN(a.expiry_date)}</td>
                      <td className="text-right tabular-nums">
                        {a.discount_percent > 0 ? (
                          <span className="inline-flex items-center gap-1.5">
                            <Badge tone="warning">−{a.discount_percent}%</Badge>
                            <span className="text-ink-600">−{vnd(a.discount_vnd)}</span>
                          </span>
                        ) : (
                          <span className="text-ink-400">—</span>
                        )}
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <aside className="surface h-fit space-y-4 p-5 lg:sticky lg:top-32">
        <h2 className="text-base font-semibold text-ink-900">Xác nhận đơn</h2>
        <dl className="space-y-1.5 border-t border-ink-100 pt-3 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-ink-600">Tiền hàng theo giá niêm yết</dt>
            <dd className="tabular-nums text-ink-900">{vnd(quote.gross_subtotal_vnd)}</dd>
          </div>
          {quote.batch_discount_vnd > 0 && (
            <div className="flex justify-between gap-3">
              <dt className="text-ink-600">Giảm giá theo lô</dt>
              <dd className="tabular-nums font-medium text-brand-700">−{vnd(quote.batch_discount_vnd)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt className="text-ink-600">Tiền hàng sau giảm lô</dt>
            <dd className="tabular-nums text-ink-900">{vnd(quote.subtotal_vnd)}</dd>
          </div>
          {quote.promotion_discount_vnd > 0 && (
            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-1.5 text-ink-600">
                Khuyến mãi
                {quote.promotion?.code && <Badge tone="success">{quote.promotion.code}</Badge>}
              </dt>
              <dd className="tabular-nums font-medium text-brand-700">−{vnd(quote.promotion_discount_vnd)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt className="text-ink-600">{quote.ship_fee_final ? 'Phí giao' : 'Phí giao (tạm tính)'}</dt>
            <dd className="tabular-nums text-ink-900">{quote.ship_fee_vnd === 0 ? 'Miễn phí' : vnd(quote.ship_fee_vnd)}</dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-ink-100 pt-2.5 text-base font-semibold text-ink-900">
            <dt>Tổng cộng</dt>
            <dd className="tabular-nums">{vnd(quote.total_vnd)}</dd>
          </div>
        </dl>
        {quote.ship_fee_vnd > 0 && quote.subtotal_vnd < FREE_SHIPPING_FROM_VND && (
          <div className="space-y-1">
            <p className="text-xs text-ink-600">
              Thêm <span className="font-semibold text-ink-900">{vnd(FREE_SHIPPING_FROM_VND - quote.subtotal_vnd)}</span> để được miễn phí giao hàng.
            </p>
            <div className="h-1.5 overflow-hidden rounded-full bg-ink-100">
              <div
                className="h-full rounded-full bg-brand-500"
                style={{ width: `${Math.min(100, Math.round((quote.subtotal_vnd / FREE_SHIPPING_FROM_VND) * 100))}%` }}
              />
            </div>
          </div>
        )}
        {quote.ward_name && (
          <p className="text-xs text-ink-600">Giao đến {quote.ward_name}, Tỉnh Hưng Yên {quote.ship_fee_final ? '' : '(chọn địa chỉ để chốt phí)'}</p>
        )}
        <p className="text-xs text-ink-600">
          {quote.ship_fee_vnd > 0
            ? `Phí giao ${vnd(quote.ship_fee_vnd)} vì tiền hàng sau giảm chưa đến ${vnd(FREE_SHIPPING_FROM_VND)}. Tổng bên trên đã gồm phí này.`
            : `Miễn phí giao vì tiền hàng sau giảm đạt ${vnd(FREE_SHIPPING_FROM_VND)}.`}
        </p>
        {error && <Alert tone="danger">{error}</Alert>}
        {!error && ADDRESS_ERROR[quote.address_status] && <Alert tone="warning">{ADDRESS_ERROR[quote.address_status]}</Alert>}
        <button
          type="button"
          className="btn-buy w-full"
          disabled={!ready || busy || quoting || quote.address_status !== 'OK'}
          onClick={submit}
        >
          {busy ? 'Đang đặt…' : quoting ? 'Đang tính lại giá…' : 'Xác nhận đặt hàng'}
        </button>
        <p className="text-xs text-ink-600">
          Bằng việc đặt hàng, bạn đồng ý nhận hàng theo lô đã hiển thị. Tồn kho được giữ chỗ ngay khi xác nhận.
        </p>
      </aside>
    </div>
  )
}
