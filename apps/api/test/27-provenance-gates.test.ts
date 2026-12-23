import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { q, tx } from '../src/db.js'
import { receiveStock } from '../src/services/stockReceipt.js'
import { todayVN } from '../src/services/invariants.js'
import { bootstrap, productIdBySlug, warehouseId, type AuthHeaders, type Ctx } from './helpers.js'

let ctx: Ctx
let admin: AuthHeaders
let adminId: string
let warehouse: string
let product: string
let season: { id: string; product_id: string; sown_at: string }

beforeAll(async () => {
  ctx = await bootstrap()
  admin = await ctx.admin()
  warehouse = await warehouseId()
  product = await productIdBySlug('ca-chua-bien')
  adminId = (await q<{ id: string }>(`SELECT id FROM users WHERE role='ADMIN' LIMIT 1`))[0]!.id
  ;[season] = await q(`SELECT id, product_id, to_char(sown_at,'YYYY-MM-DD') AS sown_at FROM crop_seasons WHERE code='SS-2026-0001'`)
}, 180000)

function code(prefix: string) {
  return `${prefix}${randomUUID().slice(0, 6).toUpperCase()}`
}

// Inserts a batch directly so each test controls the exact dates and states it needs.
async function insertBatch(opts: { harvest: string; onHand?: number; harvested?: number; publication?: string; safety?: string }) {
  const [b] = await q<{ id: string }>(
    `INSERT INTO batches (code, season_id, product_id, harvest_date, pack_date, expiry_date, harvested_qty,
       quality_status, publication_status, safety_status)
     VALUES ($1,$2,$3,$4,$4,$4::date + 30,$5,'PASS',$6,$7) RETURNING id`,
    [code('LO27'), season.id, season.product_id, opts.harvest, opts.harvested ?? 30,
      opts.publication ?? 'DRAFT', opts.safety ?? 'NORMAL'],
  )
  if (opts.onHand !== undefined) {
    await q(`INSERT INTO inventory (warehouse_id, batch_id, on_hand_qty, received_at) VALUES ($1,$2,$3, now()-interval '1 year')`,
      [warehouse, b!.id, opts.onHand])
  }
  return b!.id
}

function post(path: string, payload: Record<string, unknown>) {
  return ctx.app.inject({ method: 'POST', url: `/api/v1${path}`, headers: admin, payload })
}

describe('provenance gates', () => {
  it('rejects a batch harvested before its season was sown', async () => {
    // A season without pesticide logs, so only the sowing rule can reject this harvest.
    const [fresh] = await q<{ id: string }>(
      `INSERT INTO crop_seasons (farm_id, product_id, code, variety, area_ha, sown_at, expected_harvest_at)
       SELECT farm_id, product_id, $1, variety, area_ha, sown_at, expected_harvest_at FROM crop_seasons WHERE id=$2
       RETURNING id`, [code('SSX'), season.id])
    const res = await post('/admin/batches', {
      season_id: fresh!.id, code: code('LOS'), harvest_date: todayVN(-400), pack_date: todayVN(-400),
      expiry_date: todayVN(30), harvested_qty: 10,
    })
    expect(res.statusCode).toBe(422)
    expect(res.json().error.code).toBe('INVALID_DATA')
    expect(res.json().error.field_errors.harvest_date).toContain('gieo')
  })

  it('rejects a batch harvested in the future', async () => {
    const res = await post('/admin/batches', {
      season_id: season.id, code: code('LOF'), harvest_date: todayVN(1), pack_date: todayVN(1),
      expiry_date: todayVN(30), harvested_qty: 10,
    })
    expect(res.statusCode).toBe(422)
    expect(res.json().error.field_errors.harvest_date).toContain('sau hôm nay')
  })

  it('rejects packing before harvest and expiry on or before packing', async () => {
    const packBefore = await post('/admin/batches', {
      season_id: season.id, code: code('LOP'), harvest_date: todayVN(0), pack_date: todayVN(-1),
      expiry_date: todayVN(30), harvested_qty: 10,
    })
    expect(packBefore.statusCode).toBe(422)
    expect(packBefore.json().error.field_errors.pack_date).toContain('đóng gói')

    const expiryOnPack = await post('/admin/batches', {
      season_id: season.id, code: code('LOE'), harvest_date: todayVN(0), pack_date: todayVN(0),
      expiry_date: todayVN(0), harvested_qty: 10,
    })
    expect(expiryOnPack.statusCode).toBe(422)
    expect(expiryOnPack.json().error.field_errors.expiry_date).toContain('đóng gói')
  })

  it('rejects a lab sample taken before harvest', async () => {
    const batchId = await insertBatch({ harvest: todayVN(0) })
    const res = await post(`/admin/batches/${batchId}/lab-tests`, {
      laboratory: 'Phòng thử nghiệm', sampled_at: todayVN(-1), resulted_at: todayVN(0),
      metrics: [{ metric: 'Dư lượng', measured_value: '0.1', unit: 'mg/kg', reference_limit: '≤0.05', result: 'PASS' }],
    })
    expect(res.statusCode).toBe(422)
    expect(res.json().error.field_errors.sampled_at).toContain('thu hoạch')
  })

  it('rejects a certificate whose validity ends before it starts', async () => {
    const res = await post('/admin/certificates', {
      type: 'VietGAP', number: 'CN-27-0001', issuer: 'Trung tâm thử nghiệm', valid_from: '2027-01-01', valid_until: '2026-01-01',
      farm_id: (await q<{ farm_id: string }>(`SELECT farm_id FROM crop_seasons WHERE id=$1`, [season.id]))[0]!.farm_id,
    })
    expect(res.statusCode).toBe(422)
    expect(res.json().error.field_errors.valid_until).toBeTruthy()
  })

  it('locks product unit once the product has batches', async () => {
    const res = await ctx.app.inject({
      method: 'PATCH', url: `/api/v1/admin/products/${product}`, headers: admin, payload: { unit: 'bó' },
    })
    expect(res.statusCode).toBe(409)
    expect(res.json().error.code).toBe('PRODUCT_UNIT_LOCKED')
  })

  it('rejects a stock count that would push batch total above harvested quantity', async () => {
    const batchId = await insertBatch({ harvest: todayVN(0), harvested: 30, onHand: 30 })
    const over = await post('/admin/stock/counts', {
      batch_id: batchId, warehouse_id: warehouse, counted_qty: 31, reason: 'Kiểm kê đối chiếu thực tế',
    })
    expect(over.statusCode).toBe(409)
    expect(over.json().error.code).toBe('COUNT_EXCEEDS_HARVEST')

    const within = await post('/admin/stock/counts', {
      batch_id: batchId, warehouse_id: warehouse, counted_qty: 30, reason: 'Kiểm kê đối chiếu thực tế',
    })
    expect(within.statusCode).toBe(201)
  })

  it('keeps FIFO age when stock is added to an existing position', async () => {
    const batchId = await insertBatch({ harvest: todayVN(0), harvested: 30, onHand: 5 })
    const [before] = await q<{ received_at: string }>(
      `SELECT received_at::text FROM inventory WHERE batch_id=$1 AND warehouse_id=$2`, [batchId, warehouse])
    await tx((c) => receiveStock(c, adminId, {
      warehouse_id: warehouse, batch_id: batchId, quantity: 3, reason: 'Nhập bổ sung kiểm thử',
    }))
    const [after] = await q<{ received_at: string; on_hand_qty: number }>(
      `SELECT received_at::text, on_hand_qty FROM inventory WHERE batch_id=$1 AND warehouse_id=$2`, [batchId, warehouse])
    expect(after!.on_hand_qty).toBe(8)
    expect(after!.received_at).toBe(before!.received_at)
  })

  it('stores loss value per row as a rounded integer column', async () => {
    const batchId = await insertBatch({ harvest: todayVN(0), harvested: 30, onHand: 5 })
    await q(`INSERT INTO inventory_losses (warehouse_id, batch_id, quantity, kind, reason, unit_cost_vnd, request_key, recorded_by)
             VALUES ($1,$2,1.5,'SHRINKAGE','Hao hụt kiểm thử',333,$3,$4)`, [warehouse, batchId, randomUUID(), adminId])
    const [row] = await q<{ loss_vnd: number }>(`SELECT loss_vnd FROM inventory_losses WHERE batch_id=$1`, [batchId])
    expect(row!.loss_vnd).toBe(500)
  })

  it('dashboard series reports gross, refunded and net revenue per day', async () => {
    const res = await ctx.app.inject({ url: '/api/v1/admin/dashboard', headers: admin })
    expect(res.statusCode).toBe(200)
    const series = res.json().series as { gross: number; refunded: number; revenue: number }[]
    expect(series).toHaveLength(14)
    for (const d of series) expect(d.revenue).toBe(d.gross - d.refunded)
  })

  it('product detail exposes free and sellable quantities instead of available', async () => {
    const res = await ctx.app.inject({ url: `/api/v1/admin/products/${product}`, headers: admin })
    expect(res.statusCode).toBe(200)
    const batches = res.json().batches as Record<string, unknown>[]
    expect(batches.length).toBeGreaterThan(0)
    for (const b of batches) {
      expect(b).not.toHaveProperty('available')
      expect(typeof b.free_qty).toBe('number')
      expect(b.sellable_qty as number).toBeLessThanOrEqual(b.free_qty as number)
    }
  })

  // Runs last: a late pesticide log holds batches of the shared seed season.
  it('a late pesticide log that breaks isolation puts the batch on HOLD', async () => {
    const batchId = await insertBatch({ harvest: todayVN(0), harvested: 30, onHand: 5, publication: 'PUBLISHED' })
    const res = await post(`/admin/seasons/${season.id}/logs`, {
      activity: 'PESTICIDE', activity_at: todayVN(0), performer: 'Tester', materials: '',
      pesticide_name: 'Thuốc kiểm thử', isolation_days: 7, note: '',
    })
    expect(res.statusCode).toBe(201)
    const [b] = await q<{ safety_status: string }>(`SELECT safety_status FROM batches WHERE id=$1`, [batchId])
    expect(b!.safety_status).toBe('HOLD')
  })
})
