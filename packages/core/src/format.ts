import type { ProductDetail } from './types'

/** The cheapest published lot is a starting price, not a guarantee of FIFO allocation. */
export function productPrice(product: ProductDetail) {
  const discount = product.public_batches.reduce((max, batch) => Math.max(max, batch.discount_percent ?? 0), 0)
  const listed = product.base_price_vnd
  return { listed, discount, from: afterMarkdownVnd(listed, discount) }
}

/**
 * Line amount for `qty` × unit price, in VND, half-up on the thousandth of a unit.
 * Quantities are numeric(12,3), so `qty` is exact in thousandths: 1,005 kg × 32.500 = 32.663.
 * `Math.round(qty * price)` on floats drifts by one dong (1.005 × 32500 = 32662.4999…).
 */
export function lineAmountVnd(qty: number, unitPriceVnd: number): number {
  return Math.floor((Math.round(qty * 1000) * unitPriceVnd + 500) / 1000)
}

/** Gross amount after a batch markdown of `percent`, half-up in integer VND. */
export function afterMarkdownVnd(grossVnd: number, percent: number): number {
  return Math.floor((grossVnd * (100 - percent) + 50) / 100)
}

/** Refund request state as the customer sees it. */
export const REFUND_STATUS: Record<string, string> = {
  PENDING: 'Chờ xử lý',
  APPROVED: 'Đã duyệt',
  COMPLETED: 'Đã hoàn tiền',
  REJECTED: 'Từ chối',
}

/** Customer review visibility: a hidden review was moderated away, it is not awaiting approval. */
export const REVIEW_STATUS: Record<string, string> = {
  VISIBLE: 'Đã hiển thị',
  HIDDEN: 'Đã ẩn',
}

/** Money and quantity are formatted identically on the website and the app. */
export const vnd = (n: number | string | null | undefined): string =>
  `${Math.round(Number(n ?? 0)).toLocaleString('vi-VN')}₫`

export const qty = (n: number | string | null | undefined): string => {
  const v = Number(n ?? 0)
  return Number.isInteger(v) ? String(v) : v.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
}

/**
 * Order money as the API states it, every part on its own line:
 * gross (list price) − lot markdown = subtotal; subtotal − voucher + shipping = total.
 * `discount_vnd` is the voucher alone; the lot markdown is `batch_discount_vnd`.
 */
export function orderAmounts(order: {
  gross_subtotal_vnd: number | string
  batch_discount_vnd: number | string
  subtotal_vnd: number | string
  discount_vnd: number | string
  ship_fee_vnd: number | string
  total_vnd: number | string
}) {
  return {
    gross_vnd: Math.round(Number(order.gross_subtotal_vnd)),
    lot_vnd: Math.round(Number(order.batch_discount_vnd)),
    subtotal_vnd: Math.round(Number(order.subtotal_vnd)),
    voucher_vnd: Math.round(Number(order.discount_vnd)),
    ship_vnd: Math.round(Number(order.ship_fee_vnd)),
    total_vnd: Math.round(Number(order.total_vnd)),
  }
}

/**
 * One order line: gross is list price × quantity; `total_vnd` is what the shopper pays for the
 * line after lot markdown. The difference is the lot markdown on that line.
 */
export function orderLineTotals(line: { quantity: number | string; unit_price_vnd: number; total_vnd: number }) {
  const gross = lineAmountVnd(Number(line.quantity), line.unit_price_vnd)
  return { gross_vnd: gross, lot_vnd: gross - line.total_vnd, net_vnd: line.total_vnd }
}

/**
 * What the courier may still collect on delivery. Zero for a paid order, and zero for a
 * cancelled or failed one: money is never collected for goods that will not be handed over.
 * `paid_vnd` must be the sum of every PAID receipt, not one arbitrary row.
 */
export function codDue(order: {
  payment_method: string
  status: string
  total_vnd: number | string
  paid_vnd?: number | string | null
}): number {
  if (order.payment_method !== 'COD') return 0
  if (order.status === 'CANCELLED' || order.status === 'DELIVERY_FAILED') return 0
  return Math.max(0, Math.round(Number(order.total_vnd ?? 0)) - Math.round(Number(order.paid_vnd ?? 0)))
}

/** Step for a quantity stepper: 0,5 for kg/lít, whole packs for bó/gói/hộp/quả/nải/chai. */
export const qtyStep = (unit: string): number =>
  ({ kg: 0.5, g: 1, gram: 1, 'lít': 0.5, lit: 0.5, ml: 1 } as Record<string, number>)[unit.trim().toLowerCase()] ?? 1

export const dateVN = (v: string | null | undefined): string =>
  v
    ? new Date(v).toLocaleDateString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : '—'

/** Short day/month label for chart axes. */
export const dayVN = (v: string | null | undefined): string =>
  v ? new Date(v).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit' }) : '—'

export const dateTimeVN = (v: string | null | undefined): string =>
  v
    ? new Date(v).toLocaleString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—'

/** Order lifecycle wording shared by every client. */
export const ORDER_STATUS: Record<string, string> = {
  PENDING: 'Chờ xác nhận',
  CONFIRMED: 'Đã xác nhận',
  PREPARING: 'Đang chuẩn bị',
  SHIPPING: 'Đang giao',
  DELIVERED: 'Đã giao',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
  DELIVERY_FAILED: 'Giao thất bại',
}

export const PAYMENT_STATUS: Record<string, string> = {
  UNPAID: 'Chưa thanh toán',
  PAID: 'Đã thanh toán',
  PARTIALLY_REFUNDED: 'Hoàn một phần',
  REFUNDED: 'Đã hoàn tiền',
}

export const PAYMENT_METHOD: Record<string, string> = {
  COD: 'Thanh toán khi nhận hàng (COD)',
  BANK_TRANSFER: 'Chuyển khoản ngân hàng',
}

/** The steps a customer sees on the tracking timeline, in order. */
export const ORDER_TIMELINE: Array<{ key: string; label: string }> = [
  { key: 'PENDING', label: 'Đặt hàng' },
  { key: 'CONFIRMED', label: 'Xác nhận' },
  { key: 'PREPARING', label: 'Chuẩn bị hàng' },
  { key: 'SHIPPING', label: 'Đang giao' },
  { key: 'DELIVERED', label: 'Đã giao' },
  { key: 'COMPLETED', label: 'Hoàn tất' },
]

export const ACTIVITY_LABEL: Record<string, string> = {
  TILLING: 'Làm đất',
  SOWING: 'Gieo trồng',
  FERTILIZING: 'Bón phân',
  PESTICIDE: 'Phun thuốc BVTV',
  IRRIGATION: 'Tưới nước',
  PRUNING: 'Tỉa cành',
  HARVEST: 'Thu hoạch',
  OTHER: 'Khác',
}

export const COMPLAINT_TYPE: Record<string, string> = {
  QUALITY: 'Chất lượng',
  DAMAGED: 'Hư hỏng',
  WRONG_ITEM: 'Sai hàng',
  SUSPECTED_FAKE: 'Nghi hàng giả',
  OTHER: 'Khác',
}

export const COMPLAINT_STATUS: Record<string, string> = {
  NEW: 'Mới',
  PROCESSING: 'Đang xử lý',
  RESOLVED: 'Đã giải quyết',
  CLOSED: 'Đã đóng',
}

export const QUALITY_STATUS: Record<string, string> = {
  PENDING: 'Chờ kiểm nghiệm',
  PASS: 'Đạt',
  FAIL: 'Không đạt',
}

export const PUBLICATION_STATUS: Record<string, string> = {
  DRAFT: 'Nháp',
  PUBLISHED: 'Đã công khai',
  UNPUBLISHED: 'Ngừng công khai',
}

export const SAFETY_STATUS: Record<string, string> = {
  NORMAL: 'Bình thường',
  HOLD: 'Tạm giữ',
  RECALLED: 'Thu hồi',
}

export const RECALL_SEVERITY: Record<string, string> = {
  LOW: 'Thấp',
  MEDIUM: 'Trung bình',
  HIGH: 'Nghiêm trọng',
}

/** Free shipping threshold promised on the storefront, in VND. */
export const FREE_SHIPPING_FROM_VND = 500_000
