import type { FastifyInstance } from 'fastify'
import { buildHomeRows, FAVOURITES_MAX, type Category, type Product } from '@agrimarket/core'
import type pg from 'pg'
import { z } from 'zod'
import { one, q, tx, txq } from '../db.js'
import { parse, pagination } from '../lib/validate.js'
import { errors } from '../lib/errors.js'
import { SELLABLE_SQL, TODAY } from '../services/invariants.js'
import { PROVINCE, normalizeVi, serviceAreaSummary, type Ward } from '../services/serviceArea.js'
import { renderTracePdf, type TracePayload } from '../services/tracePdf.js'
import { listPublicPromotions, toView } from '../services/promotions.js'

/** Availability is always derived from sellable batches, never stored on Product. */
const AVAILABILITY_LATERAL = `
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(i.on_hand_qty - i.reserved_qty), 0) AS available
      FROM inventory i JOIN batches b ON b.id = i.batch_id
     WHERE b.product_id = p.id AND ${SELLABLE_SQL}
  ) av ON true
`

const PRODUCT_LIST_SQL = `
  SELECT p.id, p.sku, p.slug, p.name, p.unit, p.base_price_vnd, p.category_id, p.requires_trace,
         p.shelf_life_days, p.origin_note, c.name AS category_name, c.slug AS category_slug,
         av.available, (av.available > 0) AS in_stock,
         p.created_at,
         (SELECT url FROM product_images WHERE product_id = p.id ORDER BY sort_order LIMIT 1) AS image,
         (SELECT COUNT(*)::int FROM product_images WHERE product_id = p.id) AS image_count,
         COALESCE((SELECT ROUND(AVG(r.rating)::numeric, 1) FROM reviews r
                    WHERE r.product_id = p.id AND r.status = 'VISIBLE'), 0) AS rating,
         (SELECT COUNT(*)::int FROM reviews r WHERE r.product_id = p.id AND r.status = 'VISIBLE') AS review_count,
         EXISTS (SELECT 1 FROM batch_promotions bp JOIN batches b ON b.id = bp.batch_id
                  JOIN inventory i ON i.batch_id = b.id
                  WHERE b.product_id = p.id AND bp.status = 'ACTIVE' AND now() BETWEEN bp.starts_at AND bp.ends_at
                    AND ${SELLABLE_SQL}) AS has_batch_promo
    FROM products p
    JOIN categories c ON c.id = p.category_id
    ${AVAILABILITY_LATERAL}
   WHERE p.status = 'ACTIVE' AND c.status = 'ACTIVE'
`

/** Rated products kept per category as the aisle candidate pool; rows only show a few of them. */
const HOME_CATEGORY_LIMIT = 8

type HomeSlot = 'featured' | 'newest' | 'catalog'
type HomeRow = Product & { slot: HomeSlot; pos: number }

interface TraceRow {
  id: string
  code: string
  harvest_date: string
  pack_date: string | null
  expiry_date: string
  harvested_qty: number
  quality_status: string
  publication_status: string
  safety_status: string
  storage_condition: string
  published_at: string | null
  is_demo: boolean
  is_expired: boolean
  near_expiry: boolean
  expired_from: string
  near_expiry_from: string
  product_name: string
  sku: string
  product_slug: string
  unit: string
  base_price_vnd: number
  product_description: string
  storage: string
  origin_note: string
  product_image: string | null
  season_code: string
  variety: string
  sown_at: string
  expected_harvest_at: string
  area_ha: number
  farm_name: string
  province: string
  district: string
  commune: string
  latitude: number | null
  longitude: number | null
  supplier_name: string
  business_type: string
  qr_id: string | null
  qr_status: TracePayload['qr_status']
  recall_id: string | null
  recall_reason: string | null
  recall_severity: string | null
  recall_started_at: string | null
  recall_status: string | null
}

function traceAlert(row: TraceRow): TracePayload['alert'] {
  if (row.safety_status === 'RECALLED') {
    return {
      level: 'RECALL', title: 'Lô hàng đã bị thu hồi',
      message: 'Ngừng sử dụng và liên hệ AgriMarket để được hướng dẫn xử lý.',
      reason: row.recall_reason ?? undefined, effective_at: row.recall_started_at,
    }
  }
  if (row.safety_status === 'HOLD') {
    return {
      level: 'HOLD', title: 'Lô hàng đang tạm giữ',
      message: row.quality_status === 'FAIL' ? 'Kết quả kiểm nghiệm không đạt. Lô không được bán.' : 'Lô đang được đánh giá và không được bán.',
      effective_at: null,
    }
  }
  if (row.quality_status === 'FAIL') {
    return { level: 'FAILED', title: 'Kiểm nghiệm không đạt', message: 'Lô không được bán.', effective_at: null }
  }
  if (row.is_expired) {
    return { level: 'EXPIRED', title: 'Lô hàng đã hết hạn', message: 'Không sử dụng sản phẩm quá hạn.', effective_at: row.expired_from }
  }
  if (row.quality_status !== 'PASS') {
    return { level: 'UNAVAILABLE', title: 'Lô chưa đủ điều kiện bán', message: 'Hồ sơ kiểm nghiệm chưa được xác nhận đạt.', effective_at: null }
  }
  if (row.near_expiry) {
    return { level: 'NEAR_EXPIRY', title: 'Lô hàng cận hạn', message: 'Kiểm tra hạn sử dụng trên bao bì.', effective_at: row.near_expiry_from }
  }
  if (row.is_demo) {
    return { level: 'DEMO', title: 'Hồ sơ minh họa', message: 'Thông tin phục vụ trình diễn.', effective_at: null }
  }
  return null
}

export async function publicRoutes(app: FastifyInstance) {
  app.get('/categories', async () => {
    return q(
      `SELECT c.id, c.slug, c.name, c.description,
              (SELECT COUNT(*)::int FROM products p WHERE p.category_id = c.id AND p.status='ACTIVE') AS product_count,
              COALESCE(c.image_url, (SELECT url FROM product_images pi JOIN products p2 ON p2.id = pi.product_id
                WHERE p2.category_id = c.id ORDER BY pi.sort_order LIMIT 1)) AS image
         FROM categories c WHERE c.status = 'ACTIVE' ORDER BY c.sort_order, c.name`,
    )
  })

  app.get('/products', async (req) => {
    const { page, pageSize } = parse(pagination, req.query ?? {})
    const filters = parse(
      z.object({
        search: z.string().trim().max(100).optional(),
        category_id: z.string().uuid().optional(),
        category_slug: z.string().optional(),
        min_price: z.coerce.number().nonnegative().optional(),
        max_price: z.coerce.number().nonnegative().optional(),
        in_stock: z.enum(['true', 'false']).optional(),
        sort: z.enum(['name', 'price_asc', 'price_desc', 'newest', 'rating']).default('newest'),
      }),
      req.query ?? {},
    )
    const params: unknown[] = []
    const where: string[] = []
    if (filters.search) {
      // Diacritic-insensitive: "ca chua" matches "cà chua" (vi_norm mirrors normalizeVi).
      params.push(`%${normalizeVi(filters.search)}%`)
      where.push(`(vi_norm(p.name) LIKE $${params.length} OR vi_norm(p.description) LIKE $${params.length} OR vi_norm(p.sku) LIKE $${params.length})`)
    }
    if (filters.category_id) {
      params.push(filters.category_id)
      where.push(`p.category_id = $${params.length}`)
    }
    if (filters.category_slug) {
      params.push(filters.category_slug)
      where.push(`c.slug = $${params.length}`)
    }
    if (filters.min_price !== undefined) {
      params.push(filters.min_price)
      where.push(`p.base_price_vnd >= $${params.length}`)
    }
    if (filters.max_price !== undefined) {
      params.push(filters.max_price)
      where.push(`p.base_price_vnd <= $${params.length}`)
    }
    const having: string[] = []
    if (filters.in_stock === 'true') having.push('av.available > 0')
    if (filters.in_stock === 'false') having.push('COALESCE(av.available,0) = 0')

    const orderBy = {
      name: 't.name ASC',
      price_asc: 't.base_price_vnd ASC',
      price_desc: 't.base_price_vnd DESC',
      newest: 't.created_at DESC',
      rating: 't.rating DESC NULLS LAST',
    }[filters.sort]

    const whereSql = where.length ? `AND ${where.join(' AND ')}` : ''
    params.push(pageSize, (page - 1) * pageSize)
    const limitIdx = params.length - 1
    const offsetIdx = params.length

    const rows = await q(
      `SELECT * FROM (${PRODUCT_LIST_SQL} ${whereSql}
        ${having.length ? `AND ${having.join(' AND ')}` : ''}) t
       ORDER BY ${orderBy}, t.id LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      params,
    )
    const countParams = params.slice(0, params.length - 2)
    // Count only what the filters read: the stock lateral runs just for the in-stock filter.
    const total = await one<{ n: number }>(
      `SELECT COUNT(*)::int AS n
         FROM products p
         JOIN categories c ON c.id = p.category_id
         ${having.length ? AVAILABILITY_LATERAL : ''}
        WHERE p.status = 'ACTIVE' AND c.status = 'ACTIVE' ${whereSql}
        ${having.length ? `AND ${having.join(' AND ')}` : ''}`,
      countParams,
    )
    return { data: rows, page, pageSize, total: total?.n ?? 0 }
  })

  /**
   * Search suggestions for the header: products first (sellable ones ranked up), then
   * categories. Same diacritic folding as /products, so typing "gao" finds "Gạo".
   */
  app.get('/search/suggest', async (req) => {
    const { q: term } = parse(z.object({ q: z.string().trim().min(1, 'Nhập từ khoá').max(100) }), req.query ?? {})
    const like = `%${normalizeVi(term)}%`
    const products = await q<Record<string, unknown>>(
      `SELECT * FROM (${PRODUCT_LIST_SQL} AND (vi_norm(p.name) LIKE $1 OR vi_norm(p.sku) LIKE $1)) t
        ORDER BY in_stock DESC, rating DESC, name LIMIT 6`,
      [like],
    )
    const categories = await q<{ id: string; slug: string; name: string }>(
      `SELECT id, slug, name FROM categories WHERE status='ACTIVE' AND vi_norm(name) LIKE $1 ORDER BY sort_order, name LIMIT 3`,
      [like],
    )
    return { products, categories }
  })

  /** Resolve favourites and history without exposing products removed from sale. */
  app.get('/products/by-ids', async (req) => {
    const { ids } = parse(z.object({ ids: z.string().max(37 * FAVOURITES_MAX) }), req.query ?? {})
    const list = ids.split(',').filter((id) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)).slice(0, FAVOURITES_MAX)
    if (list.length === 0) return { data: [] }
    const rows = await q(
      `SELECT * FROM (${PRODUCT_LIST_SQL} AND p.id = ANY($1::uuid[])) t`,
      [list],
    )
    return { data: rows }
  })

  app.get('/products/:key', async (req) => {
    const { key } = parse(z.object({ key: z.string().min(1) }), req.params)
    const isUuid = /^[0-9a-f-]{36}$/i.test(key)
    const product = await one<Record<string, unknown>>(
      `SELECT * FROM (${PRODUCT_LIST_SQL} AND (p.id::text = $1 OR p.slug = $1)) t LIMIT 1`,
      [key],
    )
    if (!product) throw errors.notFound('sản phẩm')
    void isUuid
    const id = product.id as string
    const images = await q(`SELECT url, alt FROM product_images WHERE product_id = $1 ORDER BY sort_order`, [id])
    const detail = await one(
      `SELECT description, storage, origin_note, base_price_vnd, unit, shelf_life_days, requires_trace, sku
         FROM products WHERE id = $1`,
      [id],
    )
    const categories = await one<{ name: string; slug: string }>(
      `SELECT c.name, c.slug FROM categories c WHERE c.id = (SELECT category_id FROM products WHERE id = $1)`,
      [id],
    )
    const reviews = await q(
      `SELECT r.rating, r.comment, r.created_at, COALESCE(cp.name, 'Khách hàng') AS customer_name
         FROM reviews r LEFT JOIN customer_profiles cp ON cp.user_id = r.customer_id
        WHERE r.product_id = $1 AND r.status = 'VISIBLE' ORDER BY r.created_at DESC LIMIT 20`,
      [id],
    )
    const batches = await q<{ code: string; harvest_date: string; expiry_date: string; farm_name: string; province: string; qr_token: string | null; discount_percent: number | null }>(
      `SELECT b.code, b.harvest_date, b.expiry_date, f.name AS farm_name, f.province,
              qr.token AS qr_token, bp.discount_percent
         FROM batches b
         JOIN crop_seasons s ON s.id = b.season_id
         JOIN farms f ON f.id = s.farm_id
         LEFT JOIN qr_codes qr ON qr.batch_id = b.id AND qr.status='ACTIVE'
         LEFT JOIN batch_promotions bp ON bp.batch_id = b.id AND bp.status='ACTIVE' AND now() BETWEEN bp.starts_at AND bp.ends_at
        WHERE b.product_id = $1 AND b.publication_status = 'PUBLISHED' AND b.safety_status = 'NORMAL'
          AND b.quality_status='PASS' AND b.expiry_date >= ${TODAY}
          -- A batch with nothing left to sell must not advertise a price the shopper cannot buy at.
          AND EXISTS (SELECT 1 FROM inventory i WHERE i.batch_id = b.id AND i.on_hand_qty - i.reserved_qty > 0)
        ORDER BY b.expiry_date`,
      [id],
    )
    // "Related" = same category, still sellable, best rated. Computed here so the page
    // never has to download the whole catalogue to find four neighbours.
    const related = await q(
      `SELECT * FROM (${PRODUCT_LIST_SQL} AND p.category_id = (SELECT category_id FROM products WHERE id = $1) AND p.id <> $1) t
        ORDER BY in_stock DESC, rating DESC, created_at DESC LIMIT 8`,
      [id],
    )
    return {
      ...product,
      ...detail,
      category_name: categories?.name ?? null,
      category_slug: categories?.slug ?? null,
      images,
      reviews,
      related,
      public_batches: batches,
    }
  })

  app.get('/products/:id/reviews', async (req) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params)
    const rows = await q(
      `SELECT r.rating, r.comment, r.created_at, COALESCE(cp.name, 'Khách hàng') AS customer_name
         FROM reviews r LEFT JOIN customer_profiles cp ON cp.user_id = r.customer_id
        WHERE r.product_id = $1 AND r.status = 'VISIBLE' ORDER BY r.created_at DESC LIMIT 50`,
      [id],
    )
    const summary = await one<{ avg: number; count: number }>(
      `SELECT COALESCE(ROUND(AVG(rating)::numeric,1),0) AS avg, COUNT(*)::int AS count
         FROM reviews WHERE product_id = $1 AND status='VISIBLE'`,
      [id],
    )
    return { data: rows, summary }
  })

  app.get('/home', async () => {
    // One pass over the stock lateral: the three product lists are ranked from the same
    // materialized base, so featured never repeats in newest and stock is read once.
    const [slotted, categories, stats] = await Promise.all([
      q<HomeRow>(
        `WITH base AS MATERIALIZED (${PRODUCT_LIST_SQL} AND av.available > 0),
         featured AS (
           SELECT b.id, row_number() OVER (ORDER BY b.rating DESC, b.review_count DESC, b.id) AS pos
             FROM base b ORDER BY pos LIMIT 8),
         newest AS (
           SELECT b.id, row_number() OVER (ORDER BY b.created_at DESC, b.id) AS pos
             FROM base b WHERE NOT EXISTS (SELECT 1 FROM featured f WHERE f.id = b.id)
            ORDER BY pos LIMIT 8),
         catalog AS (
           SELECT ranked.id, ranked.pos FROM (
             SELECT b.id, row_number() OVER (PARTITION BY b.category_id ORDER BY b.rating DESC NULLS LAST, b.id) AS pos
               FROM base b) ranked
            WHERE ranked.pos <= $1)
         SELECT 'featured' AS slot, f.pos::int AS pos, b.* FROM featured f JOIN base b ON b.id = f.id
         UNION ALL
         SELECT 'newest', n.pos::int, b.* FROM newest n JOIN base b ON b.id = n.id
         UNION ALL
         SELECT 'catalog', c.pos::int, b.* FROM catalog c JOIN base b ON b.id = c.id
         ORDER BY slot, pos, id`,
        [HOME_CATEGORY_LIMIT],
      ),
      q<Category>(
        `SELECT c.id, c.slug, c.name,
                (SELECT COUNT(*)::int FROM products p WHERE p.category_id=c.id AND p.status='ACTIVE') AS product_count,
                COALESCE(c.image_url, (SELECT url FROM product_images pi JOIN products p2 ON p2.id = pi.product_id
                  WHERE p2.category_id = c.id ORDER BY pi.sort_order LIMIT 1)) AS image
           FROM categories c WHERE c.status='ACTIVE' AND EXISTS (SELECT 1 FROM products p3 WHERE p3.category_id=c.id AND p3.status='ACTIVE')
          ORDER BY c.sort_order LIMIT 8`,
      ),
      one<{ products: number; batches: number }>(
        `SELECT (SELECT COUNT(*)::int FROM products WHERE status='ACTIVE') AS products,
                (SELECT COUNT(*)::int FROM batches WHERE publication_status='PUBLISHED') AS batches`,
      ),
    ])
    const pick = (slot: HomeSlot): Product[] =>
      slotted.filter((r) => r.slot === slot).map(({ slot: _slot, pos: _pos, ...product }) => product)
    const featured = pick('featured')
    const newest = pick('newest')
    const candidates = pick('catalog')
    const rows = buildHomeRows({ featured, newest, catalog: candidates, categories })
    // Send each product once: rows reference ids, and the extra objects are only the shown ones
    // featured and newest do not already carry.
    const carried = new Set([...featured, ...newest].map((p) => p.id))
    const shown = new Set([...rows.deals, ...rows.rated, ...rows.aisles.flatMap((a) => a.ids), ...rows.arrivals])
    const catalog = candidates.filter((p) => shown.has(p.id) && !carried.has(p.id))
    return { featured, newest, catalog, rows, categories, stats }
  })

  // ---------------- public trace (no auth) ----------------
  const buildTrace = async (token: string, source: string, countScan: boolean): Promise<TracePayload> => {
    const row = await one<TraceRow>(
      `SELECT b.id, b.code, b.harvest_date::text, b.pack_date::text, b.expiry_date::text, b.harvested_qty,
              b.expiry_date < ${TODAY} AS is_expired,
              b.expiry_date <= ${TODAY} + 7 AS near_expiry,
              (b.expiry_date + 1)::text AS expired_from, (b.expiry_date - 7)::text AS near_expiry_from,
              b.quality_status, b.publication_status, b.safety_status, b.storage_condition,
              b.published_at, b.is_demo,
              p.name AS product_name, p.sku, p.slug AS product_slug, p.unit, p.base_price_vnd,
              p.description AS product_description, p.storage, p.origin_note,
              (SELECT url FROM product_images WHERE product_id = p.id ORDER BY sort_order LIMIT 1) AS product_image,
              s.code AS season_code, s.variety, s.sown_at, s.expected_harvest_at, s.area_ha,
              f.name AS farm_name, f.province, f.district, f.commune, f.latitude, f.longitude,
              sup.name AS supplier_name, sup.business_type,
              qr.id AS qr_id, qr.status AS qr_status,
              r.id AS recall_id, r.reason AS recall_reason, r.severity AS recall_severity,
              r.started_at AS recall_started_at, r.status AS recall_status
         FROM qr_codes qr
         JOIN batches b ON b.id = qr.batch_id
         JOIN products p ON p.id = b.product_id
         JOIN crop_seasons s ON s.id = b.season_id
         JOIN farms f ON f.id = s.farm_id
         JOIN suppliers sup ON sup.id = f.supplier_id
         LEFT JOIN LATERAL (SELECT * FROM recalls WHERE batch_id=b.id ORDER BY started_at DESC LIMIT 1) r ON true
        WHERE qr.token = $1`,
      [token],
    )
    if (!row) throw errors.notFound('thông tin tem')
    // Draft/unpublished batches must not leak trace data (TC06, CUS-09-03).
    if (row.publication_status !== 'PUBLISHED' && !(row.published_at && row.safety_status === 'RECALLED')) {
      throw errors.notFound('thông tin tem')
    }
    if (countScan && row.qr_id) {
      await q(`INSERT INTO qr_scans (qr_id, source) VALUES ($1,$2)`, [row.qr_id, source])
    }
    const logs = await q<TracePayload['timeline'][number]>(
      `SELECT activity, activity_at, performer, materials, pesticide_name, isolation_days, note
         FROM cultivation_logs WHERE season_id = (SELECT season_id FROM batches WHERE id = $1)
          AND activity_at::date <= $2::date
        ORDER BY activity_at`,
      [row.id, row.harvest_date],
    )
    const tests = await q<TracePayload['lab_tests'][number] & { id: string }>(
      `SELECT id, laboratory, sampled_at, resulted_at, overall_result, attachment_url, notes, is_effective, is_demo
         FROM lab_tests WHERE batch_id = $1 AND is_effective ORDER BY resulted_at DESC`,
      [row.id],
    )
    // A FAIL filed after the effective result (or with no effective result at all) is not yet
    // reflected in the batch's status. Surface it so a PASS on the page is not read as final.
    const pending = await one<NonNullable<TracePayload['pending_lab_result']>>(
      `SELECT id, laboratory, sampled_at, resulted_at, overall_result, is_demo
         FROM lab_tests
        WHERE batch_id = $1 AND NOT is_effective AND overall_result = 'FAIL'
          AND (NOT EXISTS (SELECT 1 FROM lab_tests e WHERE e.batch_id = $1 AND e.is_effective)
               -- resulted_at is a date: a same-day FAIL is newer by filing time.
               OR (resulted_at, created_at) > (SELECT e.resulted_at, e.created_at FROM lab_tests e
                                                WHERE e.batch_id = $1 AND e.is_effective))
        ORDER BY resulted_at DESC, created_at DESC LIMIT 1`,
      [row.id],
    )
    const metrics = tests.length
      ? await q<TracePayload['lab_tests'][number]['metrics'][number]>(
          `SELECT m.metric, m.measured_value, m.unit, m.reference_limit, m.result
             FROM lab_test_metrics m WHERE m.lab_test_id = $1`,
          [tests[0]!.id],
        )
      : []
    const certificates = await q<TracePayload['certificates'][number]>(
      // Batch-scoped certificates belong to their batch only; farm-wide ones (batch_id NULL) cover the farm's batches.
      `SELECT c.type, c.number, c.issuer, c.valid_from, c.valid_until, c.scope
         FROM certificates c
        WHERE c.is_public
          AND c.valid_from <= ${TODAY}
          AND (c.valid_until IS NULL OR c.valid_until >= ${TODAY})
          AND (c.batch_id = $1 OR (c.batch_id IS NULL AND c.farm_id = (
                SELECT s.farm_id FROM batches b JOIN crop_seasons s ON s.id = b.season_id WHERE b.id = $1)))`,
      [row.id],
    )
    const alert = traceAlert(row)

    // No PII: supplier contact/phone/email and farm manager contacts are excluded.
    return {
      batch: {
        id: row.id, code: row.code, harvest_date: row.harvest_date, pack_date: row.pack_date,
        expiry_date: row.expiry_date, harvested_qty: row.harvested_qty,
        quality_status: row.quality_status, publication_status: row.publication_status,
        safety_status: row.safety_status, storage_condition: row.storage_condition,
        is_expired: row.is_expired, is_demo: row.is_demo,
      },
      product: {
        name: row.product_name, sku: row.sku, slug: row.product_slug, unit: row.unit,
        description: row.product_description, storage: row.storage, origin_note: row.origin_note,
        image: row.product_image,
      },
      farm: {
        name: row.farm_name, province: row.province, district: row.district, commune: row.commune,
        latitude: row.latitude, longitude: row.longitude,
      },
      supplier: { name: row.supplier_name, business_type: row.business_type },
      season: {
        code: row.season_code, variety: row.variety, sown_at: row.sown_at,
        expected_harvest_at: row.expected_harvest_at, area_ha: row.area_ha,
      },
      timeline: logs,
      lab_tests: tests.map((t) => ({
        ...t,
        metrics: t.id === tests[0]!.id ? metrics : [],
        superseded: pending !== null,
      })),
      pending_lab_result: pending,
      certificates,
      alert,
      qr_status: row.qr_status,
      recall: row.recall_id ? { reason: row.recall_reason, severity: row.recall_severity, started_at: row.recall_started_at } : null,
    }
  }

  // Counted by default (web page view). Pass `count=0` for re-reads that are not a fresh scan.
  app.get('/t/:token', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { token } = parse(z.object({ token: z.string().min(10).max(64) }), req.params)
    const { count } = parse(z.object({ count: z.enum(['0', '1']).default('1') }), req.query ?? {})
    return buildTrace(token, 'WEB', count === '1')
  })

  /** Downloadable per-batch trace report. Public payload only — no contact PII. */
  app.get('/t/:token/pdf', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { token } = parse(z.object({ token: z.string().min(10).max(64) }), req.params)
    const trace = await buildTrace(token, 'WEB', false)
    const pdf = await renderTracePdf(trace, token)
    return reply
      .type('application/pdf')
      .header('content-disposition', `inline; filename="truy-xuat-${trace.batch.code}.pdf"`)
      .send(pdf)
  })

  // App scans carry their own source tag for reporting.
  app.post('/public/trace/:token/scan', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { token } = parse(z.object({ token: z.string().min(10).max(64) }), req.params)
    const body = parse(z.object({ source: z.enum(['WEB', 'APP', 'OTHER']).default('APP') }), req.body ?? {})
    return buildTrace(token, body.source, true)
  })

  /**
   * Public offer board: the program's real state, never a forced "available". There is no
   * cart here, so a minimum is a condition to print (`subtotal = null`), while a paused,
   * ended, not-yet-started or used-up program keeps the state that says it cannot be used.
   */
  app.get('/promotions', async () => {
    const rows = await listPublicPromotions(null)
    return rows.map((p) => toView(p, null, false))
  })
}

/** Public, read-only administrative units of the delivery area (post-2025 merger). */
export async function locationRoutes(app: FastifyInstance) {
  app.get('/locations/service-area', async () => serviceAreaSummary())

  app.get('/locations/wards', async (req) => {
    const f = parse(
      z.object({
        province_code: z.string().trim().default(PROVINCE.code),
        q: z.string().trim().max(80).optional(),
        include_disabled: z.coerce.boolean().default(false),
      }),
      req.query ?? {},
    )
    if (f.province_code !== PROVINCE.code) return { data: [], total: 0 }
    const rows = await q<Ward>(
      `SELECT code, name, type, province_code, in_service_area
         FROM wards
        WHERE province_code = $1
          AND ($2::boolean OR in_service_area)
          AND ($3::text IS NULL OR search_text LIKE '%' || $3 || '%')
        ORDER BY type DESC, name`,
      [f.province_code, f.include_disabled, f.q ? normalizeVi(f.q) : null],
    )
    return { data: rows, total: rows.length }
  })

  app.get('/locations/wards/:code', async (req) => {
    const { code } = parse(z.object({ code: z.string().regex(/^\d{4,5}$/) }), req.params)
    const ward = await one<Ward>(
      `SELECT code, name, type, province_code, in_service_area FROM wards WHERE code = $1`,
      [code],
    )
    if (!ward) throw errors.notFound('xã/phường')
    return ward
  })
}
