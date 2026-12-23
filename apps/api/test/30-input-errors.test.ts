import { beforeAll, describe, expect, it } from 'vitest'
import { q } from '../src/db.js'
import { bootstrap, type AuthHeaders, type Ctx } from './helpers.js'

let ctx: Ctx
let admin: AuthHeaders

beforeAll(async () => {
  ctx = await bootstrap()
  admin = await ctx.admin()
}, 180000)

const send = (method: 'POST' | 'PATCH', url: string, payload: object) =>
  ctx.app.inject({ method, url: `/api/v1/${url}`, headers: admin, payload })

describe('bad input gets a clear error, not a server error', () => {
  it('refuses a duplicate purchase order code', async () => {
    const [supplier] = await q<{ id: string }>(`SELECT id FROM suppliers WHERE status='ACTIVE' LIMIT 1`)
    const body = { supplier_id: supplier!.id, code: 'PO-TRUNG', due_date: '2030-01-01' }
    expect((await send('POST', 'admin/purchases', body)).statusCode).toBe(201)
    const again = await send('POST', 'admin/purchases', body)
    expect(again.statusCode, again.body).toBe(409)
    expect(again.json().error.message).toBe('Mã đơn mua đã tồn tại.')
  })

  it('refuses a promotion ending before it starts', async () => {
    const res = await send('POST', 'admin/promotions', {
      code: 'NGUOCNGAY', name: 'Ngược ngày', type: 'PERCENT', value: 10,
      start_at: '2030-02-01T00:00:00Z', end_at: '2030-01-01T00:00:00Z',
    })
    expect(res.statusCode, res.body).toBe(422)
  })

  it('shows a FAIL filed later on the same day as the effective PASS', async () => {
    const [batch] = await q<{ id: string; token: string }>(
      `SELECT b.id, c.token FROM batches b JOIN qr_codes c ON c.batch_id=b.id AND c.status='ACTIVE' WHERE b.code='LO-2026-0001'`)
    await q(`INSERT INTO lab_tests (batch_id, laboratory, sampled_at, resulted_at, overall_result)
             SELECT batch_id, laboratory, sampled_at, resulted_at, 'FAIL' FROM lab_tests WHERE batch_id=$1 AND is_effective`, [batch!.id])
    const res = await ctx.app.inject({ url: `/api/v1/t/${batch!.token}?count=0` })
    expect(res.json().pending_lab_result?.overall_result).toBe('FAIL')
  })

  it('never lets concurrent increases in two warehouses exceed the harvest', async () => {
    const [batch] = await q<{ id: string; warehouse_id: string; harvested_qty: number }>(
      `SELECT b.id, i.warehouse_id, b.harvested_qty FROM batches b JOIN inventory i ON i.batch_id=b.id WHERE b.code='LO-2026-0002'`)
    const [second] = await q<{ id: string }>(`INSERT INTO warehouses (code, name) VALUES ('KHO-T2','Kho thử') RETURNING id`)
    await q(`INSERT INTO inventory (warehouse_id, batch_id, on_hand_qty, reserved_qty) VALUES ($1,$2,0,0)`, [second!.id, batch!.id])
    const [used] = await q<{ n: number }>(`SELECT COALESCE((SELECT SUM(on_hand_qty) FROM inventory WHERE batch_id=$1),0)
      + COALESCE((SELECT SUM(shipped_qty) FROM order_line_allocations WHERE batch_id=$1),0) AS n`, [batch!.id])
    const free = batch!.harvested_qty - used!.n
    // Leave exactly 10 units of headroom, then ask for 10 in both warehouses at once.
    if (free < 10) await q(`UPDATE batches SET harvested_qty = harvested_qty + $2 WHERE id=$1`, [batch!.id, 10 - free])
    else await q(`UPDATE inventory SET on_hand_qty = on_hand_qty + $3 WHERE batch_id=$1 AND warehouse_id=$2`, [batch!.id, batch!.warehouse_id, free - 10])
    const results = await Promise.all([batch!.warehouse_id, second!.id].map((warehouse_id) =>
      send('POST', 'admin/stock/adjustments', { warehouse_id, batch_id: batch!.id, quantity_delta: 10, reason: 'Kiểm đếm bổ sung' })))
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 422])
  })

  it('restores a hidden review, and only a hidden one', async () => {
    const [review] = await q<{ id: string }>(`SELECT id FROM reviews WHERE status='VISIBLE' LIMIT 1`)
    expect((await send('POST', `admin/reviews/${review!.id}/show`, {})).statusCode).toBe(409)
    expect((await send('POST', `admin/reviews/${review!.id}/hide`, { reason: 'Nội dung quảng cáo' })).statusCode).toBe(200)
    expect((await send('POST', `admin/reviews/${review!.id}/show`, {})).statusCode).toBe(200)
  })

  it('refuses a phone number that cannot be dialled, but lets it be cleared', async () => {
    await q(`INSERT INTO customer_profiles (user_id, name) SELECT id, 'Quản trị' FROM users WHERE role='ADMIN'
             ON CONFLICT (user_id) DO NOTHING`)
    expect((await send('PATCH', 'me', { phone: '12' })).statusCode).toBe(422)
    expect((await send('PATCH', 'me', { phone: '' })).statusCode).toBe(200)
  })
})
