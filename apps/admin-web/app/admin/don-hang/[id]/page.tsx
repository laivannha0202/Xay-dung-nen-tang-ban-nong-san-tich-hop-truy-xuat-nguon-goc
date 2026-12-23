import Link from 'next/link'
import { STATUS_LABEL } from '@agrimarket/core'
import { notFound } from 'next/navigation'
import { authCookie } from '@/lib/session'
import { serverFetch } from '@/lib/api'
import { vnd, qty, dateVN, dateTimeVN, ORDER_STATUS, PAYMENT_STATUS, SAFETY as SAFETY_LABEL, codDue, REFUND_KIND } from '@/lib/format'
import { Act, CreateForm, Field, PatchForm } from '@/components/admin-kit'
import { ReallocateForm, RefundForm, ShipForm } from '@/components/admin-order-console'
import { CopyButton, PrintButton } from '@/components/quick-tools'
import { Alert, Badge, EmptyState, Kpi, PageHeader, SectionHeader, StatusPill } from '@agrimarket/ui'

interface Allocation {
  id: string
  batch_id: string
  batch_code: string
  expiry_date: string
  reserved_qty: string
  shipped_qty: string
  status: string
  safety_status: string
  quality_status: string
  unit_price_vnd: number
  discount_vnd: number
  warehouse_name: string
}

interface Order {
  id: string
  code: string
  promotion_snapshot: { code?: string; name?: string; discount_vnd?: number } | null
  status: string
  payment_status: string
  payment_method: string
  gross_subtotal_vnd: number
  batch_discount_vnd: number
  subtotal_vnd: number
  /** Voucher discount only; lot markdown is batch_discount_vnd. */
  discount_vnd: number
  ship_fee_vnd: number
  total_vnd: number
  placed_at: string
  note: string
  cancel_reason: string | null
  needs_reallocation: boolean
  customer_email: string
  customer_name: string | null
  customer_phone: string | null
  address_snapshot: Record<string, string>
  lines: Array<{ id: string; product_id: string; product_name: string; unit: string; quantity: string; unit_price_vnd: number; total_vnd: number; allocations: Allocation[] | null; history_allocations: Allocation[] | null }>
  delivery_note: string
  packing_ready: boolean
  payment: { paid_vnd: number; is_paid: boolean; method: string | null; reference: string | null; paid_at: string | null } | null
  refunds: Array<{ id: string; kind: 'COMPENSATION' | 'RETURN' | 'CANCEL'; return_id: string | null; amount_vnd: number; shipping_vnd: number; status: string; reason: string; created_at: string; reference: string | null; beneficiary_bank: string | null; beneficiary_account: string | null; beneficiary_name: string | null }>
  late_transfers: Array<{ id: string; amount_vnd: number; reference: string; received_at: string; refunded_at: string | null; refund_reference: string | null }>
  shipment: { carrier: string; tracking_code: string; courier_name: string; status: string; delivered_at: string | null } | null
  returns: Array<{ id: string; allocation_id: string; product_name: string; batch_code: string; warehouse_name: string; quantity: number; unit: string; status: string; reason: string; received_at: string; disposal_reason: string | null; refund_id: string | null; refundable_vnd: number }>
  movements: Array<{ id: string; type: string; quantity: string; on_hand_after: string; batch_code: string; occurred_at: string }>
  audit: Array<{ id: string; action: string; note: string; actor_email: string | null; created_at: string }>
}

interface Inv {
  batch_id: string
  batch_code: string
  product_id: string
  product_status: string
  warehouse_status: string
  available_qty: number
  quality_status: string
  publication_status: string
  safety_status: string
  is_expired: boolean
  expiry_date: string
}

const NEXT_ACTION: Record<string, { path: string; label: string }[]> = {
  PENDING: [{ path: 'confirm', label: 'Xác nhận đơn' }],
  CONFIRMED: [{ path: 'prepare', label: 'Bắt đầu chuẩn bị' }],
  PREPARING: [],
  SHIPPING: [
    { path: 'deliver', label: 'Xác nhận đã giao' },
    { path: 'delivery_failed', label: 'Giao thất bại' },
  ],
  DELIVERED: [{ path: 'complete', label: 'Hoàn tất đơn' }],
  DELIVERY_FAILED: [{ path: 'retry_delivery', label: 'Giao lại hàng đã xuất' }],
}

export default async function AdminOrderDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const cookie = await authCookie()
  const [o, inv, carriers, warehouses] = await Promise.all([
    serverFetch<Order>(`/admin/orders/${id}`, cookie),
    serverFetch<Inv[]>('/admin/inventory', cookie),
    serverFetch<Array<{ carrier: string }>>('/admin/orders/carriers', cookie),
    serverFetch<Array<{ id: string; name: string; status: string }>>('/admin/warehouses', cookie),
  ])
  if (!o) notFound()
  const addr = o.address_snapshot as Record<string, string>
  const sellable = new Map<string, Inv>()
  for (const i of inv ?? []) {
    if (i.quality_status !== 'PASS' || i.publication_status !== 'PUBLISHED' || i.safety_status !== 'NORMAL'
      || i.product_status !== 'ACTIVE' || i.warehouse_status !== 'ACTIVE' || i.is_expired || i.available_qty <= 0) continue
    if (i.available_qty > (sellable.get(i.batch_id)?.available_qty ?? 0)) sellable.set(i.batch_id, i)
  }
  const allAllocations = o.lines.flatMap((l) => (l.allocations ?? []).map((a) => ({ ...a, product_name: l.product_name, product_id: l.product_id })))
  const recalled = allAllocations.some((a) => a.status !== 'REPLACED' && a.safety_status === 'RECALLED')
  const refundedOrPending = o.refunds
    .filter((r) => ['PENDING', 'APPROVED', 'COMPLETED'].includes(r.status))
    .reduce((s, r) => s + r.amount_vnd, 0)
  const maxRefund = Math.max(0, (o.payment?.paid_vnd ?? 0) - refundedOrPending)
  const shippingRefunded = o.refunds.some((r) => r.shipping_vnd > 0 && r.status !== 'REJECTED')
  const shipBlock = o.payment_status === 'REFUNDED'
    ? 'Đơn đã hoàn đủ tiền — không thể xuất kho.'
    : o.payment_status === 'UNPAID' && o.payment_method === 'BANK_TRANSFER'
      ? 'Chưa xác nhận chuyển khoản — xác nhận thanh toán trước khi xuất kho.'
      : null
  const cod = codDue({ ...o, paid_vnd: o.payment?.paid_vnd ?? 0 })
  const promotionHint =
    o.promotion_snapshot?.name ??
    (maxRefund > 0 ? `Còn có thể hoàn ${vnd(maxRefund)}` : 'Không có hạn mức hoàn')
  const nextActions = (NEXT_ACTION[o.status] ?? []).filter((a) => a.path !== 'retry_delivery' || (!o.returns.length && !refundedOrPending && !recalled))
  const returnable = allAllocations.map((a) => ({ ...a, remaining: Math.round((Number(a.shipped_qty) - o.returns.filter((r) => r.allocation_id === a.id).reduce((sum, r) => sum + Number(r.quantity), 0)) * 1000) / 1000 })).filter((a) => a.remaining > 0)

  return (
    <div className="space-y-5 pb-4">
      {/* Printing goes to a print-only document route: the admin shell, filter bars and
          edit forms around this page must never reach paper. */}
      <PageHeader
        title={`Đơn ${o.code}`}
        breadcrumb={
          <Link href="/admin/don-hang" className="hover:text-brand-700 hover:underline">
            ← Đơn hàng
          </Link>
        }
        description={
          <span className="space-y-0.5">
            <span className="block">
              {o.customer_name ?? '—'} · {o.customer_email}
              {o.customer_phone && ` · ${o.customer_phone}`}
            </span>
            <span className="block">Đặt lúc {dateTimeVN(o.placed_at)}</span>
          </span>
        }
        actions={
          <>
            <StatusPill value={o.status} label={ORDER_STATUS[o.status] ?? o.status} />
            <StatusPill value={o.payment_status} label={PAYMENT_STATUS[o.payment_status] ?? o.payment_status} />
            <CopyButton value={o.code} label="Sao chép mã đơn" />
            <PrintButton href={`/admin/in/ban-hang/${o.id}`} label="In phiếu bán" />
            <PrintButton href={`/admin/in/giao-hang/${o.id}`} label="In phiếu giao" />
            <PrintButton href={`/admin/in/dong-goi/${o.id}`} label="In phiếu đóng gói" />
            {o.payment_status === 'PAID' && <PrintButton href={`/admin/in/thanh-toan/${o.id}`} label="In xác nhận thanh toán" />}
          </>
        }
      />

      {o.needs_reallocation && (
        <Alert tone="warning">
          Đơn đang cần đổi lô: phân bổ cũ không còn lô bán được (hết hạn, tạm giữ hoặc thu hồi). Chọn lô mới bên dưới trước khi chuẩn bị hàng.
        </Alert>
      )}
      {recalled && (
        <Alert tone="danger">
          Có lô trong đơn đã bị thu hồi. Liên hệ khách để đổi lô hoặc hoàn tiền; không xuất kho từ lô này.
        </Alert>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Tổng thanh toán" value={vnd(o.total_vnd)} icon="payment" tone="brand" hint={o.payment_method === 'COD' ? 'Thu khi nhận hàng' : 'Chuyển khoản'} />
        <Kpi label="Tiền hàng (giá gốc)" value={vnd(o.gross_subtotal_vnd)} icon="cart" tone="neutral" hint={`${o.lines.length} sản phẩm`} />
        <Kpi label="Phí giao" value={vnd(o.ship_fee_vnd)} icon="truck" tone="info" hint={o.shipment ? `${o.shipment.carrier || 'Chưa rõ ĐVVC'} · ${o.shipment.status}` : 'Chưa tạo vận đơn'} />
        <Kpi label="Giảm giá" value={o.batch_discount_vnd + o.discount_vnd > 0 ? `−${vnd(o.batch_discount_vnd + o.discount_vnd)}` : vnd(0)} icon="promotion" tone={o.discount_vnd + o.batch_discount_vnd > 0 ? 'success' : 'neutral'} hint={promotionHint} />
      </div>

      <section className="card-pad sticky bottom-3 z-20 flex flex-wrap items-center gap-2 shadow-sm">
        {nextActions.map((a) => (
          <Act key={a.path} path={`/admin/orders/${o.id}/${a.path}`} label={a.label} className="btn-primary" promptLabel={a.path === 'retry_delivery' ? 'Lý do giao lại (xác nhận hàng vẫn đang vận chuyển)' : undefined} promptField="note" />
        ))}
        {o.status === 'DELIVERY_FAILED' && (
          <Act
            path={`/admin/orders/${o.id}/close-failed`}
            label="Đóng đơn giao thất bại"
            className="btn-secondary"
            promptLabel="Lý do đóng đơn (chỉ khi đã nhận đủ hàng về kho)"
            promptField="reason"
            confirmText="Đơn sẽ chuyển sang Đã hủy. Hệ thống tạo phiếu hoàn tiền phần đã thu, nếu có."
          />
        )}
        {o.status === 'PREPARING' && !o.needs_reallocation && (shipBlock ? (
          <p className="hint">{shipBlock}</p>
        ) : o.packing_ready ? (
          <ShipForm orderId={o.id} carriers={carriers ?? []} />
        ) : (
          <p className="hint">Chưa đóng gói đủ: còn dòng chưa có lô hợp lệ đủ số lượng.</p>
        ))}
        {['PENDING', 'CONFIRMED', 'PREPARING'].includes(o.status) && (
          <Act path={`/admin/orders/${o.id}/cancel`} label="Hủy đơn" className="btn-ghost text-rose-700" promptLabel="Lý do hủy đơn" />
        )}
        {o.payment_status === 'UNPAID' && o.payment_method === 'BANK_TRANSFER' && !['CANCELLED', 'DELIVERY_FAILED'].includes(o.status) && (
          <Act
            path={`/admin/orders/${o.id}/payment`}
            label="Xác nhận đã chuyển khoản"
            className="btn-secondary"
            promptLabel="Mã tham chiếu chuyển khoản (bắt buộc):"
            promptField="reference"
            promptMinLength={1}
          />
        )}
        {o.payment_status === 'UNPAID' && o.payment_method === 'COD' && ['DELIVERED', 'COMPLETED'].includes(o.status) && (
          <Act
            path={`/admin/orders/${o.id}/payment`}
            label="Xác nhận đã thu tiền COD"
            className="btn-secondary"
            promptLabel="Mã tham chiếu thu tiền COD (có thể để trống):"
            promptField="reference"
            promptMinLength={0}
          />
        )}
        {o.shipment && (
          <span className="ml-auto flex items-center gap-1 text-xs text-ink-500">
            Vận đơn: {o.shipment.carrier || '—'} {o.shipment.tracking_code && `· ${o.shipment.tracking_code}`} · {o.shipment.status}
            {o.shipment.tracking_code && <CopyButton value={o.shipment.tracking_code} label="Sao chép mã vận đơn" />}
          </span>
        )}
      </section>

      <section className="card overflow-x-auto">
        <div className="card-pad pb-0">
          <SectionHeader
            title="Sản phẩm & phân bổ lô"
            hint="Mỗi dòng có thể tách từ nhiều lô; số giữ là đã khoá cho đơn, số xuất là đã trừ tồn."
            action={<Badge tone="neutral">{o.lines.length} dòng</Badge>}
          />
        </div>
        <table className="table-base">
          <thead>
            <tr>
              <th>Sản phẩm</th>
              <th className="text-right">SL</th>
              <th className="text-right">Đơn giá</th>
              <th className="text-right">Thành tiền</th>
              <th>Lô</th>
            </tr>
          </thead>
          <tbody>
            {o.lines.map((l) => (
              <tr key={l.id}>
                <td className="font-medium text-ink-900">{l.product_name}</td>
                <td className="text-right tabular-nums">
                  {qty(l.quantity)} {l.unit}
                </td>
                <td className="text-right tabular-nums">{vnd(l.unit_price_vnd)}</td>
                <td className="text-right font-medium tabular-nums">{vnd(l.total_vnd)}</td>
                <td className="text-xs">
                  {(l.allocations ?? []).map((a) => (
                    <div key={a.id} className="py-0.5">
                      <Link href={`/admin/lo-hang/${a.batch_id}`} className="font-mono text-brand-700 hover:underline">
                        {a.batch_code}
                      </Link>
                      <span className="text-ink-500">
                        {' · '}
                        {a.warehouse_name}
                        {' · giữ '}
                        {qty(a.reserved_qty)}
                        {' · xuất '}
                        {qty(a.shipped_qty)}
                        {' · HSD '}
                        {dateVN(a.expiry_date)}
                      </span>
                      {a.discount_vnd > 0 && <span className="text-ink-600">{` · giảm ${vnd(a.discount_vnd)}`}</span>}
                      {a.status !== 'ACTIVE' && <span className="text-ink-600">{` · ${STATUS_LABEL[a.status] ?? a.status}`}</span>}
                      {a.safety_status !== 'NORMAL' && (
                        <StatusPill value={a.safety_status} label={SAFETY_LABEL[a.safety_status]} />
                      )}
                    </div>
                  ))}
                  {(l.allocations ?? []).length === 0 && <span className="text-ink-400">Chưa phân bổ lô</span>}
                  {(l.history_allocations ?? []).length > 0 && (
                    <div className="mt-1 border-t border-ink-100 pt-1 text-ink-500">
                      <p className="font-medium">Lịch sử lô đã rời đơn</p>
                      {(l.history_allocations ?? []).map((a) => (
                        <div key={a.id} className="py-0.5">
                          <span className="font-mono">{a.batch_code}</span>
                          {` · ${STATUS_LABEL[a.status] ?? a.status} · đã xuất ${qty(a.shipped_qty)}`}
                        </div>
                      ))}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {['PENDING', 'CONFIRMED', 'PREPARING'].includes(o.status) && (
        <section className="card-pad">
          <ReallocateForm
            orderId={o.id}
            allocations={allAllocations}
            batches={Array.from(sellable.values(), (i) => ({ id: i.batch_id, code: i.batch_code, product_id: i.product_id, available_qty: i.available_qty }))}
          />
        </section>
      )}

      {['DELIVERY_FAILED', 'DELIVERED', 'COMPLETED'].includes(o.status) && (
        <section className="card-pad space-y-3">
          <SectionHeader title="Nhận hàng trả và cách ly" hint="Hàng trả không được cộng vào tồn bán. Chỉ ghi nhận sau khi kho đã nhận hàng thực tế." />
          {returnable.length > 0 && !!warehouses?.some((w) => w.status === 'ACTIVE') && (
            <CreateForm path={`/admin/orders/${o.id}/returns`} title="Lập phiếu nhận trả" submitLabel="Nhận vào kho cách ly" requestKeyField="request_key" fields={<>
              <Field name="allocation_id" label="Lô đã giao" required options={returnable.map((a) => ({ value: a.id, label: `${a.product_name} · ${a.batch_code} · Còn nhận ${a.remaining}` }))} />
              <Field name="warehouse_id" label="Kho thực nhận" required options={warehouses.filter((w) => w.status === 'ACTIVE').map((w) => ({ value: w.id, label: w.name }))} />
              <Field name="quantity" label="Số lượng thực nhận" type="number" step="0.001" required />
              <Field name="reason" label="Lý do / tình trạng hàng" required />
            </>} />
          )}
          {o.returns.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-ink-200 p-3 text-sm">
              <div><p className="font-medium">{r.product_name} · {r.batch_code} · {qty(Number(r.quantity))} {r.unit}</p>
                <p>{r.warehouse_name} · {dateTimeVN(r.received_at)} · {r.reason}</p>
                <p>{r.status === 'DISPOSED' ? `Đã tiêu hủy · ${r.disposal_reason}` : 'Đang cách ly'}</p></div>
              {r.status === 'QUARANTINED' && <Act path={`/admin/orders/${o.id}/returns/${r.id}/dispose`} label="Ghi nhận tiêu hủy" promptLabel="Lý do / biên bản tiêu hủy" promptField="reason" className="btn-secondary" />}
            </div>
          ))}
          {!o.returns.length && <p className="hint">Chưa có hàng trả về.</p>}
        </section>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="card-pad text-sm">
          <SectionHeader title="Giao hàng" hint="Địa chỉ chốt tại thời điểm đặt, không đổi theo hồ sơ khách." />
          <p className="font-medium text-ink-900">
            {addr.recipient_name} · {addr.phone}
          </p>
          <p className="text-ink-600">
            {[addr.street_detail, addr.ward, addr.district, addr.province].filter(Boolean).join(', ')}
          </p>
          {o.delivery_note && <p className="mt-1 whitespace-pre-wrap wrap-anywhere text-ink-800">Ghi chú giao hàng: {o.delivery_note}</p>}
          {o.note && o.note !== addr.note && <p className="mt-1 text-ink-600">Ghi chú: {o.note}</p>}
          <div className="mt-3 border-t border-ink-100 pt-3">
            <PatchForm
              path={`/admin/orders/${o.id}/shipment`}
              title="Thông tin vận chuyển"
              fields={
                <>
                  <Field label="Đơn vị vận chuyển" name="carrier" defaultValue={o.shipment?.carrier ?? ''} />
                  <Field label="Mã vận đơn" name="tracking_code" defaultValue={o.shipment?.tracking_code ?? ''} />
                  <Field label="Người giao" name="courier_name" defaultValue={o.shipment?.courier_name ?? ''} />
                  <Field label="Ghi chú" name="note" />
                </>
              }
            />
          </div>
        </section>

        <section className="card-pad text-sm">
          <SectionHeader title="Thanh toán" hint={o.payment_method === 'COD' ? 'Thanh toán khi nhận hàng' : 'Chuyển khoản ngân hàng'} />
          <dl className="space-y-1">
            <div className="flex justify-between">
              <dt className="text-ink-500">Tiền hàng</dt>
              <dd className="tabular-nums">{vnd(o.gross_subtotal_vnd)}</dd>
            </div>
            {o.batch_discount_vnd > 0 && (
              <div className="flex justify-between">
                <dt className="text-ink-500">Giảm giá theo lô</dt>
                <dd className="tabular-nums">−{vnd(o.batch_discount_vnd)}</dd>
              </div>
            )}
            {o.discount_vnd > 0 && (
              <div className="flex justify-between">
                <dt className="text-ink-500">Voucher {o.promotion_snapshot?.code ?? ''}</dt>
                <dd className="tabular-nums">−{vnd(o.discount_vnd)}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-ink-500">Phí giao</dt>
              <dd className="tabular-nums">{vnd(o.ship_fee_vnd)}</dd>
            </div>
            <div className="flex justify-between border-t border-ink-100 pt-1 font-semibold text-ink-900">
              <dt>Tổng</dt>
              <dd className="tabular-nums">{vnd(o.total_vnd)}</dd>
            </div>
            {(o.payment?.paid_vnd ?? 0) > 0 && (
              <div className="flex justify-between border-t border-ink-100 pt-1">
                <dt className="text-ink-500">Đã thu</dt>
                <dd className="tabular-nums">{vnd(o.payment!.paid_vnd)}</dd>
              </div>
            )}
            {cod > 0 && (
              <div className="flex justify-between font-medium text-ink-900">
                <dt>Còn thu khi giao</dt>
                <dd className="tabular-nums">{vnd(cod)}</dd>
              </div>
            )}
          </dl>
          <p className="mt-2 text-ink-600">
            {o.payment_method === 'COD' ? 'Thanh toán khi nhận hàng' : 'Chuyển khoản'}
            {o.payment?.is_paid && o.payment.reference && ` · tham chiếu ${o.payment.reference}`}
            {o.payment?.is_paid && o.payment.paid_at && ` · lúc ${dateTimeVN(o.payment.paid_at)}`}
          </p>
          {o.refunds.length > 0 && (
            <ul className="mt-3 space-y-1.5 border-t border-ink-100 pt-3 text-xs">
              {o.refunds.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium tabular-nums">{vnd(r.amount_vnd)}</span>
                  <span className="text-ink-600">{REFUND_KIND[r.kind] ?? r.kind}{r.shipping_vnd > 0 ? ' · gồm phí ship' : ''}</span>
                  <span className="text-ink-600">
                    {r.beneficiary_account
                      ? `Nhận về: ${r.beneficiary_name ?? '—'} · ${r.beneficiary_bank ?? '—'} · ${r.beneficiary_account}`
                      : 'Chưa có tài khoản nhận tiền'}
                  </span>
                  <StatusPill value={r.status} />
                  <span className="text-ink-600">{r.reason}</span>
                  {r.reference && <span className="text-ink-600">Mã giao dịch {r.reference}</span>}
                  {r.status === 'PENDING' && (
                    <>
                      <Act path={`/admin/refunds/${r.id}/approve`} label="Duyệt" className="btn-ghost btn-sm" />
                      <Act path={`/admin/refunds/${r.id}/reject`} label="Từ chối" className="btn-ghost btn-sm text-rose-700" />
                    </>
                  )}
                  {r.status === 'APPROVED' && <Act path={`/admin/refunds/${r.id}/complete`} label="Đã chuyển tiền" className="btn-ghost btn-sm"
                    promptLabel="Tham chiếu giao dịch hoàn tiền" promptField="reference" promptMinLength={3} />}
                </li>
              ))}
            </ul>
          )}
          {o.payment_status !== 'UNPAID' && maxRefund > 0 && (
            <div className="mt-3 border-t border-ink-100 pt-3">
              <RefundForm
                orderId={o.id}
                maxAmount={maxRefund}
                returns={o.returns.map((r) => ({ id: r.id, product_name: r.product_name, batch_code: r.batch_code, quantity: String(r.quantity), refund_id: r.refund_id, refundable_vnd: r.refundable_vnd }))}
                shippingFee={o.ship_fee_vnd}
                shippingRefundable={!shippingRefunded && o.ship_fee_vnd > 0}
              />
            </div>
          )}
        </section>
      </div>

      {o.status === 'CANCELLED' && o.payment_method === 'BANK_TRANSFER' && (
        <section className="card-pad space-y-3">
          <SectionHeader title="Chuyển khoản đến muộn" hint="Đối chiếu tiền nhận sau hủy và xác nhận giao dịch hoàn theo sao kê ngân hàng." />
          {(o.late_transfers ?? []).map((t) => (
            <div key={t.id} className="flex flex-wrap items-center gap-2 border-b border-ink-100 pb-2 text-sm">
              <strong>{vnd(t.amount_vnd)}</strong> <span>{t.reference} · {dateTimeVN(t.received_at)}</span>
              {t.refunded_at ? <span>Đã hoàn · {t.refund_reference} · {dateTimeVN(t.refunded_at)}</span> :
                <Act path={`/admin/late-transfers/${t.id}/refund`} label="Xác nhận đã hoàn" className="btn-secondary btn-sm"
                  promptLabel="Tham chiếu giao dịch hoàn tiền" promptField="reference" promptMinLength={3} />}
            </div>
          ))}
          <CreateForm path={`/admin/orders/${o.id}/late-transfers`} title="Ghi nhận chuyển khoản đến muộn"
            localDateTimeFields={['received_at']}
            fields={<>
              <Field label="Tiền thực nhận (₫)" name="amount_vnd" type="number" required />
              <Field label="Tham chiếu trên sao kê" name="reference" required />
              <Field label="Thời điểm nhận theo giờ Việt Nam" name="received_at" type="datetime-local" required />
              <Field label="Lý do ghi nhận" name="reason" required />
            </>} />
        </section>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="card-pad text-sm">
          <SectionHeader title="Biến động kho của đơn" hint="Xuất kho trừ tồn theo lô, ghi lại tồn sau mỗi lần." />
          {o.movements.length === 0 ? (
            <EmptyState title="Chưa xuất kho" hint="Đơn chưa phát sinh phiếu xuất nào." icon="warehouse" />
          ) : (
            <ul className="space-y-1">
              {o.movements.map((m) => (
                <li key={m.id} className="text-ink-700">
                  <span className="text-xs text-ink-500">{dateTimeVN(m.occurred_at)}</span> · <span className="font-mono">{m.batch_code}</span> · {m.type}{' '}
                  <span className="tabular-nums">{qty(m.quantity)}</span> → tồn <span className="tabular-nums">{qty(m.on_hand_after)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card-pad text-sm">
          <SectionHeader title="Lịch sử thao tác" hint="Ai làm gì, khi nào — phục vụ đối soát." />
          <ul className="space-y-1">
            {o.audit.map((a) => (
              <li key={a.id} className="text-ink-700">
                <span className="text-xs text-ink-500">{dateTimeVN(a.created_at)}</span> {a.action}
                {a.note && ` · ${a.note}`} {a.actor_email && <span className="text-xs text-ink-500">({a.actor_email})</span>}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}

export const dynamic = 'force-dynamic'
