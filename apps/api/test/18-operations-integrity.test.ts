import { randomUUID } from 'node:crypto'
import { beforeAll, expect, it } from 'vitest'
import { q } from '../src/db.js'
import { todayVN } from '../src/services/invariants.js'
import { batchIdByCode, bootstrap, productIdBySlug, warehouseId, type AuthHeaders, type Ctx } from './helpers.js'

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

async function lot(code: string, stock: number, harvested = 30) {
  const [batch] = await q<{ id: string }>(`INSERT INTO batches
    (code, season_id, product_id, harvest_date, pack_date, expiry_date, harvested_qty,
     quality_status, publication_status, published_at)
    SELECT $1, season_id, product_id, current_date-1, current_date-1, current_date+30, $2,
      'PASS', 'PUBLISHED', now() FROM batches WHERE code='LO-2026-0001' RETURNING id`, [code, harvested])
  await q(`INSERT INTO qr_codes (batch_id, token) VALUES ($1,$2)`, [batch!.id, code])
  if (stock) await q(`INSERT INTO inventory (warehouse_id,batch_id,on_hand_qty,received_at)
    VALUES ($1,$2,$3, now()-interval '1 year')`, [warehouse, batch!.id, stock])
  return batch!.id
}

async function place(qty: number, method = 'COD') {
  const items = [{ product_id: product, quantity: qty }]
  const preview = await ctx.app.inject({
    method: 'POST', url: '/api/v1/checkout/preview', headers: customer, payload: { items },
  })
  expect(preview.statusCode, preview.body).toBe(200)
  const result = await ctx.app.inject({
    method: 'POST', url: '/api/v1/orders', headers: { ...customer, 'idempotency-key': randomUUID() },
    payload: { items, quote_version: preview.json().version, address_id: address, payment_method: method },
  })
  expect(result.statusCode, result.body).toBe(201)
  return result.json().order_id as string
}

function post(path: string, payload: Record<string, unknown> = {}, headers = admin) {
  return ctx.app.inject({ method: 'POST', url: `/api/v1${path}`, headers, payload })
}

async function allocations(orderId: string) {
  return q<{ id: string; batch_id: string; status: string; reserved_qty: number; shipped_qty: number }>(
    `SELECT a.* FROM order_line_allocations a JOIN order_lines l ON l.id=a.order_line_id WHERE l.order_id=$1
      ORDER BY a.batch_id, a.id`, [orderId])
}

async function balances(batchId: string) {
  const [row] = await q(`SELECT on_hand_qty, reserved_qty FROM inventory WHERE batch_id=$1 AND warehouse_id=$2`, [batchId, warehouse])
  return row
}

it('rejects another product and ships a partial replacement with repeated batch/warehouse allocations exactly once', async () => {
  const original = await lot('qa-partial-original', 10)
  const substitute = await lot('qa-partial-substitute', 20)
  const order = await place(10)
  const [source] = await allocations(order)
  expect(source?.batch_id).toBe(original)
  const total = (await q(`SELECT total_vnd FROM orders WHERE id=$1`, [order]))[0]
  const swap = (batchId: string, quantity: number) => post(`/admin/orders/${order}/reallocate`, {
    allocation_id: source!.id, batch_id: batchId, quantity, reason: 'Đổi lô theo yêu cầu kiểm thử',
  })
  const invalid = await swap(await batchIdByCode('LO-2026-0005'), 4)
  expect(invalid.statusCode).toBe(422)
  expect(await balances(original)).toEqual({ on_hand_qty: 10, reserved_qty: 10 })
  expect(await allocations(order)).toEqual([source])
  expect((await swap(substitute, 4)).statusCode).toBe(200)
  expect(await balances(original)).toEqual({ on_hand_qty: 10, reserved_qty: 6 })
  expect(await balances(substitute)).toEqual({ on_hand_qty: 20, reserved_qty: 4 })
  expect((await swap(substitute, 2)).statusCode).toBe(200)
  const shipped = await post(`/admin/orders/${order}/ship`)
  expect(shipped.statusCode, shipped.body).toBe(200)
  expect(await balances(original)).toEqual({ on_hand_qty: 6, reserved_qty: 0 })
  expect(await balances(substitute)).toEqual({ on_hand_qty: 14, reserved_qty: 0 })
  expect((await q(`SELECT total_vnd FROM orders WHERE id=$1`, [order]))[0]).toEqual(total)
  expect((await allocations(order)).reduce((sum, a) => sum + a.shipped_qty, 0)).toBe(10)
  await q(`UPDATE inventory SET received_at=now() WHERE batch_id IN ($1,$2)`, [original, substitute])
})

it('releases only the recalled lot, blocks shipment with a deficit and ships the replacement after recovery', async () => {
  const original = await lot('qa-recall-original', 4)
  const substitute = await lot('qa-recall-substitute', 30)
  const order = await place(10)
  const recalled = await post(`/admin/batches/${original}/recalls`, { reason: 'Thu hồi lô trong kịch bản kiểm thử' })
  expect(recalled.statusCode, recalled.body).toBe(201)
  expect(await balances(original)).toEqual({ on_hand_qty: 4, reserved_qty: 0 })
  expect(await balances(substitute)).toEqual({ on_hand_qty: 30, reserved_qty: 6 })
  expect((await post(`/admin/orders/${order}/ship`)).json().error.code).toBe('INVALID_ALLOCATIONS')
  const missing = (await allocations(order)).find((a) => a.status === 'NEEDS_REALLOCATION')
  expect(missing?.reserved_qty).toBe(4)
  for (const quantity of [1, 3]) {
    const changed = await post(`/admin/orders/${order}/reallocate`, {
      allocation_id: missing!.id, batch_id: substitute, quantity, reason: 'Khôi phục phân bổ cho đơn',
    })
    expect(changed.statusCode, changed.body).toBe(200)
    expect((await q(`SELECT needs_reallocation FROM orders WHERE id=$1`, [order]))[0]?.needs_reallocation).toBe(quantity === 1)
  }
  expect((await post(`/admin/orders/${order}/ship`)).statusCode).toBe(200)
  expect((await post(`/admin/orders/${order}/deliver`)).statusCode).toBe(200)
  const detail = await ctx.app.inject({ url: `/api/v1/me/orders/${order}`, headers: customer })
  const shipped = detail.json().lines[0].allocations.filter((a: { shipped_qty: number }) => a.shipped_qty > 0)
  expect(shipped.map((a: { qr_token: string }) => a.qr_token)).toEqual(Array(shipped.length).fill('qa-recall-substitute'))
  expect(await balances(substitute)).toEqual({ on_hand_qty: 20, reserved_qty: 0 })
  await q(`UPDATE inventory SET received_at=now() WHERE batch_id=$1`, [substitute])
})

it('serializes recall against shipment and preserves the legal outcome with no inventory mismatch', async () => {
  const batch = await lot('qa-recall-concurrent', 10)
  const order = await place(4)
  const [recall, shipped] = await Promise.all([
    post(`/admin/batches/${batch}/recalls`, { reason: 'Thu hồi đồng thời lúc xuất kho' }),
    post(`/admin/orders/${order}/ship`),
  ])
  expect(recall.statusCode, recall.body).toBe(201)
  expect([200, 409]).toContain(shipped.statusCode)
  expect(await balances(batch)).toEqual({ on_hand_qty: shipped.statusCode === 200 ? 6 : 10, reserved_qty: 0 })
  expect(recall.json().shipped_orders).toBe(shipped.statusCode === 200 ? 1 : 0)
  expect(recall.json().reconciliation_orders).toBe(0)
})

it('keeps the old QR and the recall warning after failed and passed lab tests', async () => {
  const token = 'qa-history-original'
  const batch = await lot(token, 0)
  const [qr] = await q<{ id: string }>(`SELECT id FROM qr_codes WHERE token=$1`, [token])
  const replaced = await post(`/admin/qr-codes/${qr!.id}/regenerate`, { reason: 'Tem cũ bị mất bản in' })
  expect(replaced.statusCode, replaced.body).toBe(200)
  expect((await post(`/admin/qr-codes/${qr!.id}/regenerate`, { reason: 'Yêu cầu thay tem lần hai' })).statusCode).toBe(409)
  expect((await post(`/admin/batches/${batch}/recalls`, { reason: 'Thu hồi sau khi thay tem' })).statusCode).toBe(201)
  for (const result of ['FAIL', 'PASS']) {
    const record = await post(`/admin/batches/${batch}/lab-tests`, {
      laboratory: 'Phòng thử nghiệm', sampled_at: todayVN(-1), resulted_at: todayVN(),
      metrics: [{ metric: 'Kiểm thử', measured_value: 'Mẫu', result }],
    })
    expect(record.statusCode, record.body).toBe(201)
    expect((await post(`/admin/lab-tests/${record.json().id}/confirm`, { reason: 'Xác nhận kết quả kiểm thử' })).statusCode).toBe(200)
  }
  expect((await post(`/admin/batches/${batch}/publish`)).statusCode).toBe(422)
  for (const [issued, status] of [[token, 'REPLACED'], [replaced.json().token, 'ACTIVE']]) {
    const trace = await ctx.app.inject({ url: `/api/v1/t/${issued}` })
    expect(trace.statusCode, trace.body).toBe(200)
    expect(trace.json()).toMatchObject({ qr_status: status, alert: { level: 'RECALL' }, batch: { id: batch, safety_status: 'RECALLED' } })
  }
})

it('rejects normal payment after cancellation and serializes competing refunds against collected money', async () => {
  const cancelled = await place(1, 'BANK_TRANSFER')
  expect((await post(`/me/orders/${cancelled}/cancel`, { reason: 'Hủy trước khi chuyển khoản' }, customer)).statusCode).toBe(200)
  expect((await post(`/admin/orders/${cancelled}/payment`)).statusCode).toBe(409)
  expect((await q(`SELECT status FROM payments WHERE order_id=$1`, [cancelled]))[0]?.status).toBe('UNPAID')

  const order = await place(1, 'BANK_TRANSFER')
  expect((await post(`/admin/orders/${order}/payment`, { reference: 'QA-REFUND-PAYMENT' })).statusCode).toBe(200)
  const { total_vnd: total } = (await q<{ total_vnd: number }>(`SELECT total_vnd FROM orders WHERE id=$1`, [order]))[0]!
  const refund = (key: string) => post('/admin/refunds', { order_id: order, amount_vnd: total - 1, reason: 'Kiểm tra hoàn tiền đồng thời', request_key: key })
  const concurrent = await Promise.all([refund('concurrent-a-1'), refund('concurrent-b-1')])
  expect(concurrent.map((r) => r.statusCode).sort()).toEqual([201, 422])
  expect((await post(`/me/orders/${order}/cancel`, { reason: 'Hủy đơn đã thanh toán' }, customer)).statusCode).toBe(200)
  expect((await q(`SELECT SUM(amount_vnd) AS total FROM refund_requests WHERE order_id=$1`, [order]))[0]?.total).toBe(total)
})

it('caps source receipts across two warehouses and recognizes a retry of the accepted receipt', async () => {
  const batch = await lot('qa-receipt-ceiling', 0, 10)
  const [other] = await q<{ id: string }>(`INSERT INTO warehouses (code,name) VALUES ('QA-OTHER','Kho kiểm thử') RETURNING id`)
  const bodies = [warehouse, other!.id].map((id) => ({
    warehouse_id: id, batch_id: batch, quantity: 6, receipt_key: randomUUID(),
  }))
  const receipts = await Promise.all(bodies.map((body) => post('/admin/stock/receipts', body)))
  expect(receipts.map((r) => r.statusCode).sort()).toEqual([201, 409])
  const accepted = bodies[receipts.findIndex((r) => r.statusCode === 201)]!
  expect((await post('/admin/stock/receipts', accepted)).statusCode).toBe(201)
  expect((await post('/admin/stock/receipts', { ...accepted, quantity: 1 })).statusCode).toBe(409)
  expect((await q(`SELECT SUM(on_hand_qty) AS total FROM inventory WHERE batch_id=$1`, [batch]))[0]?.total).toBe(6)
})

it('rejects an order and line mismatch even when the same customer owns both', async () => {
  const order = await place(1)
  const other = await place(1)
  const [line] = await q<{ id: string }>(`SELECT id FROM order_lines WHERE order_id=$1`, [other])
  const complaint = await post('/me/complaints', {
    order_id: order, order_line_id: line!.id, type: 'QUALITY', description: 'Hai tham chiếu không cùng một đơn.',
  }, customer)
  expect(complaint.statusCode).toBe(422)
})

it('records and refunds a late transfer without recognizing a sale or reopening the cancelled order', async () => {
  const order = await place(1, 'BANK_TRANSFER')
  expect((await post(`/admin/orders/${order}/cancel`, { reason: 'Hủy bởi quản trị viên' })).statusCode).toBe(200)
  const receivedAt = new Date().toISOString()
  const body = { amount_vnd: 30_000, reference: 'QA-LATE-IN', received_at: receivedAt, reason: 'Đối chiếu sao kê đã nhận tiền' }
  const receipt = await post(`/admin/orders/${order}/late-transfers`, body)
  expect(receipt.statusCode, receipt.body).toBe(201)
  expect((await post(`/admin/orders/${order}/late-transfers`, body)).statusCode).toBe(409)
  const refund = () => post(`/admin/late-transfers/${receipt.json().id}/refund`, { reference: 'QA-LATE-OUT' })
  expect((await Promise.all([refund(), refund()])).map((r) => r.statusCode).sort()).toEqual([200, 409])
  expect((await q(`SELECT status, payment_status FROM orders WHERE id=$1`, [order]))[0]).toEqual({
    status: 'CANCELLED', payment_status: 'UNPAID',
  })
  expect(await q(`SELECT id FROM payments WHERE order_id=$1 AND status='PAID'`, [order])).toHaveLength(0)
})

it('conserves stock across transfer retries and approves only a current physical count', async () => {
  const batch = await lot('qa-stock-count', 0, 30)
  const [other] = await q<{ id: string }>(`INSERT INTO warehouses (code,name) VALUES ('QA-COUNT','Kho kiểm kê') RETURNING id`)
  expect((await post('/admin/stock/receipts', { batch_id: batch, warehouse_id: warehouse, quantity: 20 })).statusCode).toBe(201)
  const recordCount = (counted_qty: number) => post('/admin/stock/counts', {
    batch_id: batch, warehouse_id: warehouse, counted_qty, reason: 'Đếm thực tế khi kiểm kê',
  })
  const initialCount = await recordCount(19)
  expect(initialCount.statusCode, initialCount.body).toBe(201)
  const transfer = {
    transfer_key: randomUUID(), batch_id: batch, from_warehouse_id: warehouse, to_warehouse_id: other!.id,
    quantity: 7, reason: 'Điều chuyển giữa hai kho',
  }
  const moves = await Promise.all([post('/admin/stock/transfers', transfer), post('/admin/stock/transfers', transfer)])
  expect(moves.map((r) => r.statusCode)).toEqual([201, 201])
  expect(await balances(batch)).toEqual({ on_hand_qty: 13, reserved_qty: 0 })
  expect((await q(`SELECT SUM(on_hand_qty) AS total FROM inventory WHERE batch_id=$1`, [batch]))[0]?.total).toBe(20)
  expect((await post(`/admin/stock/counts/${initialCount.json().id}/approve`)).json().error.code).toBe('STALE_STOCK_COUNT')
  const counted = await recordCount(12)
  expect(counted.statusCode, counted.body).toBe(201)
  expect((await post(`/admin/stock/counts/${counted.json().id}/approve`)).statusCode).toBe(200)
  expect((await post(`/admin/stock/counts/${counted.json().id}/approve`)).statusCode).toBe(200)
  expect(await balances(batch)).toEqual({ on_hand_qty: 12, reserved_qty: 0 })
  const report = await ctx.app.inject({ url: '/api/v1/admin/stock/reconciliation', headers: admin })
  expect(report.statusCode, report.body).toBe(200)
  expect(report.json().filter((row: { batch_id: string }) => row.batch_id === batch)).toEqual([])
})
