import { randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { q, tx, txq } from '../db.js'
import { clearAuthCookie, requireAdmin, requireCustomer } from '../lib/auth.js'
import { errors } from '../lib/errors.js'
import { hashPassword, verifyPassword } from '../lib/password.js'
import { parse } from '../lib/validate.js'
import { runMaintenance } from '../services/maintenance.js'
import { refundTotals } from '../services/payments.js'
import { audit } from '../services/pricing.js'
import { storeInfo } from '../services/storeSettings.js'

const idParams = z.object({ id: z.string().uuid() })

export async function operationRoutes(app: FastifyInstance) {
  app.get('/store-info', async () => storeInfo())

  app.post('/admin/maintenance/run', async (req) => {
    await requireAdmin(req)
    return runMaintenance()
  })

  /** A delivery that failed and came back in full: close the order and owe back whatever was paid. */
  app.post('/admin/orders/:id/close-failed', async (req) => {
    const s = await requireAdmin(req)
    const { id } = parse(idParams, req.params)
    const { reason } = parse(z.object({ reason: z.string().trim().min(5, 'Ghi rõ lý do đóng đơn').max(300) }), req.body)
    return tx(async (c) => {
      const [order] = await txq<{ status: string }>(c, `SELECT status FROM orders WHERE id=$1 FOR UPDATE`, [id])
      if (!order) throw errors.notFound('đơn hàng')
      if (order.status !== 'DELIVERY_FAILED') throw errors.conflict('INVALID_STATE', 'Chỉ đóng được đơn giao thất bại.')
      const [goods] = await txq<{ outstanding: number }>(c,
        `SELECT COALESCE(SUM(a.shipped_qty),0)
              - COALESCE((SELECT SUM(quantity) FROM order_returns WHERE order_id=$1),0) AS outstanding
           FROM order_line_allocations a JOIN order_lines l ON l.id=a.order_line_id WHERE l.order_id=$1`, [id])
      if (goods!.outstanding > 0) {
        throw errors.conflict('GOODS_NOT_RETURNED', 'Nhận đủ hàng về khu cách ly trước khi đóng đơn.')
      }
      await txq(c, `UPDATE orders SET status='CANCELLED', cancel_reason=$2, cancelled_at=now(), needs_reallocation=false,
        updated_at=now() WHERE id=$1`, [id, reason])
      const { paid, reserved } = await refundTotals(c, id)
      if (paid > reserved) {
        await txq(c, `INSERT INTO refund_requests (order_id, amount_vnd, reason, kind) VALUES ($1,$2,$3,'CANCEL')`,
          [id, paid - reserved, `Giao thất bại: ${reason}`])
      }
      await audit(c, s.sub, 'order.delivery_closed', 'order', id, reason, { status: 'DELIVERY_FAILED' }, { status: 'CANCELLED' })
      return { ok: true, status: 'CANCELLED' }
    })
  })

  app.put('/me/orders/:id/refund-account', async (req) => {
    const s = await requireCustomer(req)
    const { id } = parse(idParams, req.params)
    const body = parse(z.object({
      bank_name: z.string().trim().min(2, 'Nhập tên ngân hàng').max(80),
      account_number: z.string().trim().regex(/^\d{6,20}$/, 'Số tài khoản gồm 6–20 chữ số'),
      account_name: z.string().trim().min(2, 'Nhập tên chủ tài khoản').max(80),
    }), req.body)
    return tx(async (c) => {
      if (!(await txq(c, `SELECT id FROM orders WHERE id=$1 AND customer_id=$2 FOR UPDATE`, [id, s.sub])).length) {
        throw errors.notFound('đơn hàng')
      }
      const rows = await txq(c, `UPDATE refund_requests SET beneficiary_bank=$2, beneficiary_account=$3, beneficiary_name=$4
        WHERE order_id=$1 AND status IN ('PENDING','APPROVED') RETURNING id`,
        [id, body.bank_name, body.account_number, body.account_name])
      if (!rows.length) throw errors.conflict('NO_OPEN_REFUND', 'Đơn không có khoản hoàn tiền đang chờ.')
      await audit(c, s.sub, 'refund.beneficiary_provided', 'order', id)
      return { ok: true }
    })
  })

  /** Recalled lots the shopper holds or has on order: shown across the account, not only on the order. */
  app.get('/me/alerts', async (req) => {
    const s = await requireCustomer(req)
    return q(
      `SELECT DISTINCT o.id AS order_id, o.code AS order_code, b.code AS batch_code, p.name AS product_name,
              r.reason, r.started_at
         FROM orders o JOIN order_lines l ON l.order_id=o.id
         JOIN order_line_allocations a ON a.order_line_id=l.id
         JOIN batches b ON b.id=a.batch_id JOIN products p ON p.id=l.product_id
         JOIN recalls r ON r.batch_id=b.id AND r.status='OPEN'
        WHERE o.customer_id=$1 AND (a.shipped_qty>0 OR a.status IN ('ACTIVE','NEEDS_REALLOCATION'))
          AND o.status<>'CANCELLED'
        ORDER BY r.started_at DESC`,
      [s.sub],
    )
  })

  /** No mail service: staff verify the caller and hand over a one-time password. */
  app.post('/admin/customers/:id/reset-password', async (req) => {
    const s = await requireAdmin(req)
    const { id } = parse(idParams, req.params)
    const { reason } = parse(z.object({ reason: z.string().trim().min(5, 'Ghi cách đã xác minh khách').max(200) }), req.body)
    const temporary = `Am-${randomBytes(9).toString('base64url')}`
    const hash = await hashPassword(temporary)
    await tx(async (c) => {
      const rows = await txq(c, `UPDATE users SET password_hash=$2, token_version=token_version+1,
          temp_password_expires_at=now() + interval '24 hours'
        WHERE id=$1 AND role='CUSTOMER' AND deleted_at IS NULL RETURNING id`, [id, hash])
      if (!rows.length) throw errors.notFound('khách hàng')
      await audit(c, s.sub, 'customer.password_reset', 'user', id, reason)
    })
    return { temporary_password: temporary }
  })

  /** Right to erasure: personal data goes, order and traceability records remain. */
  app.post('/me/delete', async (req, reply) => {
    const s = await requireCustomer(req)
    const { password } = parse(z.object({ password: z.string().min(1, 'Nhập mật khẩu để xác nhận') }), req.body)
    const unusable = await hashPassword(randomBytes(32).toString('base64'))
    await tx(async (c) => {
      const [user] = await txq<{ password_hash: string }>(c, `SELECT password_hash FROM users WHERE id=$1 FOR UPDATE`, [s.sub])
      if (!user || !(await verifyPassword(password, user.password_hash))) throw errors.invalid('Mật khẩu không đúng.')
      const busy = await txq(c, `SELECT 1 FROM orders o WHERE o.customer_id=$1
          AND (o.status IN ('PENDING','CONFIRMED','PREPARING','SHIPPING','DELIVERY_FAILED')
            OR EXISTS (SELECT 1 FROM refund_requests r WHERE r.order_id=o.id AND r.status IN ('PENDING','APPROVED'))
            OR EXISTS (SELECT 1 FROM late_bank_transfers t WHERE t.order_id=o.id AND t.refunded_at IS NULL))
        LIMIT 1`, [s.sub])
      if (busy.length) {
        throw errors.conflict('ACCOUNT_BUSY', 'Còn đơn đang xử lý hoặc khoản hoàn tiền chưa xong. Hoàn tất trước khi xóa tài khoản.')
      }
      await txq(c, `UPDATE users SET email='deleted-' || id || '@deleted.invalid', password_hash=$2, status='LOCKED',
        token_version=token_version+1, deleted_at=now() WHERE id=$1`, [s.sub, unusable])
      await txq(c, `UPDATE customer_profiles SET name='Tài khoản đã xóa', phone=NULL WHERE user_id=$1`, [s.sub])
      await txq(c, `UPDATE addresses SET recipient_name='Đã xóa', phone='', street_detail='', is_default=false,
        deleted_at=COALESCE(deleted_at, now()) WHERE user_id=$1`, [s.sub])
      for (const table of ['carts WHERE customer_id', 'customer_favourites WHERE customer_id',
        'customer_recently_viewed WHERE customer_id', 'customer_saved_promotions WHERE customer_id']) {
        await txq(c, `DELETE FROM ${table}=$1`, [s.sub])
      }
      await audit(c, s.sub, 'customer.account_deleted', 'user', s.sub)
    })
    clearAuthCookie(reply)
    return { ok: true }
  })
}
