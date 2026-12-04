import { txq, type Tx } from '../db.js'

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
