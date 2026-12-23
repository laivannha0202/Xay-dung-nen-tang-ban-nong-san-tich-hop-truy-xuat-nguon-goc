import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { q } from '../src/db.js'
import { bootstrap, productIdBySlug, warehouseId, type AuthHeaders, type Ctx } from './helpers.js'

let ctx: Ctx
let admin: AuthHeaders
let customer: AuthHeaders
let product: string
let warehouse: string
let address: string

beforeAll(async () => {
  ctx = await bootstrap()
  admin = await ctx.admin()
  customer = await ctx.customer()
  product = await productIdBySlug('ca-chua-bien')
  warehouse = await warehouseId()
  address = (await q<{ id: string }>(`SELECT a.id FROM addresses a JOIN users u ON u.id=a.user_id
    WHERE u.email='khach1@example.com' AND a.deleted_at IS NULL LIMIT 1`))[0]!.id
}, 180000)

async function place(qty: number, method = 'COD') {
  const items = [{ product_id: product, quantity: qty }]
  const preview = await ctx.app.inject({
    method: 'POST', url: '/api/v1/checkout/preview', headers: customer, payload: { items },
  })
  const result = await ctx.app.inject({
    method: 'POST', url: '/api/v1/orders', headers: { ...customer, 'idempotency-key': randomUUID() },
    payload: { items, quote_version: preview.json().version, address_id: address, payment_method: method },
  })
  expect(result.statusCode, result.body).toBe(201)
  return result.json().order_id as string
}

const post = (url: string, payload: unknown = {}) =>
  ctx.app.inject({ method: 'POST', url: `/api/v1/${url.replace(/^\//, '')}`, headers: admin, payload: payload as object })

describe('payment confirmation rules', () => {
  it('does not mark a COD order paid before delivery', async () => {
    const order = await place(1, 'COD')
    const early = await post(`admin/orders/${order}/payment`, {})
    expect(early.statusCode).toBe(409)
    expect(early.json().error.code).toBe('PAYMENT_BLOCKED')
    expect((await q(`SELECT payment_status FROM orders WHERE id=$1`, [order]))[0]!.payment_status).toBe('UNPAID')

    await q(`UPDATE orders SET status='DELIVERED' WHERE id=$1`, [order])
    expect((await post(`admin/orders/${order}/payment`, {})).statusCode).toBe(200)
    expect((await q(`SELECT payment_status FROM orders WHERE id=$1`, [order]))[0]!.payment_status).toBe('PAID')
  })

  it('requires a bank reference to confirm a bank transfer', async () => {
    const order = await place(1, 'BANK_TRANSFER')
    const missing = await post(`admin/orders/${order}/payment`, {})
    expect(missing.statusCode).toBe(422)
    expect((await q(`SELECT payment_status FROM orders WHERE id=$1`, [order]))[0]!.payment_status).toBe('UNPAID')
  })
})

describe('shipping requires money', () => {
  it('blocks shipping an unpaid bank transfer order', async () => {
    const order = await place(1, 'BANK_TRANSFER')
    await post(`admin/orders/${order}/confirm`, {})
    const shipped = await post(`admin/orders/${order}/ship`, {})
    expect(shipped.statusCode).toBe(409)
    expect(shipped.json().error.code).toBe('PAYMENT_BLOCKED')
    expect((await q(`SELECT status FROM orders WHERE id=$1`, [order]))[0]!.status).toBe('CONFIRMED')
  })
})

describe('zero-total orders', () => {
  it('ships an order fully covered by markdown and voucher without a payment row', async () => {
    const order = await place(1, 'BANK_TRANSFER')
    await post(`admin/orders/${order}/confirm`, {})
    await q(`DELETE FROM payments WHERE order_id=$1`, [order])
    await q(`UPDATE orders SET total_vnd=0, payment_status='PAID' WHERE id=$1`, [order])
    const shipped = await post(`admin/orders/${order}/ship`, {})
    expect(shipped.statusCode, shipped.body).toBe(200)
    expect((await q(`SELECT COUNT(*)::int AS n FROM refund_requests WHERE order_id=$1`, [order]))[0]!.n).toBe(0)
  })
})

describe('refund creation is idempotent', () => {
  it('replays the same request_key and rejects a different payload', async () => {
    const order = await place(1, 'BANK_TRANSFER')
    await post(`admin/orders/${order}/payment`, { reference: `PM-REF-${randomUUID().slice(0, 8)}` })
    const total = (await q<{ total_vnd: number }>(`SELECT total_vnd FROM orders WHERE id=$1`, [order]))[0]!.total_vnd
    const key = `refund-key-${randomUUID()}`
    const payload = { order_id: order, amount_vnd: 1000, reason: 'Hoàn tiền thử nghiệm', request_key: key }

    const first = await post('admin/refunds', payload)
    expect(first.statusCode).toBe(201)
    const replay = await post('admin/refunds', payload)
    expect(replay.statusCode).toBe(200)
    expect(replay.json().id).toBe(first.json().id)
    expect((await q(`SELECT COUNT(*)::int AS n FROM refund_requests WHERE order_id=$1`, [order]))[0]!.n).toBe(1)

    const conflict = await post('admin/refunds', { ...payload, amount_vnd: 2000 })
    expect(conflict.statusCode).toBe(409)
    expect(conflict.json().error.code).toBe('IDEMPOTENCY_MISMATCH')
    expect(total).toBeGreaterThan(1000)
  })
})

describe('complaints', () => {
  it('rejects status changes on a closed complaint', async () => {
    const [user] = await q<{ id: string }>(`SELECT id FROM users WHERE email='khach1@example.com'`)
    const [complaint] = await q<{ id: string }>(`INSERT INTO complaints (code, customer_id, type, description, status)
      VALUES ($1,$2,'OTHER','Khiếu nại thử nghiệm','CLOSED') RETURNING id`, [`CP-${randomUUID().slice(0, 8)}`, user!.id])
    const reopened = await post(`admin/complaints/${complaint!.id}/status`, { status: 'PROCESSING' })
    expect(reopened.statusCode).toBe(409)
    expect(reopened.json().error.code).toBe('COMPLAINT_CLOSED')
    expect((await q(`SELECT status FROM complaints WHERE id=$1`, [complaint!.id]))[0]!.status).toBe('CLOSED')
  })
})

describe('customer spending', () => {
  it('nets completed refunds out of total spent', async () => {
    const order = await place(1, 'BANK_TRANSFER')
    await post(`admin/orders/${order}/payment`, { reference: `PM-SPENT-${randomUUID().slice(0, 8)}` })
    const [paid] = await q<{ amount: number }>(`SELECT SUM(amount_vnd)::bigint AS amount FROM payments WHERE order_id=$1 AND status='PAID'`, [order])
    const refund = await post('admin/refunds', { order_id: order, amount_vnd: 1000, reason: 'Hoàn tiền kiểm tra chi tiêu', request_key: `spent-${randomUUID()}` })
    const id = refund.json().id as string
    await post(`admin/refunds/${id}/approve`, {})
    await post(`admin/refunds/${id}/complete`, { reference: `RF-SPENT-${randomUUID().slice(0, 8)}` })

    const list = await ctx.app.inject({ url: '/api/v1/admin/customers?search=khach1@example.com', headers: admin })
    const row = (list.json().data as { email: string; spent_vnd: number }[]).find((r) => r.email === 'khach1@example.com')!
    const [allPaid] = await q<{ amount: number }>(`SELECT COALESCE(SUM(p.amount_vnd),0)::bigint AS amount FROM payments p JOIN orders o ON o.id=p.order_id JOIN users u ON u.id=o.customer_id
      WHERE u.email='khach1@example.com' AND p.status='PAID' AND NOT o.is_demo`)
    expect(row.spent_vnd).toBe(allPaid!.amount - 1000)
    expect(paid!.amount).toBeGreaterThan(0)
  })
})

describe('stock adjustments', () => {
  it('rejects more than 3 decimals and increases past harvested quantity', async () => {
    const [inv] = await q<{ warehouse_id: string; batch_id: string }>(`SELECT i.warehouse_id, i.batch_id FROM inventory i JOIN batches b ON b.id=i.batch_id WHERE b.code='LO-2026-0001' LIMIT 1`)
    const body = { warehouse_id: inv!.warehouse_id, batch_id: inv!.batch_id, reason: 'Kiểm kê thử nghiệm số lẻ' }
    const fractional = await post('admin/stock/adjustments', { ...body, quantity_delta: 1.2345 })
    expect(fractional.statusCode).toBe(422)
    const over = await post('admin/stock/adjustments', { ...body, quantity_delta: 99999 })
    expect(over.statusCode).toBe(422)
    expect(over.json().error.code).toBe('INVALID_DATA')
  })
})
