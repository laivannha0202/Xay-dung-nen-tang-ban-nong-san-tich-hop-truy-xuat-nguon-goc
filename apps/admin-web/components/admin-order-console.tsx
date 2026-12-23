'use client'

import { useRef, useState } from 'react'
import { api, ApiFailure } from '@/lib/api'

interface Allocation {
  id: string
  batch_code: string
  batch_id: string
  product_id: string
  reserved_qty: string
  shipped_qty: string
  status: string
  product_name?: string
}

interface BatchOption { id: string; code: string; product_id: string; available_qty: number }

export interface RefundableReturn {
  id: string
  product_name: string
  batch_code: string
  quantity: string
  refund_id: string | null
  refundable_vnd: number
}

function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return {
    busy,
    error,
    clear: () => setError(null),
    run: async (fn: () => Promise<unknown>) => {
      setBusy(true)
      setError(null)
      try {
        await fn()
        window.location.reload()
      } catch (e) {
        setError(
          e instanceof ApiFailure
            ? e.payload.field_errors
              ? Object.values(e.payload.field_errors).join(' ')
              : e.payload.message
            : 'Thao tác thất bại.',
        )
        setBusy(false)
      }
    },
  }
}

type Carrier = { carrier: string }

export function ShipForm({ orderId, carriers = [] }: { orderId: string; carriers?: Carrier[] }) {
  const [open, setOpen] = useState(false)
  const [carrier, setCarrier] = useState('')
  const [tracking, setTracking] = useState('')
  const [courier, setCourier] = useState('')
  const a = useAction()

  if (!open) return <button type="button" className="btn-primary" onClick={() => setOpen(true)}>Xuất kho & giao hàng</button>

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void a.run(() => api(`/admin/orders/${orderId}/ship`, { method: 'POST', body: JSON.stringify({ carrier, tracking_code: tracking, courier_name: courier }) }))
      }}
      className="grid gap-2 rounded-lg border border-ink-200 bg-ink-100 p-3 sm:grid-cols-3"
    >
      <input
        className="input"
        placeholder="Đơn vị vận chuyển"
        list="carrier-options"
        value={carrier}
        onChange={(e) => setCarrier(e.target.value)}
      />
      <datalist id="carrier-options">
        {carriers.map((c) => <option key={c.carrier} value={c.carrier} />)}
      </datalist>
      <input className="input" placeholder="Mã vận đơn" value={tracking} onChange={(e) => setTracking(e.target.value)} />
      <input className="input" placeholder="Người giao" value={courier} onChange={(e) => setCourier(e.target.value)} />
      <div className="sm:col-span-3 flex gap-2">
        <button className="btn-primary" disabled={a.busy}>{a.busy ? 'Đang xuất…' : 'Xuất kho & chuyển Đang giao'}</button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Hủy</button>
      </div>
      {a.error && <p className="sm:col-span-3 text-sm text-rose-700">{a.error}</p>}
      {carriers.length > 0 && !carrier && (
        <p className="sm:col-span-3 hint">Đã dùng: {carriers.slice(0, 4).map((c) => c.carrier).join(' · ')}</p>
      )}
      <p className="sm:col-span-3 hint">
        Hệ thống chỉ xuất đúng các lô đã giữ chỗ. Nếu lô hết hạn / tạm giữ / thu hồi, thao tác bị chặn và cần đổi lô.
      </p>
    </form>
  )
}

export function ReallocateForm({ orderId, allocations, batches }: { orderId: string; allocations: Allocation[]; batches: BatchOption[] }) {
  const active = allocations.filter((x) => ['ACTIVE', 'NEEDS_REALLOCATION'].includes(x.status)
    && Number(x.shipped_qty) === 0 && Number(x.reserved_qty) > 0)
  const [allocationId, setAllocationId] = useState(active[0]?.id ?? '')
  const [batchId, setBatchId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [reason, setReason] = useState('')
  const a = useAction()

  if (active.length === 0) return null
  const selected = active.find((x) => x.id === allocationId)
  const candidates = batches.filter((b) => b.product_id === selected?.product_id && b.id !== selected.batch_id
    && b.available_qty >= Number(quantity))
  const matched = candidates.some((b) => b.id === batchId)

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void a.run(() =>
          api(`/admin/orders/${orderId}/reallocate`, {
            method: 'POST',
            body: JSON.stringify({ allocation_id: allocationId, batch_id: batchId, quantity: Number(quantity), reason }),
          }),
        )
      }}
      className="grid gap-2 rounded-lg border border-ink-200 bg-ink-100 p-3 sm:grid-cols-2"
    >
      <h3 className="sm:col-span-2 font-medium">Đổi lô cho đơn</h3>
      <div>
        <label className="label" htmlFor="alloc">Phân bổ cần thay</label>
        <select id="alloc" className="input" value={allocationId} onChange={(e) => {
          setAllocationId(e.target.value)
          setBatchId('')
          setQuantity('')
        }}>
          {active.map((x) => (
            <option key={x.id} value={x.id}>
              {x.product_name} · Lô {x.batch_code} · {x.status === 'ACTIVE' ? 'đang giữ' : 'cần thay'} {Number(x.reserved_qty)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="newbatch">Lô thay thế</label>
        <select id="newbatch" className="input" required value={matched ? batchId : ''} onChange={(e) => setBatchId(e.target.value)}>
          <option value="">Chọn lô bán được</option>
          {candidates.map((b) => (
            <option key={b.id} value={b.id}>{b.code} · khả dụng {b.available_qty}</option>
          ))}
        </select>
        {candidates.length === 0 && <p className="hint">Chưa có lô thay thế đủ điều kiện cho số lượng này.</p>}
      </div>
      <div>
        <label className="label" htmlFor="qty">Số lượng</label>
        <input id="qty" type="number" step="0.001" min={0.001} max={selected?.reserved_qty} className="input" required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor="why">Lý do (bắt buộc)</label>
        <input id="why" className="input" required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <button className="btn-secondary sm:col-span-2" disabled={a.busy || !matched}>{a.busy ? 'Đang đổi…' : 'Xác nhận đổi lô'}</button>
      {a.error && <p className="sm:col-span-2 text-sm text-rose-700">{a.error}</p>}
    </form>
  )
}

/**
 * Refund request. The idempotency key is generated once per distinct payload and reused on retry,
 * so a network retry of the same submission cannot create a second refund.
 */
export function RefundForm({
  orderId,
  maxAmount,
  returns,
  shippingFee,
  shippingRefundable,
}: {
  orderId: string
  maxAmount: number
  returns: RefundableReturn[]
  shippingFee: number
  shippingRefundable: boolean
}) {
  const returnable = returns.filter((r) => r.refund_id === null && r.refundable_vnd > 0)
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<'COMPENSATION' | 'RETURN'>('COMPENSATION')
  const [returnId, setReturnId] = useState(returnable[0]?.id ?? '')
  const [amount, setAmount] = useState('')
  const [includeShipping, setIncludeShipping] = useState(false)
  const [reason, setReason] = useState('')
  const keyRef = useRef<{ sig: string; key: string } | null>(null)
  const a = useAction()

  if (!open) return <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>Tạo yêu cầu hoàn tiền</button>

  const selectedReturn = returnable.find((r) => r.id === returnId)
  const isReturn = kind === 'RETURN'
  const shippingIncluded = isReturn && includeShipping && shippingRefundable ? shippingFee : 0
  const cap = isReturn ? Math.min((selectedReturn?.refundable_vnd ?? 0) + shippingIncluded, maxAmount) : maxAmount

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const body: Record<string, unknown> = { order_id: orderId, kind, reason }
        if (isReturn) {
          body.return_id = returnId
          if (includeShipping && shippingRefundable) body.include_shipping = true
          if (amount !== '') body.amount_vnd = Number(amount)
        } else {
          body.amount_vnd = Number(amount)
        }
        const sig = JSON.stringify(body)
        if (keyRef.current?.sig !== sig) keyRef.current = { sig, key: crypto.randomUUID() }
        const request_key = keyRef.current.key
        void a.run(() => api('/admin/refunds', { method: 'POST', body: JSON.stringify({ ...body, request_key }) }))
      }}
      className="grid gap-2 rounded-lg border border-ink-200 bg-ink-100 p-3 sm:grid-cols-2"
    >
      <div>
        <label className="label" htmlFor="rkind">Loại hoàn tiền</label>
        <select id="rkind" className="input" value={kind} onChange={(e) => setKind(e.target.value as 'COMPENSATION' | 'RETURN')}>
          <option value="COMPENSATION">Bồi thường (số tiền tự nhập)</option>
          <option value="RETURN" disabled={returnable.length === 0}>Trả hàng{returnable.length === 0 ? ' (chưa có phiếu trả)' : ''}</option>
        </select>
      </div>
      {isReturn && (
        <div>
          <label className="label" htmlFor="rret">Phiếu trả hàng</label>
          <select id="rret" className="input" required value={returnId} onChange={(e) => setReturnId(e.target.value)}>
            {returnable.map((r) => (
              <option key={r.id} value={r.id}>
                {r.product_name} · Lô {r.batch_code} · {Number(r.quantity)} · còn hoàn {r.refundable_vnd.toLocaleString('vi-VN')}₫
              </option>
            ))}
          </select>
        </div>
      )}
      <div>
        <label className="label" htmlFor="amt">
          {isReturn ? 'Số tiền hoàn (để trống = toàn bộ phiếu)' : 'Số tiền hoàn'} (tối đa {cap.toLocaleString('vi-VN')}₫)
        </label>
        <input
          id="amt"
          type="number"
          className="input"
          required={!isReturn}
          min={1}
          max={cap}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>
      {isReturn && shippingRefundable && (
        <label className="flex items-center gap-2 text-sm sm:self-end">
          <input type="checkbox" checked={includeShipping} onChange={(e) => setIncludeShipping(e.target.checked)} />
          Hoàn cả phí vận chuyển (chỉ khi lỗi do cửa hàng)
        </label>
      )}
      <div className="sm:col-span-2">
        <label className="label" htmlFor="rsn">Lý do</label>
        <input id="rsn" className="input" required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <div className="sm:col-span-2 flex gap-2">
        <button className="btn-primary" disabled={a.busy || (isReturn && returnable.length === 0)}>{a.busy ? 'Đang tạo…' : 'Tạo yêu cầu'}</button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Hủy</button>
      </div>
      {a.error && <p className="sm:col-span-2 text-sm text-rose-700">{a.error}</p>}
    </form>
  )
}
