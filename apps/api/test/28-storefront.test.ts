import { beforeAll, describe, expect, it } from 'vitest'
import { bootstrap, json, productIdBySlug, setStock, type Ctx } from './helpers.js'
import { q } from '../src/db.js'
import { lineAmountVnd } from '@agrimarket/core'

/**
 * Storefront money, trace and account fixes. Each block pins one defect that used to ship:
 * rounding drift, an overflowing order total, a batch markdown hidden from the order record,
 * price/trace data for stock that cannot be sold, scans counted on every re-read, certificates
 * leaking across sibling batches, a FAIL result hidden behind a PASS, and a profile write that
 * violated NOT NULL.
 */
let ctx: Ctx

beforeAll(async () => {
  ctx = await bootstrap()
}, 180000)

async function previewFor(product: string, qty: number) {
  return ctx.app.inject({
    method: 'POST', url: '/api/v1/checkout/preview', headers: await ctx.customer(1),
    payload: { items: [{ product_id: product, quantity: qty }], promotion_code: null },
  })
}

async function tokenForBatch(): Promise<{ token: string; batchId: string }> {
  const rows = await q<{ token: string; batch_id: string }>(
    `SELECT qr.token, qr.batch_id FROM qr_codes qr JOIN batches b ON b.id = qr.batch_id
      WHERE qr.status = 'ACTIVE' AND b.publication_status = 'PUBLISHED' LIMIT 1`,
  )
  return { token: rows[0]!.token, batchId: rows[0]!.batch_id }
}

describe('line rounding', () => {
  it('rounds the half-thousandth quantity line half-up to the dong', () => {
    // 1.005 kg × 32,500₫ = 32,662.5₫ → 32,663₫; Math.round on floats drifted this to 32,662.
    expect(lineAmountVnd(1.005, 32500)).toBe(32663)
  })
})

describe('order total ceiling', () => {
  it('rejects a checkout whose total would exceed the order ceiling, in Vietnamese', async () => {
    const product = await productIdBySlug('ca-chua-bien')
    await q(`UPDATE products SET base_price_vnd=999999999 WHERE id=$1`, [product])
    await q(
      `UPDATE inventory SET on_hand_qty=100, reserved_qty=0
        WHERE batch_id IN (SELECT id FROM batches WHERE product_id=$1)`,
      [product],
    )
    const res = await previewFor(product, 2)
    expect(res.statusCode).toBe(422)
    expect(JSON.parse(res.body).message ?? res.body).toContain('999.999.999')
    await q(`UPDATE products SET base_price_vnd=32500 WHERE id=$1`, [product])
  })
})

describe('quote exposes the list price and batch markdown separately', () => {
  it('reports gross, batch markdown and net subtotal so they reconcile', async () => {
    const product = await productIdBySlug('ca-chua-bien')
    await q(`UPDATE batch_promotions SET status='ACTIVE', starts_at=now()-interval '1 day', ends_at=now()+interval '1 day'`)
    await q(
      `UPDATE inventory SET on_hand_qty=100, reserved_qty=0
        WHERE batch_id IN (SELECT id FROM batches WHERE product_id=$1)`,
      [product],
    )
    const res = await previewFor(product, 2)
    expect(res.statusCode, res.body).toBe(200)
    const quote = await json<{ gross_subtotal_vnd: number; batch_discount_vnd: number; subtotal_vnd: number }>(res)
    expect(quote.batch_discount_vnd).toBeGreaterThan(0)
    expect(quote.gross_subtotal_vnd - quote.batch_discount_vnd).toBe(quote.subtotal_vnd)
  })
})

describe('public product price and trace only show sellable stock', () => {
  it('drops a batch with nothing left to sell from the public batch list', async () => {
    const product = await productIdBySlug('ca-chua-bien')
    await q(
      `UPDATE inventory SET on_hand_qty=reserved_qty
        WHERE batch_id IN (SELECT id FROM batches WHERE product_id=$1)`,
      [product],
    )
    const body = await json<{ public_batches: unknown[] }>(
      await ctx.app.inject({ url: '/api/v1/products/ca-chua-bien' }),
    )
    expect(body.public_batches).toHaveLength(0)
  })
})

describe('scan counting', () => {
  it('counts a plain GET as one scan and does not count when count=0', async () => {
    const { token } = await tokenForBatch()
    const before = await q<{ n: number }>(`SELECT COUNT(*)::int AS n FROM qr_scans`)
    await ctx.app.inject({ url: `/api/v1/t/${token}?count=0` })
    const afterSkip = await q<{ n: number }>(`SELECT COUNT(*)::int AS n FROM qr_scans`)
    expect(afterSkip[0]!.n).toBe(before[0]!.n)
    await ctx.app.inject({ url: `/api/v1/t/${token}` })
    const afterCount = await q<{ n: number }>(`SELECT COUNT(*)::int AS n FROM qr_scans`)
    expect(afterCount[0]!.n).toBe(before[0]!.n + 1)
  })
})

describe('lab results', () => {
  it('surfaces a newer FAIL that has not yet taken effect', async () => {
    const { token, batchId } = await tokenForBatch()
    await q(
      `INSERT INTO lab_tests (batch_id, laboratory, sampled_at, resulted_at, overall_result, is_effective)
       VALUES ($1, 'Phòng kiểm nghiệm 28', CURRENT_DATE, CURRENT_DATE + 1, 'FAIL', false)`,
      [batchId],
    )
    const trace = await json<{ pending_lab_result: { overall_result: string } | null }>(
      await ctx.app.inject({ url: `/api/v1/t/${token}?count=0` }),
    )
    expect(trace.pending_lab_result?.overall_result).toBe('FAIL')
  })
})

describe('certificates', () => {
  it('does not show a batch-scoped certificate on a sibling batch of the same farm', async () => {
    const { token, batchId } = await tokenForBatch()
    const sibling = await q<{ id: string; farm_id: string }>(
      `SELECT b.id, s.farm_id FROM batches b JOIN crop_seasons s ON s.id = b.season_id
        WHERE b.id <> $1 LIMIT 1`,
      [batchId],
    )
    const own = await q<{ farm_id: string }>(
      `SELECT s.farm_id FROM batches b JOIN crop_seasons s ON s.id = b.season_id WHERE b.id = $1`,
      [batchId],
    )
    await q(
      `INSERT INTO certificates (farm_id, batch_id, type, number, issuer, valid_from, scope, is_public)
       VALUES ($1, $2, 'VIETGAP', 'SIBLING-28', 'Test', '2020-01-01', '', true)`,
      [own[0]!.farm_id, sibling[0]!.id],
    )
    const trace = await json<{ certificates: Array<{ number: string }> }>(
      await ctx.app.inject({ url: `/api/v1/t/${token}?count=0` }),
    )
    expect(trace.certificates.map((c) => c.number)).not.toContain('SIBLING-28')
  })
})

describe('profile', () => {
  it('rejects a first profile write without a name instead of violating NOT NULL', async () => {
    const admin = await ctx.admin()
    const res = await ctx.app.inject({
      method: 'PATCH', url: '/api/v1/me', headers: admin, payload: { phone: '0900000028' },
    })
    expect(res.statusCode).toBe(422)
  })
})
