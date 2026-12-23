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

async function place(qty: number, method: 'COD' | 'BANK_TRANSFER' = 'COD') {
  const items = [{ product_id: product, quantity: qty }]
  const preview = await ctx.app.inject({ method: 'POST', url: '/api/v1/checkout/preview', headers: customer, payload: { items } })
  const result = await ctx.app.inject({
    method: 'POST', url: '/api/v1/orders', headers: { ...customer, 'idempotency-key': randomUUID() },
    payload: { items, quote_version: preview.json().version, address_id: address, payment_method: method },
  })
  expect(result.statusCode, result.body).toBe(201)
  return result.json().order_id as string
}

const post = (url: string, payload: unknown = {}) =>
  ctx.app.inject({ method: 'POST', url: `/api/v1/${url}`, headers: admin, payload: payload as object })

const detail = async (id: string) =>
  (await ctx.app.inject({ method: 'GET', url: `/api/v1/admin/orders/${id}`, headers: admin })).json()

async function ok(url: string, payload: unknown = {}) {
  const res = await post(url, payload)
  expect(res.statusCode, `${url} ${res.body}`).toBeLessThan(300)
  return res.json()
}

async function shipped(qty: number) {
  const id = await place(qty)
  await ok(`admin/orders/${id}/confirm`)
  await ok(`admin/orders/${id}/prepare`)
  await ok(`admin/orders/${id}/ship`)
  return id
}

describe('refunds for returned goods', () => {
  it('returns exactly the net goods value, shipping once, never twice per return', async () => {
    const id = await shipped(3)
    // A voucher that does not divide evenly across three units.
    await q(`UPDATE orders SET discount_vnd=10001, total_vnd=total_vnd-10001 WHERE id=$1`, [id])
    await q(`UPDATE payments SET amount_vnd=amount_vnd-10001 WHERE order_id=$1`, [id])
    await ok(`admin/orders/${id}/deliver`)
    await ok(`admin/orders/${id}/payment`)
    const order = await detail(id)
    const goodsPaid = order.subtotal_vnd - order.discount_vnd

    let remaining = 3
    for (const allocation of order.lines[0].allocations) {
      for (let i = 0; i < allocation.shipped_qty; i++, remaining--) {
        await ok(`admin/orders/${id}/returns`, {
          allocation_id: allocation.id, warehouse_id: warehouse, quantity: 1,
          reason: 'Khách trả hàng dập', request_key: randomUUID(),
        })
      }
    }
    expect(remaining).toBe(0)
    const returns = (await detail(id)).returns as { id: string; refundable_vnd: number }[]
    expect(returns.reduce((sum, r) => sum + r.refundable_vnd, 0)).toBe(goodsPaid)

    const request = (returnId: string, extra: object = {}) => post('admin/refunds', {
      order_id: id, kind: 'RETURN', return_id: returnId, reason: 'Hàng dập', request_key: randomUUID(), ...extra,
    })
    const tooMuch = await request(returns[0]!.id, { amount_vnd: returns[0]!.refundable_vnd + 1 })
    expect(tooMuch.statusCode, tooMuch.body).toBe(422)
    expect((await request(returns[0]!.id, { include_shipping: true })).statusCode).toBe(201)
    expect((await request(returns[0]!.id)).json().error?.code).toBe('RETURN_ALREADY_REFUNDED')
    expect((await request(returns[1]!.id, { include_shipping: true })).json().error?.code).toBe('SHIPPING_ALREADY_REFUNDED')
    expect((await request(returns[1]!.id)).statusCode).toBe(201)
    expect((await request(returns[2]!.id)).statusCode).toBe(201)
    const total = await q<{ total: number }>(`SELECT SUM(amount_vnd)::int AS total FROM refund_requests WHERE order_id=$1`, [id])
    expect(total[0]!.total).toBe(order.total_vnd)
  })
})

describe('money that reaches the bank', () => {
  it('records a transfer received before the cancellation but found afterwards', async () => {
    const id = await place(1, 'BANK_TRANSFER')
    await q(`UPDATE orders SET placed_at=now() - interval '2 hours' WHERE id=$1`, [id])
    await ok(`admin/orders/${id}/cancel`, { reason: 'Khách đổi ý' })
    const res = await post(`admin/orders/${id}/late-transfers`, {
      amount_vnd: 50000, reference: 'SK-TRUOC-HUY', reason: 'Sao kê về sau khi hủy',
      received_at: new Date(Date.now() - 3600_000).toISOString(),
    })
    expect(res.statusCode, res.body).toBe(201)
  })

  it('dates revenue by the bank statement, not by when it was typed in', async () => {
    const id = await place(1, 'BANK_TRANSFER')
    await q(`UPDATE orders SET placed_at=now() - interval '5 days' WHERE id=$1`, [id])
    await ok(`admin/orders/${id}/payment`, { reference: 'CK-NGAY-THUC' })
    const order = await detail(id)
    const occurred = new Date(Date.now() - 3 * 86_400_000).toISOString()
    await ok('admin/payment-statements', { entries: [{
      reference: 'CK-NGAY-THUC', kind: 'BANK_TRANSFER', target: order.code, amount_vnd: order.total_vnd, occurred_at: occurred,
    }] })
    const [payment] = await q<{ paid_at: Date }>(`SELECT paid_at FROM payments WHERE order_id=$1 AND status='PAID'`, [id])
    expect(payment!.paid_at.toISOString()).toBe(occurred)
  })
})

describe('recall while goods are on the road', () => {
  it('refuses delivery, keeps the failure path and does not count the lot as received', async () => {
    const id = await shipped(1)
    const before = await detail(id)
    const allocation = before.lines[0].allocations[0]
    const recall = await ok(`admin/batches/${allocation.batch_id}/recalls`, { reason: 'Phát hiện dư lượng vượt ngưỡng' })
    expect((await post(`admin/orders/${id}/deliver`)).json().error?.code).toBe('BATCH_BLOCKED')
    await ok(`admin/orders/${id}/delivery_failed`)
    const view = (await ctx.app.inject({ method: 'GET', url: `/api/v1/admin/recalls/${recall.id}`, headers: admin })).json()
    expect(view.contacts.find((c: { order_id: string }) => c.order_id === id).stage).toBe('FAILED')
  })
})
