import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { q, tx, txq } from '../db.js'
import type { Tx } from '../db.js'
import { parse } from '../lib/validate.js'
import { requireAdmin } from '../lib/auth.js'
import { errors } from '../lib/errors.js'
import { quantityAllowed, roundQty } from '../services/invariants.js'
import { audit, batchEvent } from '../services/pricing.js'
import { receiveStock } from '../services/stockReceipt.js'

const uuid = z.string().uuid()
const quantity = z.number().positive().max(100000)
const money = z.number().int().min(0).max(1000000000)
const date = z.string().date()
const purchaseSummary = `
 SELECT po.*, s.name AS supplier_name,
   COALESCE(r.received_vnd,0) AS received_vnd, COALESCE(p.paid_vnd,0) AS paid_vnd,
   COALESCE(r.received_vnd,0)-COALESCE(p.paid_vnd,0) AS balance_vnd
 FROM purchase_orders po JOIN suppliers s ON s.id=po.supplier_id
 LEFT JOIN LATERAL (SELECT SUM(pr.amount_vnd) AS received_vnd FROM purchase_receipts pr
   JOIN purchase_order_lines l ON l.id=pr.line_id WHERE l.purchase_order_id=po.id) r ON true
 LEFT JOIN LATERAL (SELECT SUM(amount_vnd) AS paid_vnd FROM supplier_payments
   WHERE purchase_order_id=po.id) p ON true`

async function lockPurchase(c: Tx, id: string) {
  const [po] = await txq(c, 'SELECT * FROM purchase_orders WHERE id=$1 FOR UPDATE', [id])
  if (!po) throw errors.notFound('đơn mua')
  return po
}

export async function procurementRoutes(app: FastifyInstance) {
  app.get('/admin/purchases', async req => {
    await requireAdmin(req)
    return q(purchaseSummary + ' ORDER BY po.created_at DESC')
  })
  app.get('/admin/purchases/options', async req => {
    await requireAdmin(req)
    return {
      suppliers: await q("SELECT id,name FROM suppliers WHERE status='ACTIVE' ORDER BY name"),
      products: await q("SELECT id,name,unit FROM products WHERE status='ACTIVE' ORDER BY name"),
      batches: await q(`SELECT b.id,b.code,b.product_id,f.supplier_id FROM batches b
        JOIN crop_seasons cs ON cs.id=b.season_id JOIN farms f ON f.id=cs.farm_id ORDER BY b.code`),
      warehouses: await q("SELECT id,name FROM warehouses WHERE status='ACTIVE' ORDER BY name"),
    }
  })
  app.get('/admin/purchases/:id', async req => {
    await requireAdmin(req)
    const { id } = parse(z.object({ id: uuid }), req.params)
    const [order] = await q(purchaseSummary + ' WHERE po.id=$1', [id])
    if (!order) throw errors.notFound('đơn mua')
    const lines = await q(`SELECT l.*, p.name AS product_name,p.unit,
      COALESCE((SELECT SUM(quantity) FROM purchase_receipts WHERE line_id=l.id),0) AS received_qty
      FROM purchase_order_lines l JOIN products p ON p.id=l.product_id WHERE l.purchase_order_id=$1 ORDER BY p.name`, [id])
    const receipts = await q(`SELECT r.*,b.code AS batch_code,w.name AS warehouse_name FROM purchase_receipts r
      JOIN purchase_order_lines l ON l.id=r.line_id JOIN batches b ON b.id=r.batch_id
      JOIN warehouses w ON w.id=r.warehouse_id WHERE l.purchase_order_id=$1 ORDER BY r.received_at DESC`, [id])
    const payments = await q('SELECT * FROM supplier_payments WHERE purchase_order_id=$1 ORDER BY recorded_at DESC', [id])
    return { order, lines, receipts, payments }
  })
  app.post('/admin/purchases', async (req, reply) => {
    const actor = await requireAdmin(req)
    const b = parse(z.object({ supplier_id: uuid, code: z.string().trim().min(2).max(60), due_date: date }), req.body)
    const result = await tx(async c => {
      if (!(await txq(c,"SELECT id FROM suppliers WHERE id=$1 AND status='ACTIVE'",[b.supplier_id])).length)
        throw errors.invalid('Nhà cung cấp không hoạt động.')
      const [po] = await txq(c,`INSERT INTO purchase_orders(supplier_id,code,due_date,created_by)
        VALUES($1,$2,$3,$4) RETURNING id`,[b.supplier_id,b.code,b.due_date,actor.sub])
      await audit(c,actor.sub,'purchase.create','purchase_order',po!.id,b.code,null,b)
      return po
    })
    return reply.code(201).send(result)
  })
  app.post('/admin/purchases/:id/lines', async req => {
    const actor = await requireAdmin(req)
    const { id } = parse(z.object({ id: uuid }),req.params)
    const b = parse(z.object({product_id:uuid,ordered_qty:quantity,unit_cost_vnd:money}),req.body)
    return tx(async c => {
      const po = await lockPurchase(c,id)
      if (po.status !== 'DRAFT') throw errors.conflict('PURCHASE_STATE','Đơn mua đã chốt.')
      const [p] = await txq(c,"SELECT unit FROM products WHERE id=$1 AND status='ACTIVE'",[b.product_id])
      if (!p || !quantityAllowed(p.unit,b.ordered_qty) || roundQty(b.ordered_qty)!==b.ordered_qty) throw errors.invalid('Sản phẩm hoặc số lượng không hợp lệ.')
      const [line] = await txq(c,`INSERT INTO purchase_order_lines(purchase_order_id,product_id,ordered_qty,unit_cost_vnd)
        VALUES($1,$2,$3,$4) ON CONFLICT(purchase_order_id,product_id) DO UPDATE
        SET ordered_qty=EXCLUDED.ordered_qty,unit_cost_vnd=EXCLUDED.unit_cost_vnd RETURNING id`,
        [id,b.product_id,b.ordered_qty,b.unit_cost_vnd])
      await audit(c,actor.sub,'purchase.line','purchase_order',id,'Cập nhật dòng hàng',null,b)
      return line
    })
  })
  app.post('/admin/purchases/:id/status', async req => {
    const actor = await requireAdmin(req)
    const { id } = parse(z.object({ id:uuid }),req.params)
    const b = parse(z.object({status:z.enum(['OPEN','CLOSED','CANCELLED']),reason:z.string().trim().min(3).max(200)}),req.body)
    return tx(async c => {
      const po=await lockPurchase(c,id)
      if (po.status===b.status) return {id,status:b.status}
      if (b.status==='OPEN' && (po.status!=='DRAFT' || !(await txq(c,'SELECT id FROM purchase_order_lines WHERE purchase_order_id=$1',[id])).length))
        throw errors.invalid('Đơn nháp phải có ít nhất một dòng hàng.')
      if (b.status==='CLOSED' && po.status!=='OPEN') throw errors.invalid('Chỉ đóng đơn đang mở.')
      if (b.status==='CANCELLED' && (po.status!=='DRAFT' && po.status!=='OPEN' || (await txq(c,`SELECT r.id FROM purchase_receipts r JOIN purchase_order_lines l ON l.id=r.line_id WHERE l.purchase_order_id=$1`,[id])).length))
        throw errors.invalid('Đơn đã nhận hàng cần đóng phần còn lại.')
      await txq(c,'UPDATE purchase_orders SET status=$2 WHERE id=$1',[id,b.status])
      await audit(c,actor.sub,'purchase.status','purchase_order',id,b.reason,{status:po.status},b)
      return {id,status:b.status}
    })
  })
  app.post('/admin/purchases/:id/receipts', async req => {
    const actor=await requireAdmin(req)
    const {id}=parse(z.object({id:uuid}),req.params)
    const b=parse(z.object({line_id:uuid,batch_id:uuid,warehouse_id:uuid,quantity,request_key:uuid}),req.body)
    return tx(async c => {
      const po=await lockPurchase(c,id)
      const [line]=await txq(c,'SELECT * FROM purchase_order_lines WHERE id=$1 AND purchase_order_id=$2',[b.line_id,id])
      if (!line) throw errors.notFound('dòng đơn mua')
      const [previous]=await txq(c,'SELECT * FROM purchase_receipts WHERE request_key=$1',[b.request_key])
      if (previous) {
        if (previous.line_id!==b.line_id || previous.batch_id!==b.batch_id || previous.warehouse_id!==b.warehouse_id || previous.quantity!==b.quantity)
          throw errors.conflict('REQUEST_KEY_REUSED','Mã yêu cầu đã được sử dụng.')
        return previous
      }
      if (po.status!=='OPEN') throw errors.conflict('PURCHASE_STATE','Đơn mua chưa mở hoặc đã đóng.')
      const [received]=await txq(c,'SELECT COALESCE(SUM(quantity),0) AS qty FROM purchase_receipts WHERE line_id=$1',[b.line_id])
      if (roundQty(received!.qty+b.quantity)>line.ordered_qty) throw errors.invalid('Vượt số lượng đặt mua.')
      const [batch]=await txq(c,`SELECT b.*,f.supplier_id FROM batches b JOIN crop_seasons cs ON cs.id=b.season_id
        JOIN farms f ON f.id=cs.farm_id WHERE b.id=$1 FOR UPDATE OF b`,[b.batch_id])
      if (!batch || batch.product_id!==line.product_id || batch.supplier_id!==po.supplier_id)
        throw errors.invalid('Lô không khớp sản phẩm hoặc nhà cung cấp.')
      if (batch.purchase_unit_cost_vnd===null) {
        if ((await txq(c,'SELECT id FROM stock_movements WHERE batch_id=$1 LIMIT 1',[b.batch_id])).length ||
            (await txq(c,'SELECT batch_id FROM inventory WHERE batch_id=$1 AND on_hand_qty>0',[b.batch_id])).length)
          throw errors.invalid('Lô đã có tồn hoặc lịch sử chưa xác định giá vốn. Hãy sử dụng lô mới.')
        await txq(c,'UPDATE batches SET purchase_unit_cost_vnd=$2 WHERE id=$1',[b.batch_id,line.unit_cost_vnd])
      } else if (batch.purchase_unit_cost_vnd!==line.unit_cost_vnd) throw errors.invalid('Giá mua không khớp giá vốn đã ghi nhận của lô.')
      await receiveStock(c,actor.sub,{warehouse_id:b.warehouse_id,batch_id:b.batch_id,quantity:b.quantity,reason:'Nhập theo đơn mua '+po.code,receipt_key:b.request_key},true)
      const [receipt]=await txq(c,`INSERT INTO purchase_receipts(line_id,warehouse_id,batch_id,quantity,amount_vnd,request_key,received_by)
        VALUES($1,$2,$3,$4,round($4::numeric*$5::numeric),$6,$7) RETURNING *`,
        [b.line_id,b.warehouse_id,b.batch_id,b.quantity,line.unit_cost_vnd,b.request_key,actor.sub])
      await audit(c,actor.sub,'purchase.receive','purchase_order',id,po.code,null,receipt)
      return receipt
    })
  })
  app.post('/admin/purchases/:id/payments', async req => {
    const actor=await requireAdmin(req)
    const {id}=parse(z.object({id:uuid}),req.params)
    const b=parse(z.object({amount_vnd:money.positive(),reference:z.string().trim().min(2).max(150),request_key:uuid}),req.body)
    return tx(async c => {
      await lockPurchase(c,id)
      const [previous]=await txq(c,'SELECT * FROM supplier_payments WHERE request_key=$1',[b.request_key])
      if (previous) {
        if (previous.purchase_order_id!==id || previous.amount_vnd!==b.amount_vnd || previous.reference!==b.reference)
          throw errors.conflict('REQUEST_KEY_REUSED','Mã yêu cầu đã được sử dụng.')
        return previous
      }
      const [summary]=await txq(c,purchaseSummary+' WHERE po.id=$1',[id])
      if (b.amount_vnd>summary!.balance_vnd) throw errors.invalid('Số tiền vượt công nợ thực nhận.')
      const [payment]=await txq(c,`INSERT INTO supplier_payments(purchase_order_id,amount_vnd,reference,request_key,recorded_by)
        VALUES($1,$2,$3,$4,$5) RETURNING *`,[id,b.amount_vnd,b.reference,b.request_key,actor.sub])
      await audit(c,actor.sub,'purchase.payment','purchase_order',id,b.reference,null,payment)
      return payment
    })
  })
  app.get('/admin/quarantine',async req => {
    await requireAdmin(req)
    return q(`SELECT r.*,o.code AS order_code,b.code AS batch_code,p.name AS product_name,p.unit,w.name AS warehouse_name
      FROM order_returns r JOIN orders o ON o.id=r.order_id JOIN order_line_allocations a ON a.id=r.allocation_id
      JOIN batches b ON b.id=a.batch_id JOIN products p ON p.id=b.product_id
      JOIN warehouses w ON w.id=r.warehouse_id ORDER BY r.received_at DESC`)
  })
  app.get('/admin/stock/losses',async req => {
    await requireAdmin(req)
    return q(`SELECT l.*,w.name AS warehouse_name,b.code AS batch_code,p.name AS product_name,p.unit,
      round(l.quantity*l.unit_cost_vnd) AS loss_vnd FROM inventory_losses l
      JOIN warehouses w ON w.id=l.warehouse_id JOIN batches b ON b.id=l.batch_id
      JOIN products p ON p.id=b.product_id ORDER BY l.recorded_at DESC`)
  })
  app.post('/admin/stock/losses',async req => {
    const actor=await requireAdmin(req)
    const b=parse(z.object({warehouse_id:uuid,batch_id:uuid,quantity,kind:z.enum(['DISPOSAL','SHRINKAGE']),reason:z.string().trim().min(3).max(200),request_key:uuid}),req.body)
    return tx(async c => {
      const [batch]=await txq(c,`SELECT b.purchase_unit_cost_vnd,p.unit FROM batches b JOIN products p ON p.id=b.product_id WHERE b.id=$1 FOR UPDATE OF b`,[b.batch_id])
      if (!batch) throw errors.notFound('lô hàng')
      const [previous]=await txq(c,'SELECT * FROM inventory_losses WHERE request_key=$1',[b.request_key])
      if (previous) {
        if (previous.batch_id!==b.batch_id || previous.warehouse_id!==b.warehouse_id || previous.quantity!==b.quantity || previous.kind!==b.kind || previous.reason!==b.reason)
          throw errors.conflict('REQUEST_KEY_REUSED','Mã yêu cầu đã được sử dụng.')
        return previous
      }
      if (!quantityAllowed(batch.unit,b.quantity) || roundQty(b.quantity)!==b.quantity) throw errors.invalid('Số lượng không hợp lệ.')
      const [inv]=await txq(c,`UPDATE inventory SET on_hand_qty=on_hand_qty-$3,updated_at=now()
        WHERE warehouse_id=$1 AND batch_id=$2 AND on_hand_qty-reserved_qty >= $3 RETURNING on_hand_qty`,[b.warehouse_id,b.batch_id,b.quantity])
      if (!inv) throw errors.conflict('INSUFFICIENT_STOCK','Không đủ tồn chưa giữ chỗ.')
      const [loss]=await txq(c,`INSERT INTO inventory_losses(warehouse_id,batch_id,quantity,kind,reason,unit_cost_vnd,request_key,recorded_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[b.warehouse_id,b.batch_id,b.quantity,b.kind,b.reason,batch.purchase_unit_cost_vnd,b.request_key,actor.sub])
      await txq(c,`INSERT INTO stock_movements(warehouse_id,batch_id,type,quantity,on_hand_after,reason,source_type,source_id,actor_id)
        VALUES($1,$2,'OUT',$3,$4,$5,$6,$7,$8)`,[b.warehouse_id,b.batch_id,b.quantity,inv.on_hand_qty,b.reason,b.kind,loss!.id,actor.sub])
      await audit(c,actor.sub,'stock.loss','batch',b.batch_id,b.reason,null,loss)
      await batchEvent(c,b.batch_id,'STOCK_OUT','Hao hụt/tiêu hủy',b.reason,actor.sub)
      return loss
    })
  })
}

