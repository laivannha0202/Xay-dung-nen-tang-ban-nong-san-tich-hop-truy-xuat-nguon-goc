import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { q, tx, txq, type Tx } from '../db.js'
import { requireAdmin } from '../lib/auth.js'
import { parse } from '../lib/validate.js'
import { errors } from '../lib/errors.js'
import { audit } from '../services/pricing.js'
import { refundTotals } from '../services/payments.js'

const entrySchema = z.object({
  reference: z.string().trim().min(3).max(120),
  kind: z.enum(['BANK_TRANSFER', 'COD', 'REFUND']),
  target: z.string().trim().min(1).max(100),
  amount_vnd: z.number().int().positive().max(2147483647),
  occurred_at: z.string().datetime({ offset: true }).refine(s => Date.parse(s) <= Date.now(), 'Ngày giao dịch không được ở tương lai.'),
})
type Entry = z.infer<typeof entrySchema>
type Match = { status: 'MATCHED' | 'REVIEW'; detail: string; order_id?: string; refund_id?: string }
const review = (detail: string, order_id?: string, refund_id?: string): Match => ({status: 'REVIEW', detail, order_id, refund_id})

async function match(c: Tx, e: Entry, actor: string): Promise<Match> {
  if (e.kind === 'REFUND') {
    if (!z.string().uuid().safeParse(e.target).success) return review('Mã yêu cầu hoàn tiền phải là UUID.')
    const [order] = await txq(c, `SELECT o.* FROM orders o JOIN refund_requests r ON r.order_id=o.id
      WHERE r.id=$1 FOR UPDATE OF o`, [e.target])
    if (!order) return review('Không tìm thấy yêu cầu hoàn tiền.')
    const [refund] = await txq(c, 'SELECT * FROM refund_requests WHERE id=$1 FOR UPDATE', [e.target])
    if (!refund || refund.amount_vnd !== e.amount_vnd) return review('Số tiền hoàn không khớp.', order.id, e.target)
    if (Date.parse(e.occurred_at) < new Date(refund.created_at).getTime()) return review('Giao dịch trước ngày tạo yêu cầu hoàn.', order.id, e.target)
    if (refund.status === 'COMPLETED' && refund.reference === e.reference) {
      // The statement carries the real settlement time; the manual entry only knew when it was typed in.
      await txq(c, 'UPDATE refund_requests SET completed_at=$2 WHERE id=$1', [e.target, e.occurred_at])
      return {status:'MATCHED',detail:'Đã ghi nhận giao dịch hoàn này.',order_id:order.id,refund_id:e.target}
    }
    if (refund.status !== 'APPROVED') return review('Yêu cầu hoàn chưa được duyệt hoặc đã xử lý.', order.id, e.target)
    if ((await txq(c, 'SELECT id FROM refund_requests WHERE reference=$1 UNION ALL SELECT id FROM late_bank_transfers WHERE refund_reference=$1', [e.reference])).length) return review('Tham chiếu hoàn tiền đã được sử dụng.',order.id,e.target)
    const totals = await refundTotals(c, order.id)
    if (totals.refunded + e.amount_vnd > totals.paid) return review('Vượt số tiền thực thu.', order.id, e.target)
    await txq(c, `UPDATE refund_requests SET status='COMPLETED',reference=$2,completed_at=$3,handled_by=$4,note='Đối soát sao kê'
      WHERE id=$1`, [e.target,e.reference,e.occurred_at,actor])
    await txq(c, 'UPDATE orders SET payment_status=$2,updated_at=now() WHERE id=$1',
      [order.id,totals.refunded+e.amount_vnd===totals.paid?'REFUNDED':'PARTIALLY_REFUNDED'])
    await audit(c,actor,'refund.reconciled','order',order.id,'Đối soát sao kê',null,{refund_id:e.target,reference:e.reference,amount_vnd:e.amount_vnd})
    return {status:'MATCHED',detail:'Đã xác nhận tiền hoàn theo sao kê.',order_id:order.id,refund_id:e.target}
  }
  const [order] = await txq(c,'SELECT * FROM orders WHERE code=$1 FOR UPDATE',[e.target])
  if (!order) return review('Không tìm thấy mã đơn.')
  if (order.total_vnd===0) return review('Đơn không có khoản phải thu, khoản chuyển này cần kiểm tra.',order.id)
  if (order.payment_method!==e.kind || order.total_vnd!==e.amount_vnd) return review('Hình thức hoặc số tiền không khớp.',order.id)
  if (Date.parse(e.occurred_at)<new Date(order.placed_at).getTime()) return review('Giao dịch trước ngày đặt đơn.',order.id)
  const [paid] = await txq(c,"SELECT * FROM payments WHERE order_id=$1 AND status='PAID'",[order.id])
  if (paid) {
    if (paid.reference===e.reference && paid.amount_vnd===e.amount_vnd) {
      await txq(c, 'UPDATE payments SET paid_at=$2 WHERE id=$1', [paid.id, e.occurred_at])
      return {status:'MATCHED',detail:'Khớp khoản thu đã ghi nhận.',order_id:order.id}
    }
    return review('Đơn đã có khoản thu khác, cần kiểm tra thu trùng.',order.id)
  }
  if (order.status==='CANCELLED' && e.kind==='BANK_TRANSFER') return review('Đơn đã hủy nhưng tiền đã về: ghi nhận khoản chuyển tại trang đơn để hoàn cho khách.',order.id)
  if (order.payment_status!=='UNPAID' || ['CANCELLED','DELIVERY_FAILED'].includes(order.status)) return review('Đơn không đủ điều kiện xác nhận thu tiền.',order.id)
  if (e.kind==='COD' && !['DELIVERED','COMPLETED'].includes(order.status)) return review('COD chưa giao thành công.',order.id)
  if ((await txq(c,"SELECT id FROM payments WHERE status='PAID' AND reference=$1 UNION ALL SELECT id FROM late_bank_transfers WHERE reference=$1",[e.reference])).length) return review('Tham chiếu thu tiền đã được sử dụng.',order.id)
  const updated = await txq(c,`UPDATE payments SET status='PAID',paid_at=$2,reference=$3,recorded_by=$4
    WHERE order_id=$1 AND status='UNPAID' AND amount_vnd=$5 AND method=$6 RETURNING id`,[order.id,e.occurred_at,e.reference,actor,e.amount_vnd,e.kind])
  if (!updated.length) return review('Không tìm thấy khoản phải thu khớp đơn.',order.id)
  await txq(c,"UPDATE orders SET payment_status='PAID',updated_at=now() WHERE id=$1",[order.id])
  await audit(c,actor,'payment.reconciled','order',order.id,'Đối soát sao kê',null,{reference:e.reference,amount_vnd:e.amount_vnd})
  return {status:'MATCHED',detail:'Đã xác nhận khoản thu theo sao kê.',order_id:order.id}
}

export async function statementRoutes(app: FastifyInstance) {
  app.get('/admin/payment-statements',async req => {
    await requireAdmin(req)
    return q('SELECT * FROM payment_statement_entries ORDER BY imported_at DESC,id LIMIT 500')
  })
  app.post('/admin/payment-statements',async req => {
    const actor=await requireAdmin(req)
    const {entries}=parse(z.object({entries:z.array(entrySchema).min(1).max(200)}),req.body)
    return tx(async c => {
      // Serialize statement imports, including transactions targeting different orders.
      await txq(c,"SELECT pg_advisory_xact_lock(hashtext('payment_statement_import'))")
      const results=[]
      for (const e of entries) {
        const [prior]=await txq(c,'SELECT * FROM payment_statement_entries WHERE reference=$1 FOR UPDATE',[e.reference])
        if (prior && (prior.kind!==e.kind || prior.target!==e.target || prior.amount_vnd!==e.amount_vnd ||
            new Date(prior.occurred_at).getTime()!==Date.parse(e.occurred_at))) {
          throw errors.conflict('STATEMENT_REFERENCE_REUSED','Mã giao dịch đã được nhập với nội dung khác: '+e.reference)
        }
        if (prior?.status==='MATCHED') { results.push(prior); continue }
        const result=await match(c,e,actor.sub)
        const [row]=await txq(c,`INSERT INTO payment_statement_entries(reference,kind,target,amount_vnd,occurred_at,status,detail,order_id,refund_id,imported_by)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
          ON CONFLICT(reference) DO UPDATE SET status=EXCLUDED.status,detail=EXCLUDED.detail,order_id=EXCLUDED.order_id,refund_id=EXCLUDED.refund_id
          RETURNING *`,[e.reference,e.kind,e.target,e.amount_vnd,e.occurred_at,result.status,result.detail,result.order_id??null,result.refund_id??null,actor.sub])
        results.push(row)
      }
      return {entries:results,matched:results.filter(r=>r?.status==='MATCHED').length,review:results.filter(r=>r?.status==='REVIEW').length}
    })
  })
}
