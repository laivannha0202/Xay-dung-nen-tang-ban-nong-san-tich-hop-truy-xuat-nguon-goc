import { q, tx, txq } from '../db.js'
import { TODAY } from './invariants.js'
import { cancelOrder } from './orderCancellation.js'
import { audit, releaseAllocations } from './pricing.js'

/**
 * Housekeeping a shop does every day, so reserved produce is never stuck:
 * 1. cancel bank-transfer orders not paid by the deadline stored on the order (a later transfer is still recorded
 *    through the late-transfer flow and refunded);
 * 2. release reservations on lots that expired and flag those orders for another lot.
 * Each order is handled in its own transaction and re-checked under its row lock.
 */
export async function runMaintenance() {
  const overdueWhere = `payment_method='BANK_TRANSFER' AND payment_status='UNPAID' AND total_vnd>0
    AND status IN ('PENDING','CONFIRMED') AND pay_before < now()`
  let cancelled = 0
  for (const { id } of await q<{ id: string }>(`SELECT id FROM orders WHERE ${overdueWhere}`)) {
    await tx(async (c) => {
      if (!(await txq(c, `SELECT id FROM orders WHERE id=$1 AND ${overdueWhere} FOR UPDATE`, [id])).length) return
      await cancelOrder(c, id, null, 'Quá hạn chuyển khoản, chưa nhận được tiền.', null)
      cancelled++
    })
  }

  const expired = await q<{ order_id: string; batch_id: string }>(
    `SELECT DISTINCT o.id AS order_id, b.id AS batch_id FROM order_line_allocations a
       JOIN order_lines l ON l.id=a.order_line_id JOIN orders o ON o.id=l.order_id JOIN batches b ON b.id=a.batch_id
      WHERE a.status='ACTIVE' AND a.shipped_qty=0 AND a.reserved_qty>0
        AND o.status IN ('PENDING','CONFIRMED','PREPARING') AND b.expiry_date < ${TODAY}`)
  let released = 0
  for (const { order_id, batch_id } of expired) {
    await tx(async (c) => {
      const open = await txq(c, `SELECT id FROM orders WHERE id=$1 AND status IN ('PENDING','CONFIRMED','PREPARING') FOR UPDATE`, [order_id])
      if (!open.length || !(await releaseAllocations(c, order_id, 'NEEDS_REALLOCATION', batch_id))) return
      await txq(c, `UPDATE orders SET needs_reallocation=true, updated_at=now() WHERE id=$1`, [order_id])
      await audit(c, null, 'order.batch_expired', 'order', order_id, 'Lô giữ chỗ đã hết hạn.', null, { batch_id })
      released++
    })
  }
  return { cancelled_unpaid_orders: cancelled, released_expired_allocations: released }
}
