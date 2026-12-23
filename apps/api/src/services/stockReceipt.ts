import type { Tx } from '../db.js'
import { txq } from '../db.js'
import { errors } from '../lib/errors.js'
import { quantityAllowed, roundQty } from './invariants.js'
import { audit, batchEvent } from './pricing.js'

/**
 * Physical units of a batch if one warehouse held `onHand`: on hand everywhere, every shipped unit
 * (with a customer, quarantined or disposed) and recorded losses. Never more than was harvested.
 */
export async function exceedsHarvest(c: Tx, batchId: string, warehouseId: string, onHand: number): Promise<boolean> {
  // Serializes every increase of one batch across warehouses; the sum below is a new statement,
  // so it sees whatever the previous lock holder committed.
  await txq(c, `SELECT pg_advisory_xact_lock(hashtext('batch_harvest:' || $1::text))`, [batchId])
  const [row] = await txq<{ total: number; harvested: number }>(c, `SELECT $3::numeric
      + COALESCE((SELECT SUM(on_hand_qty) FROM inventory WHERE batch_id=$1 AND warehouse_id<>$2),0)
      + COALESCE((SELECT SUM(shipped_qty) FROM order_line_allocations WHERE batch_id=$1),0)
      + COALESCE((SELECT SUM(quantity) FROM inventory_losses WHERE batch_id=$1),0) AS total,
      (SELECT harvested_qty FROM batches WHERE id=$1) AS harvested`, [batchId, warehouseId, onHand])
  return row!.total > row!.harvested
}

export async function receiveStock(c: Tx, actor: string, body: {
  warehouse_id: string; batch_id: string; quantity: number; reason: string; receipt_key?: string
}, fromPurchase = false) {
  const [batch] = await txq<{ harvested_qty: number; unit: string; purchase_unit_cost_vnd: number | null }>(c,
    `SELECT b.harvested_qty, p.unit, b.purchase_unit_cost_vnd FROM batches b JOIN products p ON p.id=b.product_id
      WHERE b.id=$1 FOR UPDATE OF b`, [body.batch_id])
  if (!batch) throw errors.notFound('lô hàng')
  if (body.receipt_key) {
    const [previous] = await txq<{ warehouse_id: string; quantity: number; reason: string; on_hand_after: number }>(c,
      `SELECT warehouse_id, quantity, reason, on_hand_after FROM stock_movements
        WHERE batch_id=$1 AND type='IN' AND source_type='RECEIPT' AND source_id=$2`, [body.batch_id, body.receipt_key])
    if (previous) {
      if (previous.warehouse_id !== body.warehouse_id || previous.quantity !== body.quantity || previous.reason !== body.reason) {
        throw errors.conflict('RECEIPT_KEY_REUSED', 'Mã yêu cầu nhập kho đã dùng cho thông tin khác.')
      }
      return { on_hand_qty: previous.on_hand_after }
    }
  }
  if (batch.purchase_unit_cost_vnd !== null && !fromPurchase) throw errors.invalid('Lô có giá vốn phải nhập theo đơn mua.')
  if (!quantityAllowed(batch.unit, body.quantity) || roundQty(body.quantity) !== body.quantity) {
    throw errors.invalid('Số lượng nhập không phù hợp với đơn vị hoặc vượt quá ba chữ số thập phân.')
  }
  const [allowed] = await txq<{ ok: boolean }>(c, `
    SELECT COALESCE(SUM(quantity),0) + $2::numeric <= $3::numeric AS ok
      FROM stock_movements WHERE batch_id=$1 AND type='IN' AND source_type='RECEIPT'`,
    [body.batch_id, body.quantity, batch.harvested_qty])
  if (!allowed?.ok) throw errors.conflict('HARVEST_QUANTITY_EXCEEDED', 'Tổng nhập nguồn vượt sản lượng của lô.')
  if (!(await txq(c, `SELECT id FROM warehouses WHERE id=$1 AND status='ACTIVE'`, [body.warehouse_id])).length) {
    throw errors.invalid('Kho không tồn tại hoặc đã ngừng hoạt động.')
  }
  // Upsert then lock: quarantined batches may be received physically (ADM-07), just not sold.
  await txq(
    c,
    `INSERT INTO inventory (warehouse_id, batch_id, on_hand_qty, reserved_qty, received_at)
     VALUES ($1,$2,0,0,now()) ON CONFLICT (warehouse_id, batch_id) DO NOTHING`,
    [body.warehouse_id, body.batch_id],
  )
  const inv = await txq<{ on_hand_qty: number; reserved_qty: number }>(
    c,
    `SELECT on_hand_qty, reserved_qty FROM inventory WHERE warehouse_id=$1 AND batch_id=$2 FOR UPDATE`,
    [body.warehouse_id, body.batch_id],
  )
  const after = roundQty(inv[0]!.on_hand_qty + body.quantity)
  if (await exceedsHarvest(c, body.batch_id, body.warehouse_id, after)) {
    throw errors.conflict('HARVEST_QUANTITY_EXCEEDED', 'Tổng nhập nguồn vượt sản lượng của lô.')
  }
  await txq(
    c,
    `UPDATE inventory SET on_hand_qty=$3,
            received_at=CASE WHEN on_hand_qty > 0 THEN received_at ELSE now() END, updated_at=now()
      WHERE warehouse_id=$1 AND batch_id=$2`,
    [body.warehouse_id, body.batch_id, after],
  )
  await txq(
    c,
    `INSERT INTO stock_movements (warehouse_id, batch_id, type, quantity, on_hand_after, reason, source_type, source_id, actor_id)
     VALUES ($1,$2,'IN',$3,$4,$5,'RECEIPT',$6,$7)`,
    [body.warehouse_id, body.batch_id, body.quantity, after, body.reason, body.receipt_key ?? null, actor],
  )
  await batchEvent(c, body.batch_id, 'STOCK_IN', 'Nhập kho', `${body.quantity} đơn vị`, actor)
  await audit(c, actor, 'stock.receipt', 'batch', body.batch_id, body.reason, null, { quantity: body.quantity })
  return { on_hand_qty: after }
}
