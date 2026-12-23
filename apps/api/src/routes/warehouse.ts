import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { q, tx, txq } from '../db.js'
import { requireAdmin } from '../lib/auth.js'
import { errors } from '../lib/errors.js'
import { parse } from '../lib/validate.js'
import { quantityAllowed, roundQty } from '../services/invariants.js'
import { audit } from '../services/pricing.js'
import type { Tx } from '../db.js'
import { exceedsHarvest } from '../services/stockReceipt.js'

const uuid = z.string().uuid()
const reason = z.string().trim().min(5).max(300)

async function assertWithinHarvest(c: Tx, batchId: string, warehouseId: string, onHand: number) {
  if (await exceedsHarvest(c, batchId, warehouseId, onHand)) {
    throw errors.conflict('COUNT_EXCEEDS_HARVEST', 'Kiểm kê làm tổng số lượng lô vượt sản lượng đã thu hoạch.')
  }
}

export async function warehouseRoutes(app: FastifyInstance) {
  app.post('/admin/stock/transfers', async (req, reply) => {
    const s = await requireAdmin(req)
    const body = parse(z.object({
      transfer_key: uuid, batch_id: uuid, from_warehouse_id: uuid, to_warehouse_id: uuid,
      quantity: z.number().positive(), reason,
    }), req.body)
    if (body.from_warehouse_id === body.to_warehouse_id) throw errors.invalid('Kho đi và kho đến phải khác nhau.')
    const result = await tx(async (c) => {
      const [batch] = await txq<{ unit: string }>(c, `SELECT p.unit FROM batches b
        JOIN products p ON p.id=b.product_id WHERE b.id=$1 FOR UPDATE OF b`, [body.batch_id])
      if (!batch) throw errors.notFound('lô hàng')
      if (!quantityAllowed(batch.unit, body.quantity) || roundQty(body.quantity) !== body.quantity) {
        throw errors.invalid('Số lượng điều chuyển không phù hợp với đơn vị.')
      }
      const warehouses = await txq(c, `SELECT id FROM warehouses WHERE id=ANY($1::uuid[]) AND status='ACTIVE'`,
        [[body.from_warehouse_id, body.to_warehouse_id]])
      if (warehouses.length !== 2) throw errors.invalid('Cần hai kho đang hoạt động.')
      const inserted = await txq(c, `INSERT INTO warehouse_transfers
        (id, batch_id, from_warehouse_id, to_warehouse_id, quantity, reason, actor_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING RETURNING id`,
        [body.transfer_key, body.batch_id, body.from_warehouse_id, body.to_warehouse_id, body.quantity, body.reason, s.sub])
      if (inserted.length === 0) {
        const same = await txq(c, `SELECT id FROM warehouse_transfers
          WHERE id=$1 AND batch_id=$2 AND from_warehouse_id=$3 AND to_warehouse_id=$4 AND quantity=$5 AND reason=$6`,
          [body.transfer_key, body.batch_id, body.from_warehouse_id, body.to_warehouse_id, body.quantity, body.reason])
        if (same.length === 0) throw errors.conflict('TRANSFER_KEY_REUSED', 'Mã điều chuyển đã dùng cho thông tin khác.')
        return { id: body.transfer_key }
      }
      const [source] = await txq<{ on_hand_qty: number }>(c, `UPDATE inventory SET on_hand_qty=on_hand_qty-$3, updated_at=now()
        WHERE warehouse_id=$1 AND batch_id=$2 AND on_hand_qty-reserved_qty >= $3 RETURNING on_hand_qty`,
        [body.from_warehouse_id, body.batch_id, body.quantity])
      if (!source) throw errors.conflict('INSUFFICIENT_FREE_STOCK', 'Kho đi không có đủ hàng chưa giữ chỗ để điều chuyển.')

      const [destination] = await txq<{ on_hand_qty: number }>(c, `INSERT INTO inventory
         (warehouse_id,batch_id,on_hand_qty,reserved_qty,received_at) VALUES ($1,$2,$3,0,now())
         ON CONFLICT (warehouse_id,batch_id) DO UPDATE
         SET on_hand_qty=inventory.on_hand_qty+EXCLUDED.on_hand_qty, updated_at=now()
         RETURNING on_hand_qty`, [body.to_warehouse_id, body.batch_id, body.quantity])
      await txq(c, `INSERT INTO stock_movements
        (warehouse_id, batch_id, type, quantity, on_hand_after, reason, source_type, source_id, actor_id)
        VALUES ($1,$3,'OUT',$4,$5,$7,'TRANSFER',$8,$9), ($2,$3,'IN',$4,$6,$7,'TRANSFER',$8,$9)`,
        [body.from_warehouse_id, body.to_warehouse_id, body.batch_id, body.quantity, source.on_hand_qty,
          destination!.on_hand_qty, body.reason, body.transfer_key, s.sub])
      await audit(c, s.sub, 'stock.transferred', 'batch', body.batch_id, body.reason, null,
        { transfer_id: body.transfer_key, quantity: body.quantity, from: body.from_warehouse_id, to: body.to_warehouse_id })
      return { id: body.transfer_key }
    })
    return reply.code(201).send(result)
  })

  app.get('/admin/stock/counts', async (req) => {
    await requireAdmin(req)
    return q(`SELECT c.*, b.code AS batch_code, w.code AS warehouse_code, p.unit,
        c.on_hand_revision <> i.on_hand_revision AS stale
      FROM stock_counts c JOIN batches b ON b.id=c.batch_id JOIN products p ON p.id=b.product_id
      JOIN inventory i ON i.warehouse_id=c.warehouse_id AND i.batch_id=c.batch_id
      JOIN warehouses w ON w.id=c.warehouse_id ORDER BY c.counted_at DESC LIMIT 50`)
  })

  app.post('/admin/stock/counts', async (req, reply) => {
    const s = await requireAdmin(req)
    const body = parse(z.object({ batch_id: uuid, warehouse_id: uuid, counted_qty: z.number().nonnegative(), reason }), req.body)
    const result = await tx(async (c) => {
      const [inventory] = await txq<{ on_hand_qty: number; on_hand_revision: number; unit: string }>(c,
        `SELECT i.on_hand_qty,i.on_hand_revision,p.unit
        FROM inventory i JOIN batches b ON b.id=i.batch_id JOIN products p ON p.id=b.product_id
        WHERE i.warehouse_id=$1 AND i.batch_id=$2 FOR UPDATE OF i`, [body.warehouse_id, body.batch_id])
      if (!inventory) throw errors.notFound('bản ghi tồn kho')
      if (body.counted_qty > 0 && (!quantityAllowed(inventory.unit, body.counted_qty) || roundQty(body.counted_qty) !== body.counted_qty)) {
        throw errors.invalid('Số kiểm kê không phù hợp với đơn vị.')
      }
      await assertWithinHarvest(c, body.batch_id, body.warehouse_id, body.counted_qty)
      const [count] = await txq<{ id: string }>(c, `INSERT INTO stock_counts
        (batch_id, warehouse_id, on_hand_snapshot, counted_qty, reason, actor_id, on_hand_revision)
        VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [body.batch_id, body.warehouse_id, inventory.on_hand_qty, body.counted_qty, body.reason, s.sub, inventory.on_hand_revision])
      await audit(c, s.sub, 'stock.counted', 'batch', body.batch_id, body.reason, null,
        { count_id: count!.id, on_hand_snapshot: inventory.on_hand_qty, counted_qty: body.counted_qty })
      return count
    })
    return reply.code(201).send(result)
  })

  app.post('/admin/stock/counts/:id/approve', async (req) => {
    const s = await requireAdmin(req)
    const { id } = parse(z.object({ id: uuid }), req.params)
    return tx(async (c) => {
      const [count] = await txq<{
        batch_id: string; warehouse_id: string; counted_qty: number; on_hand_revision: number; approved_at: Date | null; reason: string
      }>(c, `SELECT * FROM stock_counts WHERE id=$1 FOR UPDATE`, [id])
      if (!count) throw errors.notFound('phiếu kiểm kê')
      if (count.approved_at) return { ok: true }
      await txq(c, `SELECT id FROM batches WHERE id=$1 FOR SHARE`, [count.batch_id])
      const [inventory] = await txq<{ on_hand_qty: number; reserved_qty: number; on_hand_revision: number }>(c,
        `SELECT on_hand_qty,reserved_qty,on_hand_revision FROM inventory WHERE warehouse_id=$1 AND batch_id=$2 FOR UPDATE`,
        [count.warehouse_id, count.batch_id])
      if (!inventory || inventory.on_hand_revision !== count.on_hand_revision) {
        throw errors.conflict('STALE_STOCK_COUNT', 'Đã phát sinh giao dịch sau kiểm kê. Vui lòng kiểm lại lô tại kho.')
      }
      if (count.counted_qty < inventory.reserved_qty) {
        throw errors.conflict('STOCK_ALREADY_RESERVED', 'Số kiểm kê nhỏ hơn lượng giữ chỗ. Xử lý phân bổ trước khi duyệt.')
      }
      await assertWithinHarvest(c, count.batch_id, count.warehouse_id, count.counted_qty)
      const delta = roundQty(count.counted_qty - inventory.on_hand_qty)
      if (delta !== 0) {
        await txq(c, `UPDATE inventory SET on_hand_qty=$3,updated_at=now() WHERE warehouse_id=$1 AND batch_id=$2`,
          [count.warehouse_id, count.batch_id, count.counted_qty])
        await txq(c, `INSERT INTO stock_movements
          (warehouse_id,batch_id,type,quantity,on_hand_after,reason,source_type,source_id,actor_id)
          VALUES ($1,$2,'ADJUST',$3,$4,$5,'COUNT',$6,$7)`,
          [count.warehouse_id, count.batch_id, delta, count.counted_qty, count.reason, id, s.sub])
      }
      await txq(c, `UPDATE stock_counts SET approved_at=now(),approved_by=$2 WHERE id=$1`, [id, s.sub])
      await audit(c, s.sub, 'stock.count_approved', 'batch', count.batch_id, count.reason,
        { on_hand_qty: inventory.on_hand_qty }, { count_id: id, on_hand_qty: count.counted_qty })
      return { ok: true }
    })
  })

  app.get('/admin/stock/reconciliation', async (req) => {
    await requireAdmin(req)
    return q(`WITH ledger AS (
      SELECT warehouse_id,batch_id,SUM(CASE WHEN type='OUT' THEN -quantity ELSE quantity END) AS calculated
      FROM stock_movements GROUP BY warehouse_id,batch_id
    ), allocations AS (
      SELECT warehouse_id,batch_id,SUM(reserved_qty) AS calculated
      FROM order_line_allocations WHERE status='ACTIVE' AND shipped_qty=0 GROUP BY warehouse_id,batch_id
    ), keys AS (
      SELECT warehouse_id,batch_id FROM inventory UNION SELECT warehouse_id,batch_id FROM ledger
      UNION SELECT warehouse_id,batch_id FROM allocations
    )
    SELECT k.*,b.code AS batch_code,w.code AS warehouse_code,p.unit, i.on_hand_qty,i.reserved_qty,
      COALESCE(l.calculated,0) AS ledger_qty,COALESCE(a.calculated,0) AS allocated_qty
    FROM keys k JOIN batches b ON b.id=k.batch_id JOIN products p ON p.id=b.product_id
    JOIN warehouses w ON w.id=k.warehouse_id
    LEFT JOIN inventory i USING (warehouse_id,batch_id)
    LEFT JOIN ledger l USING (warehouse_id,batch_id)
    LEFT JOIN allocations a USING (warehouse_id,batch_id)
    WHERE i.on_hand_qty IS DISTINCT FROM COALESCE(l.calculated,0)
       OR i.reserved_qty IS DISTINCT FROM COALESCE(a.calculated,0)
    ORDER BY b.code,w.code`)
  })
}
