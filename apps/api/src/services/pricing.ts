import { createHash } from 'node:crypto'
import { z } from 'zod'
import { q, tx, txq, type Tx } from '../db.js'
import { AppError, errors } from '../lib/errors.js'
import { afterMarkdownVnd, lineAmountVnd } from '@agrimarket/core'
import { MAX_ORDER_VND, SELLABLE_SQL, quantityAllowed, roundQty } from './invariants.js'
import {
  discountFor,
  promotionByCode,
  promotionReason,
  promotionState,
  type PromotionState,
} from './promotions.js'

export interface ItemInput {
  product_id: string
  quantity: number
}

export interface PlannedAllocation {
  warehouse_id: string
  batch_id: string
  batch_code: string
  expiry_date: string
  qty: number
  unit_price_vnd: number
  /** Qty × unit price before the batch markdown. */
  gross_vnd: number
  discount_vnd: number
  discount_percent: number
}

export interface PlannedLine {
  product_id: string
  sku: string
  product_name: string
  unit: string
  quantity: number
  unit_price_vnd: number
  total_vnd: number
  allocations: PlannedAllocation[]
}

export interface Quote {
  lines: PlannedLine[]
  /** Goods before any batch markdown. */
  gross_subtotal_vnd: number
  /** Sum of per-batch markdowns. `subtotal_vnd = gross_subtotal_vnd - batch_discount_vnd`. */
  batch_discount_vnd: number
  /** Goods after batch markdown, before the voucher. Voucher eligibility is judged on this. */
  subtotal_vnd: number
  promotion_discount_vnd: number
  ship_fee_vnd: number
  total_vnd: number
  promotion: { id: string; code: string; name: string } | null
  /** Set when the typed/picked code cannot be used: the quote still prices the goods. */
  promotion_error: { code: string; state: PromotionState; reason: string } | null
  version: string
}

export const FREE_SHIP_THRESHOLD_VND = 500_000
export const BASE_SHIP_FEE_VND = 20_000

/** Intra-province flat fee: 20.000₫, waived from 500.000₫ of goods. */
export function shipFeeFor(subtotal: number): number {
  return subtotal >= FREE_SHIP_THRESHOLD_VND ? 0 : BASE_SHIP_FEE_VND
}

export async function allocationStrategy(c: Tx | null): Promise<'FIFO' | 'FEFO'> {
  const row = c
    ? await txq<{ value: string }>(c, `SELECT value FROM settings WHERE key='allocation_strategy'`)
    : await q<{ value: string }>(`SELECT value FROM settings WHERE key='allocation_strategy'`)
  return row[0]?.value === 'FEFO' ? 'FEFO' : 'FIFO'
}

interface StockRow {
  product_id: string
  warehouse_id: string
  batch_id: string
  batch_code: string
  expiry_date: string
  available: number
  discount_percent: number
}

/**
 * Reads all lines in one lock order. P1 = FIFO by earliest stock receipt
 * (code as tie-break); P2 = FEFO by expiry. Always filters sellable batches first.
 * With `lock`, rows are locked for update inside the caller's transaction.
 */
async function stockByProduct(
  c: Tx,
  productIds: string[],
  strategy: 'FIFO' | 'FEFO',
  lock: boolean,
) {
  const order = strategy === 'FEFO'
    ? 'b.expiry_date ASC, b.code ASC'
    : 'i.received_at ASC NULLS LAST, b.code ASC'
  const rows = await txq<StockRow>(
    c,
    `SELECT b.product_id, i.warehouse_id, i.batch_id, b.code AS batch_code, b.expiry_date,
            (i.on_hand_qty - i.reserved_qty) AS available,
            COALESCE(bp.discount_percent, 0) AS discount_percent
       FROM inventory i
       JOIN batches b ON b.id = i.batch_id
       JOIN products p ON p.id = b.product_id
       LEFT JOIN batch_promotions bp
              ON bp.batch_id = b.id AND bp.status = 'ACTIVE'
             AND now() BETWEEN bp.starts_at AND bp.ends_at
     WHERE b.product_id = ANY($1::uuid[]) AND ${SELLABLE_SQL}
      ORDER BY b.product_id, ${order}, i.warehouse_id
      ${lock ? 'FOR UPDATE OF i' : ''}`,
    [productIds],
  )
  const grouped = new Map<string, StockRow[]>()
  for (const row of rows) {
    const group = grouped.get(row.product_id)
    if (group) group.push(row)
    else grouped.set(row.product_id, [row])
  }
  return grouped
}

export interface PricedItem {
  product_id: string
  quantity: number
}

/**
 * Builds a quote: server-side price, per-batch allocation plan and totals.
 * No inventory is reserved here; this is safe to call for preview.
 *
 * `lock = false` is for read-only lookups (the voucher wallet): the same prices and batch
 * allocation, but no row locks held while the shopper browses, since nothing is reserved.
 */
export async function buildQuote(
  c: Tx,
  items: PricedItem[],
  promotionCode: string | null,
  lock = true,
): Promise<Quote> {
  const ids = items.map((item) => item.product_id.toLowerCase())
  if (new Set(ids).size !== ids.length) throw errors.invalid('Mỗi sản phẩm chỉ được có một dòng trong giỏ hàng.')
  const strategy = await allocationStrategy(c)
  if (lock) {
    // Lock batches before inventory and re-read eligibility after any wait.
    await txq(c, `SELECT id FROM batches WHERE product_id=ANY($1::uuid[]) ORDER BY id FOR SHARE`, [ids])
  }
  const products = await txq<{
    id: string; sku: string; name: string; unit: string; base_price_vnd: number; status: string
  }>(c, `SELECT id, sku, name, unit, base_price_vnd, status FROM products WHERE id = ANY($1::uuid[]) ORDER BY id
         ${lock ? 'FOR SHARE' : ''}`, [ids])
  if (products.length !== ids.length) throw errors.invalid('Sản phẩm không tồn tại trong giỏ hàng.')
  const quantities = new Map(items.map((item, index) => [ids[index]!, item.quantity]))
  const available = await stockByProduct(c, ids, strategy, lock)
  const lines: PlannedLine[] = []
  const shortages: { product_name: string; requested: number; available: number }[] = []

  for (const p of products) {
    const quantity = quantities.get(p.id)!
    if (roundQty(quantity) === 0) throw errors.invalid('Số lượng quá nhỏ.')
    if (p.status !== 'ACTIVE') {
      throw errors.conflict('PRODUCT_UNAVAILABLE', `Sản phẩm "${p.name}" đã ngừng kinh doanh.`)
    }
    if (!quantityAllowed(p.unit, quantity)) {
      throw errors.invalid(`Số lượng "${p.name}" phải là bội số nguyên theo ${p.unit} (hoặc dùng kg).`)
    }

    const stock = available.get(p.id) ?? []
    let remaining = roundQty(quantity)
    const allocations: PlannedAllocation[] = []
    for (const s of stock) {
      if (remaining <= 0) break
      const take = Math.min(remaining, s.available)
      if (take <= 0) continue
      const gross = lineAmountVnd(take, p.base_price_vnd)
      const net = afterMarkdownVnd(gross, s.discount_percent)
      allocations.push({
        warehouse_id: s.warehouse_id,
        batch_id: s.batch_id,
        batch_code: s.batch_code,
        expiry_date: s.expiry_date,
        qty: take,
        unit_price_vnd: p.base_price_vnd,
        gross_vnd: gross,
        discount_vnd: gross - net,
        discount_percent: s.discount_percent,
      })
      remaining = roundQty(remaining - take)
    }
    if (remaining > 0) {
      shortages.push({ product_name: p.name, requested: quantity, available: roundQty(quantity - remaining) })
      continue
    }

    lines.push({
      product_id: p.id,
      sku: p.sku,
      product_name: p.name,
      unit: p.unit,
      quantity: roundQty(quantity),
      unit_price_vnd: p.base_price_vnd,
      total_vnd: allocations.reduce((s, a) => s + (a.gross_vnd - a.discount_vnd), 0),
      allocations,
    })
  }

  // A partial basket must never be quoted as if it were complete: the shopper asked for goods
  // that cannot be allocated, so the whole preview fails with the exact shortage.
  if (shortages.length > 0) throw errors.outOfStock(shortages)

  const subtotal = lines.reduce((s, l) => s + l.total_vnd, 0)
  const grossSubtotal = lines.reduce((s, l) => s + l.allocations.reduce((g, a) => g + a.gross_vnd, 0), 0)

  let promotionDiscount = 0
  let promotion: Quote['promotion'] = null
  // A voucher the shopper typed or picked must never sink the whole quote: the quote comes
  // back with the reason so the checkout can say why, and the total stays honest (no discount).
  let promotionError: Quote['promotion_error'] = null
  if (promotionCode) {
    const pr = await promotionByCode(c, promotionCode)
    const state = pr ? promotionState(pr, subtotal) : 'INVALID'
    if (pr && state === 'AVAILABLE') {
      promotionDiscount = discountFor(pr.type, pr.value, subtotal)
      promotion = { id: pr.id, code: pr.code, name: pr.name }
    } else {
      const reason = pr ? promotionReason(pr, state, subtotal) : `Mã "${promotionCode}" không tồn tại.`
      promotionError = { code: promotionCode.toUpperCase(), state, reason }
    }
  }

  const shipFee = shipFeeFor(subtotal)
  const total = Math.max(0, subtotal - promotionDiscount) + shipFee
  // int columns are the ceiling: refuse to quote what the order row could not store.
  // Gross bounds every line and allocation amount, which can exceed the discounted total.
  if (Math.max(total, grossSubtotal) > MAX_ORDER_VND) {
    throw errors.invalid(`Giá trị đơn hàng vượt ${MAX_ORDER_VND.toLocaleString('vi-VN')}₫. Vui lòng chia thành nhiều đơn.`)
  }
  // The version changes whenever any money-bearing input changes — including which voucher
  // was applied, so swapping a voucher of equal value still forces a confirm against it.
  const version = quoteVersion({ lines, subtotal, promotionDiscount, shipFee, total, promotionId: promotion?.id ?? null })

  return {
    lines,
    gross_subtotal_vnd: grossSubtotal,
    batch_discount_vnd: grossSubtotal - subtotal,
    subtotal_vnd: subtotal,
    promotion_discount_vnd: promotionDiscount,
    ship_fee_vnd: shipFee,
    total_vnd: total,
    promotion,
    promotion_error: promotionError,
    version,
  }
}

function quoteVersion(t: {
  lines: PlannedLine[]
  subtotal: number
  promotionDiscount: number
  shipFee: number
  total: number
  promotionId?: string | null
}): string {
  // Equal totals must not allow a different basket or a different advertised lot.
  const hash = createHash('sha256')
  for (const line of t.lines) {
    hash.update(`${line.product_id}:${line.quantity}:${line.unit_price_vnd}|`)
    for (const lot of line.allocations) hash.update(`${lot.batch_id}:${lot.qty}:${lot.discount_vnd}|`)
  }
  return hash.update(`${t.subtotal}|${t.promotionDiscount}|${t.shipFee}|${t.total}|${t.promotionId ?? ''}`)
    .digest('hex')
    .slice(0, 32)
}

export const orderItemsSchema = z.object({
  items: z
    .array(z.object({ product_id: z.string().uuid(), quantity: z.number().positive().max(100000) }))
    .min(1, 'Giỏ hàng trống')
    .max(50),
  promotion_code: z.string().trim().max(64).nullish(),
})

export async function nextOrderCode(c: Tx): Promise<string> {
  // Atomic per-year counter: COUNT(*)+1 collides once a row is cancelled/deleted
  // and is racy under concurrency.
  const row = await txq<{ n: number }>(
    c,
    `INSERT INTO code_sequences (kind, year, last_value) VALUES ('order', $1, 1)
     ON CONFLICT (kind, year) DO UPDATE SET last_value = code_sequences.last_value + 1
     RETURNING last_value AS n`,
    [new Date().getFullYear()],
  )
  const seq = String(row[0]?.n ?? 1).padStart(4, '0')
  return `AGM-${new Date().getFullYear()}-${seq}`
}

export async function allocateAndReserve(
  c: Tx,
  orderId: string,
  quote: Quote,
): Promise<void> {
  for (const line of quote.lines) {
    const lineRow = await txq<{ id: string }>(
      c,
      `INSERT INTO order_lines (order_id, product_id, product_name, sku, unit, unit_price_vnd, quantity, total_vnd)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [orderId, line.product_id, line.product_name, line.sku, line.unit, line.unit_price_vnd, line.quantity, line.total_vnd],
    )
    const lineId = lineRow[0]!.id
    for (const a of line.allocations) {
      // Conditional update is the real guard against overselling (DB-level, not app-level).
      const upd = await txq(
        c,
        `UPDATE inventory
            SET reserved_qty = reserved_qty + $3, updated_at = now()
          WHERE warehouse_id = $1 AND batch_id = $2 AND on_hand_qty - reserved_qty >= $3
          RETURNING on_hand_qty, reserved_qty`,
        [a.warehouse_id, a.batch_id, a.qty],
      )
      if (upd.length === 0) {
        throw errors.outOfStock([{ product_name: line.product_name, requested: line.quantity, available: 0 }])
      }
      await txq(
        c,
        `INSERT INTO order_line_allocations
           (order_line_id, warehouse_id, batch_id, reserved_qty, shipped_qty, unit_price_vnd, discount_vnd, status)
         VALUES ($1,$2,$3,$4,0,$5,$6,'ACTIVE')`,
        [lineId, a.warehouse_id, a.batch_id, a.qty, a.unit_price_vnd, a.discount_vnd],
      )
    }
  }
}

export async function releaseReservation(c: Tx, warehouseId: string, batchId: string, quantity: number) {
  const rows = await txq(c,
    `UPDATE inventory SET reserved_qty=reserved_qty-$3, updated_at=now()
      WHERE warehouse_id=$1 AND batch_id=$2 AND reserved_qty >= $3 RETURNING batch_id`,
    [warehouseId, batchId, quantity])
  if (rows.length === 0) {
    throw errors.conflict('INVENTORY_MISMATCH', 'Tồn giữ chỗ không khớp với phân bổ. Cần đối soát kho.')
  }
}

export async function releaseAllocations(
  c: Tx, orderId: string, newStatus: 'RELEASED' | 'NEEDS_REALLOCATION' | 'CANCELLED', batchId: string | null = null,
) {
  const allocs = await txq<{ id: string; warehouse_id: string; batch_id: string; reserved_qty: number }>(
    c,
    `SELECT a.id, a.warehouse_id, a.batch_id, a.reserved_qty
       FROM order_line_allocations a JOIN order_lines l ON l.id = a.order_line_id
      WHERE l.order_id = $1 AND a.status = 'ACTIVE' AND a.shipped_qty = 0 AND a.reserved_qty > 0
        AND ($2::uuid IS NULL OR a.batch_id=$2)
      ORDER BY a.batch_id, a.warehouse_id, a.id
      FOR UPDATE OF a`,
    [orderId, batchId],
  )
  for (const a of allocs) {
    await releaseReservation(c, a.warehouse_id, a.batch_id, a.reserved_qty)
    await txq(c, `UPDATE order_line_allocations SET status = $2 WHERE id = $1`, [a.id, newStatus])
  }
  return allocs.length
}

export async function audit(
  c: Tx | null,
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  reason = '',
  before: unknown = null,
  after: unknown = null,
) {
  const sql = `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, before, after, reason)
               VALUES ($1,$2,$3,$4,$5,$6,$7)`
  const params = [actorId, action, entityType, entityId,
    before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, reason]
  if (c) await txq(c, sql, params)
  else await q(sql, params)
}

export async function batchEvent(
  c: Tx,
  batchId: string,
  type: string,
  title: string,
  description = '',
  actorId: string | null = null,
  meta: Record<string, unknown> = {},
) {
  await txq(
    c,
    `INSERT INTO batch_events (batch_id, type, title, description, actor_id, meta)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [batchId, type, title, description, actorId, JSON.stringify(meta)],
  )
}

export { tx, q, txq }
export type { Tx }
