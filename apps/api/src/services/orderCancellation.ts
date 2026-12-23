import { txq, type Tx } from '../db.js'
import { errors } from '../lib/errors.js'
import { audit, releaseAllocations } from './pricing.js'
import { refundTotals } from './payments.js'

export async function cancelOrder(c: Tx, id: string, actorId: string | null, reason: string, customerId: string | null) {
  const [order] = await txq<{ status: string }>(c, `
    SELECT status FROM orders WHERE id=$1 AND ($2::uuid IS NULL OR customer_id=$2) FOR UPDATE`,
    [id, customerId])
  if (!order) throw errors.notFound('đơn hàng')
  if (order.status === 'CANCELLED') return { status: 'CANCELLED', already: true }
  if (!['PENDING', 'CONFIRMED', 'PREPARING'].includes(order.status)) {
    throw errors.conflict('ORDER_NOT_CANCELLABLE', 'Chỉ hủy được đơn chưa xuất kho.')
  }
  const shipped = await txq(c, `SELECT 1 FROM order_line_allocations a JOIN order_lines l ON l.id=a.order_line_id
    WHERE l.order_id=$1 AND a.shipped_qty>0 LIMIT 1`, [id])
  if (shipped.length > 0) throw errors.conflict('ORDER_NOT_CANCELLABLE', 'Đơn đã xuất kho, không thể hủy.')

  const released = await releaseAllocations(c, id, 'CANCELLED')
  await txq(c, `UPDATE order_line_allocations SET status='CANCELLED' WHERE status='NEEDS_REALLOCATION'
    AND order_line_id IN (SELECT id FROM order_lines WHERE order_id=$1)`, [id])
  await txq(c, `UPDATE orders SET status='CANCELLED', cancel_reason=$2, cancelled_at=now(),
    needs_reallocation=false, updated_at=now() WHERE id=$1`,
    [id, reason])
  const { paid, reserved } = await refundTotals(c, id)
  if (paid > reserved) {
    await txq(c, `INSERT INTO refund_requests (order_id, amount_vnd, reason, kind) VALUES ($1,$2,$3,'CANCEL')`,
      [id, paid - reserved, `Hủy đơn: ${reason}`])
  }
  await audit(c, actorId, 'order.cancelled', 'order', id, reason, { status: order.status }, { status: 'CANCELLED' })
  return { status: 'CANCELLED', released_allocations: released }
}
