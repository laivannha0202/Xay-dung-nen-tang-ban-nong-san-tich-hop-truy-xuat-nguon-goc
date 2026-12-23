import { lineAmountVnd } from '@agrimarket/core'
import { txq, type Tx } from '../db.js'

/**
 * Money owed back for each return receipt of an order: the net price actually paid for the returned
 * quantity (after batch markdown) less its share of the voucher. Computed cumulatively in receipt
 * order, so returning everything adds up to exactly the merchandise paid, with no rounding drift.
 */
export async function returnEntitlements(c: Tx, orderId: string): Promise<Map<string, number>> {
  const [order] = await txq<{ goods_paid: number }>(c,
    `SELECT GREATEST(subtotal_vnd - discount_vnd, 0) AS goods_paid FROM orders WHERE id=$1`, [orderId])
  const allocations = await txq<{ id: string; shipped_qty: number; unit_price_vnd: number; discount_vnd: number }>(c,
    `SELECT a.id, a.shipped_qty, a.unit_price_vnd, a.discount_vnd FROM order_line_allocations a
       JOIN order_lines l ON l.id=a.order_line_id WHERE l.order_id=$1 AND a.shipped_qty>0`, [orderId])
  const returns = await txq<{ id: string; allocation_id: string; quantity: number }>(c,
    `SELECT id, allocation_id, quantity FROM order_returns WHERE order_id=$1 ORDER BY received_at, id`, [orderId])
  const net = new Map(allocations.map((a) => [a.id, {
    value: lineAmountVnd(a.shipped_qty, a.unit_price_vnd) - a.discount_vnd, qty: a.shipped_qty,
  }]))
  const totalNet = [...net.values()].reduce((sum, a) => sum + a.value, 0)
  const entitlements = new Map<string, number>()
  let returned = 0
  let allotted = 0
  for (const r of returns) {
    const a = net.get(r.allocation_id)
    if (a) returned += (a.value * r.quantity) / a.qty
    const cumulative = totalNet > 0 ? Math.round((order!.goods_paid * returned) / totalNet) : 0
    entitlements.set(r.id, cumulative - allotted)
    allotted = cumulative
  }
  return entitlements
}

/** Call after locking the order row so checkout, cancellation and refund actions serialize. */
export async function refundTotals(c: Tx, orderId: string) {
  const [totals] = await txq<{ paid: number; reserved: number; refunded: number }>(c, `
    SELECT
      (SELECT COALESCE(SUM(amount_vnd),0) FROM payments WHERE order_id=$1 AND status='PAID') AS paid,
      COALESCE(SUM(amount_vnd) FILTER (WHERE status IN ('PENDING','APPROVED','COMPLETED')),0) AS reserved,
      COALESCE(SUM(amount_vnd) FILTER (WHERE status='COMPLETED'),0) AS refunded
    FROM refund_requests WHERE order_id=$1`, [orderId])
  return totals!
}
