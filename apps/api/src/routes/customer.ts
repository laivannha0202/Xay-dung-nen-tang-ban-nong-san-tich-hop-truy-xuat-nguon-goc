import { createHash } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { FAVOURITES_MAX, RECENTLY_VIEWED_MAX, type ProductMemory } from '@agrimarket/core'
import { cancelOrder } from '../services/orderCancellation.js'
import { storeInfo } from '../services/storeSettings.js'
import { one, q, tx, txq, type Tx } from '../db.js'
import { parse, pagination } from '../lib/validate.js'
import { requireCustomer, requireUser } from '../lib/auth.js'
import { AppError, errors } from '../lib/errors.js'
import { SELLABLE_SQL, quantityAllowed, roundQty } from '../services/invariants.js'
import { PROVINCE, requireServiceableWard, serviceAreaSummary } from '../services/serviceArea.js'
import { FREE_SHIP_THRESHOLD_VND } from '../services/pricing.js'
import { lineAmountVnd } from '@agrimarket/core'
import {
  allocateAndReserve,
  audit,
  buildQuote,
  type Quote,
  nextOrderCode,
  shipFeeFor,
} from '../services/pricing.js'
import {
  consumePromotionUse,
  PromotionUsedUp,
  listPublicPromotions,
  listWallet,
  savedCodes,
  toView,
} from '../services/promotions.js'

/**
 * Address input: the client only picks a ward *code*; names come from `wards`,
 * so a tampered payload cannot smuggle an out-of-province or disabled ward.
 * `district` is legacy-only (kept for historical snapshots).
 */
const addressSchema = z.object({
  recipient_name: z.string().trim().min(2, 'Vui lòng nhập tên người nhận').max(80),
  phone: z
    .string()
    .trim()
    .regex(/^0\d{8,10}$/, 'Số điện thoại không hợp lệ (VD: 0901234567)'),
  ward_code: z.string().trim().regex(/^\d{4,5}$/, 'Vui lòng chọn xã/phường'),
  street_detail: z.string().trim().min(3, 'Vui lòng nhập địa chỉ chi tiết').max(200),
  is_default: z.boolean().optional(),
})

async function cartPayload(customerId: string) {
  const rows = await q<{
    product_id: string; quantity: number; sku: string; name: string; slug: string; unit: string
    base_price_vnd: number; status: string; image: string | null
    available: number; is_available: boolean
  }>(
    `SELECT ci.product_id, ci.quantity, p.sku, p.name, p.slug, p.unit, p.base_price_vnd, p.status,
            (SELECT url FROM product_images WHERE product_id = p.id ORDER BY sort_order LIMIT 1) AS image,
            COALESCE(s.available, 0) AS available,
            (p.status = 'ACTIVE' AND COALESCE(s.available,0) > 0) AS is_available
       FROM cart_items ci
       JOIN carts c ON c.id = ci.cart_id
       JOIN products p ON p.id = ci.product_id
       LEFT JOIN LATERAL (
         SELECT SUM(i.on_hand_qty - i.reserved_qty) AS available
           FROM inventory i JOIN batches b ON b.id = i.batch_id
          WHERE b.product_id = p.id AND ${SELLABLE_SQL}
       ) s ON true
      WHERE c.customer_id = $1
      ORDER BY ci.product_id`,
    [customerId],
  )
  const subtotal = rows.reduce((s, r) => s + lineAmountVnd(r.quantity, r.base_price_vnd), 0)
  const shipFee = rows.length ? shipFeeFor(subtotal) : 0
  return {
    items: rows.map((r) => ({ ...r, line_total_vnd: lineAmountVnd(r.quantity, r.base_price_vnd) })),
    subtotal_vnd: subtotal,
    ship_fee_estimate_vnd: shipFee,
    total_estimate_vnd: subtotal + shipFee,
    free_ship_threshold_vnd: FREE_SHIP_THRESHOLD_VND,
    service_area: await serviceAreaSummary(),
    item_count: rows.length,
  }
}

export async function customerRoutes(app: FastifyInstance) {
  // ---------------- addresses ----------------
  app.get('/me/addresses', async (req) => {
    const s = await requireUser(req)
    return q(
      `SELECT a.*, (a.ward_code IS NULL) AS needs_confirmation,
              w.name AS ward_name, w.type AS ward_type, w.in_service_area
         FROM addresses a LEFT JOIN wards w ON w.code = a.ward_code
        WHERE a.user_id = $1 AND a.deleted_at IS NULL
        ORDER BY a.is_default DESC, a.created_at DESC`,
      [s.sub],
    )
  })

  app.post('/me/addresses', async (req, reply) => {
    const s = await requireCustomer(req)
    const body = parse(addressSchema, req.body)
    const id = await tx(async (c) => {
      const ward = await requireServiceableWard(c, body.ward_code)
      if (body.is_default) {
        await txq(c, `UPDATE addresses SET is_default = false WHERE user_id = $1`, [s.sub])
      }
      const count = await txq<{ n: number }>(
        c,
        `SELECT COUNT(*)::int AS n FROM addresses WHERE user_id = $1 AND deleted_at IS NULL`,
        [s.sub],
      )
      const makeDefault = body.is_default || count[0]!.n === 0
      const row = await txq<{ id: string }>(
        c,
        `INSERT INTO addresses (user_id, recipient_name, phone, province, district,
                                province_code, ward_code, ward, street_detail, is_default)
         VALUES ($1,$2,$3,$4,NULL,$5,$6,$7,$8,$9) RETURNING id`,
        [s.sub, body.recipient_name, body.phone, PROVINCE.name, PROVINCE.code,
         ward.code, ward.name, body.street_detail, makeDefault],
      )
      return row[0]!.id
    })
    return reply.code(201).send({ id })
  })

  app.patch('/me/addresses/:id', async (req) => {
    const s = await requireCustomer(req)
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params)
    const body = parse(addressSchema.partial(), req.body)
    await tx(async (c) => {
      const owned = await txq(c, `SELECT id FROM addresses WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`, [id, s.sub])
      if (owned.length === 0) throw errors.notFound('địa chỉ')
      // Re-picking a ward is the way a legacy address becomes valid again.
      const ward = body.ward_code ? await requireServiceableWard(c, body.ward_code) : null
      if (body.is_default) await txq(c, `UPDATE addresses SET is_default = false WHERE user_id = $1`, [s.sub])
      await txq(
        c,
        `UPDATE addresses SET
           recipient_name = COALESCE($3, recipient_name),
           phone = COALESCE($4, phone),
           province_code = COALESCE($5, province_code),
           province = COALESCE($6, province),
           ward_code = COALESCE($7, ward_code),
           ward = COALESCE($8, ward),
           street_detail = COALESCE($9, street_detail),
           is_default = COALESCE($10, is_default),
           needs_confirmation = CASE WHEN $7::text IS NULL THEN needs_confirmation ELSE false END
         WHERE id = $1 AND user_id = $2`,
        [id, s.sub, body.recipient_name ?? null, body.phone ?? null,
         ward ? PROVINCE.code : null, ward ? PROVINCE.name : null,
         ward?.code ?? null, ward?.name ?? null,
         body.street_detail ?? null, body.is_default ?? null],
      )
    })
    return { ok: true }
  })

  app.delete('/me/addresses/:id', async (req) => {
    const s = await requireCustomer(req)
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params)
    await tx(async (c) => {
      const rows = await txq<{ is_default: boolean }>(
        c,
        `UPDATE addresses SET deleted_at = now(), is_default = false
          WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING is_default`,
        [id, s.sub],
      )
      if (rows.length === 0) throw errors.notFound('địa chỉ')
      if (rows[0]!.is_default) {
        await txq(
          c,
          `UPDATE addresses SET is_default = true
            WHERE id = (SELECT id FROM addresses WHERE user_id = $1 AND deleted_at IS NULL
                         ORDER BY created_at DESC LIMIT 1)`,
          [s.sub],
        )
      }
    })
    return { ok: true }
  })

  // ---------------- cart (server-side, shared web↔app) ----------------
  app.get('/me/cart', async (req) => {
    const s = await requireCustomer(req)
    return cartPayload(s.sub)
  })

  app.put('/me/cart/items/:productId', async (req) => {
    const s = await requireCustomer(req)
    const { productId } = parse(z.object({ productId: z.string().uuid() }), req.params)
    const body = parse(z.object({
      quantity: z.coerce.number().nonnegative().max(100000),
      merge_customer_id: z.string().uuid().optional(),
    }), req.body)
    if (body.merge_customer_id && body.merge_customer_id !== s.sub) {
      throw new AppError(403, 'ACCOUNT_CHANGED', 'Tài khoản đã thay đổi. Vui lòng đăng nhập lại.')
    }
    await tx(async (c) => {
      const product = await txq<{ id: string; status: string; name: string; unit: string }>(
        c,
        `SELECT id, status, name, unit FROM products WHERE id = $1`,
        [productId],
      )
      if (product.length === 0) throw errors.notFound('sản phẩm')
      if (body.quantity > 0 && product[0]!.status !== 'ACTIVE') {
        throw errors.conflict('PRODUCT_UNAVAILABLE', `Sản phẩm "${product[0]!.name}" đã ngừng kinh doanh.`)
      }
      if (body.quantity > 0 && roundQty(body.quantity) === 0) throw errors.invalid('Số lượng quá nhỏ.')
      if (body.quantity > 0 && !quantityAllowed(product[0]!.unit, body.quantity)) {
        throw errors.invalid(`Số lượng "${product[0]!.name}" phải là số nguyên theo ${product[0]!.unit}.`)
      }
      const cart = await txq<{ id: string }>(
        c,
        `INSERT INTO carts (customer_id, version) VALUES ($1, 1)
         ON CONFLICT (customer_id) DO UPDATE SET version = carts.version + 1, updated_at = now()
         RETURNING id`,
        [s.sub],
      )
      const cartId = cart[0]!.id
      const qty = roundQty(body.quantity)
      if (qty === 0) {
        await txq(c, `DELETE FROM cart_items WHERE cart_id = $1 AND product_id = $2`, [cartId, productId])
      } else {
        await txq(
          c,
          `INSERT INTO cart_items (cart_id, product_id, quantity) VALUES ($1,$2,$3)
           ON CONFLICT (cart_id, product_id) DO UPDATE SET quantity =
             CASE WHEN $4 THEN GREATEST(cart_items.quantity, EXCLUDED.quantity) ELSE EXCLUDED.quantity END`,
          [cartId, productId, qty, Boolean(body.merge_customer_id)],
        )
      }
    })
    return cartPayload(s.sub)
  })

  app.delete('/me/cart', async (req) => {
    const s = await requireCustomer(req)
    await tx(async (c) => {
      const [cart] = await txq<{ id: string }>(c,
        `UPDATE carts SET version = version + 1, updated_at = now() WHERE customer_id = $1 RETURNING id`, [s.sub])
      if (cart) await txq(c, `DELETE FROM cart_items WHERE cart_id = $1`, [cart.id])
    })
    return cartPayload(s.sub)
  })

  // ---------------- voucher wallet ----------------
  /**
   * The wallet only stores *which* programs were kept. Value, window, remaining uses and
   * the shopper's own cart are re-read on every call, so a saved voucher that expired or
   * ran out is shown as such instead of looking usable.
   *
   * The cart is priced by the same `buildQuote` checkout uses — batch allocation and its
   * near-expiry discount included — so a voucher that passes the wallet's minimum also
   * passes it at checkout. Nothing is reserved: the quote runs unlocked, read-only.
   */
  app.get('/me/promotions', async (req) => {
    const s = await requireCustomer(req)
    const wallet = await tx(async (c) => {
      const items = await txq<{ product_id: string; quantity: number }>(
        c,
        `SELECT ci.product_id, ci.quantity
           FROM cart_items ci JOIN carts cart ON cart.id = ci.cart_id
          WHERE cart.customer_id = $1
          ORDER BY ci.product_id`,
        [s.sub],
      )
      // A cart that cannot be priced (sold out, delisted) is not a voucher problem: the
      // wallet shows programs by their own state with no cart verdict (subtotal 0).
      let quote: Quote | null = null
      try {
        if (items.length > 0) quote = await buildQuote(c, items, null, false)
      } catch {
        quote = null
      }
      return { quote, priceable: items.length === 0 || quote !== null, rows: await listWallet(c, s.sub) }
    })
    // Eligibility uses the same goods total checkout uses: after batch markdown, before voucher.
    const subtotal = wallet.quote?.subtotal_vnd ?? 0
    return {
      subtotal_vnd: subtotal,
      gross_subtotal_vnd: wallet.quote?.gross_subtotal_vnd ?? 0,
      batch_discount_vnd: wallet.quote?.batch_discount_vnd ?? 0,
      // False when the cart cannot be priced (sold out, delisted): subtotal_vnd is then 0 = unknown.
      priceable: wallet.priceable,
      items: wallet.rows.map((p) => toView(p, subtotal, true)),
    }
  })

  app.post('/me/promotions/:promotionId', async (req) => {
    const s = await requireCustomer(req)
    const { promotionId } = parse(z.object({ promotionId: z.string().uuid() }), req.params)
    const promo = await one<{ id: string; status: string; end_at: string }>(
      `SELECT id, status, end_at FROM promotions WHERE id = $1`,
      [promotionId],
    )
    if (!promo) throw errors.notFound('mã khuyến mãi')
    if (promo.status !== 'ACTIVE' || new Date(promo.end_at) <= new Date()) {
      throw errors.conflict('PROMOTION_EXPIRED', 'Chương trình này đã kết thúc hoặc đang tạm dừng.')
    }
    // Saving is idempotent and never consumes a use; only a placed order does.
    await q(
      `INSERT INTO customer_saved_promotions (customer_id, promotion_id) VALUES ($1,$2)
       ON CONFLICT (customer_id, promotion_id) DO NOTHING`,
      [s.sub, promotionId],
    )
    return { ok: true, saved: true }
  })

  app.delete('/me/promotions/:promotionId', async (req) => {
    const s = await requireCustomer(req)
    const { promotionId } = parse(z.object({ promotionId: z.string().uuid() }), req.params)
    // Removing a kept voucher must never delete or alter the program itself.
    await q(`DELETE FROM customer_saved_promotions WHERE customer_id = $1 AND promotion_id = $2`, [
      s.sub, promotionId,
    ])
    return { ok: true, saved: false }
  })

  // ---------------- favourites & recently viewed (account-scoped, shared web↔app) ----------------
  // Every mutation answers with the full list, so a client never has to guess what the server kept.
  const productMemory = async (customerId: string): Promise<ProductMemory> => {
    const [favourites, viewed] = await Promise.all([
      q<{ product_id: string }>(
        `SELECT product_id FROM customer_favourites WHERE customer_id = $1 ORDER BY saved_at DESC, product_id`,
        [customerId],
      ),
      q<{ product_id: string }>(
        `SELECT product_id FROM customer_recently_viewed WHERE customer_id = $1 ORDER BY viewed_at DESC, product_id`,
        [customerId],
      ),
    ])
    return { favourites: favourites.map((r) => r.product_id), viewed: viewed.map((r) => r.product_id) }
  }

  const requireProduct = async (c: Tx, productId: string) => {
    if ((await txq(c, `SELECT 1 FROM products WHERE id = $1`, [productId])).length === 0) throw errors.notFound('sản phẩm')
  }

  /** Keeps only the newest rows; the caps are the ones the clients display. */
  const trimMemory = async (c: Tx, customerId: string) => {
    await txq(
      c,
      `DELETE FROM customer_favourites WHERE customer_id = $1 AND product_id NOT IN (
         SELECT product_id FROM customer_favourites WHERE customer_id = $1
          ORDER BY saved_at DESC, product_id LIMIT $2)`,
      [customerId, FAVOURITES_MAX],
    )
    await txq(
      c,
      `DELETE FROM customer_recently_viewed WHERE customer_id = $1 AND product_id NOT IN (
         SELECT product_id FROM customer_recently_viewed WHERE customer_id = $1
          ORDER BY viewed_at DESC, product_id LIMIT $2)`,
      [customerId, RECENTLY_VIEWED_MAX],
    )
  }

  const productIdParam = z.object({ productId: z.string().uuid() })
  const idList = z.array(z.string().uuid())
  // Another tab can change the cookie while this tab has offline edits pending.
  async function memoryOwner(req: Parameters<typeof requireCustomer>[0]) {
    const s = await requireCustomer(req)
    const { owner } = parse(z.object({ owner: z.string().uuid().optional() }), req.query)
    if (owner && owner !== s.sub) throw new AppError(403, 'ACCOUNT_CHANGED', 'Tài khoản đã thay đổi.')
    return s
  }

  app.get('/me/memory', async (req) => {
    const s = await memoryOwner(req)
    return productMemory(s.sub)
  })

  app.post('/me/favourites/:productId', async (req) => {
    const s = await memoryOwner(req)
    const { productId } = parse(productIdParam, req.params)
    await tx(async (c) => {
      await requireProduct(c, productId)
      // Re-saving moves the product to the front, like the clients' pushFront.
      await txq(
        c,
        `INSERT INTO customer_favourites (customer_id, product_id) VALUES ($1,$2)
         ON CONFLICT (customer_id, product_id) DO UPDATE SET saved_at = now()`,
        [s.sub, productId],
      )
      await trimMemory(c, s.sub)
    })
    return productMemory(s.sub)
  })

  app.delete('/me/favourites/:productId', async (req) => {
    const s = await memoryOwner(req)
    const { productId } = parse(productIdParam, req.params)
    await q(`DELETE FROM customer_favourites WHERE customer_id = $1 AND product_id = $2`, [s.sub, productId])
    return productMemory(s.sub)
  })

  app.post('/me/recently-viewed/:productId', async (req) => {
    const s = await memoryOwner(req)
    const { productId } = parse(productIdParam, req.params)
    await tx(async (c) => {
      await requireProduct(c, productId)
      await txq(
        c,
        `INSERT INTO customer_recently_viewed (customer_id, product_id) VALUES ($1,$2)
         ON CONFLICT (customer_id, product_id) DO UPDATE SET viewed_at = now()`,
        [s.sub, productId],
      )
      await trimMemory(c, s.sub)
    })
    return productMemory(s.sub)
  })

  /**
   * Guest → account: the device's lists are added once after login. Existing server rows keep
   * their own timestamps; guest ids unknown to the catalogue are skipped instead of failing the
   * whole merge, so a delisted-and-deleted product can never block the rest.
   */
  app.post('/me/memory/merge', async (req) => {
    const s = await memoryOwner(req)
    const body = parse(
      z.object({
        favourites: idList.max(FAVOURITES_MAX).default([]),
        viewed: idList.max(RECENTLY_VIEWED_MAX).default([]),
      }),
      req.body,
    )
    const favourites = [...new Set(body.favourites)]
    const viewed = [...new Set(body.viewed)]
    await tx(async (c) => {
      // ord 1 is the guest's newest item, so it gets the latest timestamp.
      await txq(
        c,
        `INSERT INTO customer_favourites (customer_id, product_id, saved_at)
         SELECT $1, p.id, now() - (g.ord * interval '1 millisecond')
           FROM unnest($2::uuid[]) WITH ORDINALITY AS g(id, ord)
           JOIN products p ON p.id = g.id
         ON CONFLICT (customer_id, product_id) DO NOTHING`,
        [s.sub, favourites],
      )
      await txq(
        c,
        `INSERT INTO customer_recently_viewed (customer_id, product_id, viewed_at)
         SELECT $1, p.id, now() - (g.ord * interval '1 millisecond')
           FROM unnest($2::uuid[]) WITH ORDINALITY AS g(id, ord)
           JOIN products p ON p.id = g.id
         ON CONFLICT (customer_id, product_id) DO NOTHING`,
        [s.sub, viewed],
      )
      await trimMemory(c, s.sub)
    })
    return productMemory(s.sub)
  })

  // ---------------- checkout ----------------
  app.post('/checkout/preview', async (req) => {
    const s = await requireCustomer(req)
    const body = parse(
      z.object({
        items: z.array(z.object({ product_id: z.string().uuid(), quantity: z.number().positive().max(100000) })).optional(),
        promotion_code: z.string().trim().max(64).nullish(),
        address_id: z.string().uuid().nullish(),
      }),
      req.body ?? {},
    )
    // Shipping is only quoted for a real, still-serviceable Hưng Yên address.
    let addressStatus: 'MISSING' | 'OUTSIDE_SERVICE_AREA' | 'NEEDS_UPDATE' | 'OK' = 'MISSING'
    let wardName: string | null = null
    if (body.address_id) {
      const addr = await one<{ ward_code: string | null; needs_confirmation: boolean }>(
        `SELECT ward_code, needs_confirmation FROM addresses
          WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
        [body.address_id, s.sub],
      )
      if (!addr) throw errors.notFound('địa chỉ giao hàng')
      try {
        const ward = await requireServiceableWard(null, addr.ward_code)
        wardName = ward.name
        addressStatus = 'OK'
      } catch {
        addressStatus = addr.ward_code ? 'OUTSIDE_SERVICE_AREA' : 'NEEDS_UPDATE'
      }
    }
    const items = body.items ?? (await q<{ product_id: string; quantity: number }>(
      `SELECT ci.product_id, ci.quantity FROM cart_items ci JOIN carts c ON c.id = ci.cart_id WHERE c.customer_id = $1`,
      [s.sub],
    ))
    if (items.length === 0) throw errors.invalid('Giỏ hàng trống.')
    const quote = await tx((c) => buildQuote(c, items, body.promotion_code ?? null, false))
    // The voucher list is priced against *this* quote, so "thiếu 300.000₫" is a fact about the
    // shopper's own cart. Nothing personal leaks: codes are public programs.
    const [rows, saved, serviceArea] = await Promise.all([
      listPublicPromotions(null), savedCodes(null, s.sub), serviceAreaSummary(),
    ])
    const availablePromotions = rows.map((p) => toView(p, quote.subtotal_vnd, saved.has(p.code)))
    return {
      ...quote,
      ship_fee_final: addressStatus === 'OK',
      address_status: addressStatus,
      ward_name: wardName,
      service_area: serviceArea,
      available_promotions: availablePromotions,
    }
  })

  app.post('/orders', async (req, reply) => {
    const s = await requireCustomer(req)
    const body = parse(
      z.object({
        address_id: z.string().uuid('Vui lòng chọn địa chỉ giao hàng'),
        payment_method: z.enum(['COD', 'BANK_TRANSFER']),
        promotion_code: z.string().trim().max(64).nullish(),
        quote_version: z.string().min(1, 'Thiếu thông tin xác nhận giá'),
        items: z
          .array(z.object({ product_id: z.string().uuid(), quantity: z.number().positive().max(100000) }))
          .optional(),
        note: z.string().trim().max(500).optional(),
      }),
      req.body,
    )
    const idemKey = (req.headers['idempotency-key'] as string | undefined)?.trim()
    if (!idemKey) throw errors.invalid('Thiếu Idempotency-Key.')

    const reqHash = createHash('sha256')
      .update(JSON.stringify({ a: body.address_id, p: body.payment_method, c: body.promotion_code ?? null, i: body.items ?? [] }))
      .digest('hex')
    type Receipt = { order_id: string; code: string; status: string; payment_status: string }
    const result = await tx(async (c) => {
      // The key is claimed before anything is priced or reserved, so a second request with the
      // same key waits here instead of racing the cart/voucher/stock the first one is consuming.
      // A validation failure rolls the claim back whole: a rejected request leaves no record.
      const claim = await txq<{ order_id: string | null }>(
        c,
        `INSERT INTO idempotency_records (customer_id, key, request_hash) VALUES ($1,$2,$3)
         ON CONFLICT (customer_id, key) DO NOTHING RETURNING order_id`,
        [s.sub, idemKey, reqHash],
      )
      if (claim.length === 0) {
        // Compare the persisted note separately so pre-upgrade keys still replay correctly.
        // Reuse this transaction's connection even when every pool slot is handling a retry.
        const [row] = await txq<Receipt & { request_hash: string; note: string }>(c,
          `SELECT i.request_hash, i.order_id, o.code, o.status, o.payment_status,
                  COALESCE(o.address_snapshot->>'note', '') AS note
             FROM idempotency_records i LEFT JOIN orders o ON o.id = i.order_id
            WHERE i.customer_id = $1 AND i.key = $2`, [s.sub, idemKey])
        if (!row?.order_id) throw new AppError(409, 'IN_PROGRESS', 'Đơn hàng đang được xử lý, vui lòng chờ.')
        const { request_hash, note, ...receipt } = row
        if (request_hash !== reqHash || note !== (body.note ?? '')) {
          throw new AppError(409, 'IDEMPOTENCY_MISMATCH', 'Yêu cầu trùng mã nhưng nội dung khác.')
        }
        return { ...receipt, idempotent: true }
      }

      const addr = await txq<Record<string, string> & { ward_code: string | null; needs_confirmation: boolean }>(
        c,
        `SELECT recipient_name, phone, province, district, ward, street_detail, ward_code, needs_confirmation
           FROM addresses WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
        [body.address_id, s.sub],
      )
      if (addr.length === 0) throw errors.notFound('địa chỉ giao hàng')
      const a = addr[0]!
      // Re-checked inside the order transaction: a ward can be switched off between
      // preview and submit, and that must never produce a deliverable order.
      const ward = await requireServiceableWard(c, a.ward_code)

      // All cart writers take the parent lock first. Read lines in a NEW statement
      // after any wait so two distinct checkout keys cannot consume the same cart.
      const cart = body.items ? null : (await txq<{ id: string }>(c,
        `UPDATE carts SET version = version + 1, updated_at = now() WHERE customer_id = $1 RETURNING id`,
        [s.sub]))[0]
      const items = body.items ?? (cart ? await txq<{ product_id: string; quantity: number }>(c,
        `SELECT product_id, quantity FROM cart_items WHERE cart_id = $1`, [cart.id]) : [])
      if (items.length === 0) throw errors.invalid('Giỏ hàng trống.')
      // Without a receiving account the shopper would have nowhere to send the money.
      if (body.payment_method === 'BANK_TRANSFER' && !(await storeInfo(c)).bank) {
        throw errors.invalid('Cửa hàng chưa cấu hình tài khoản nhận chuyển khoản. Vui lòng chọn thanh toán khi nhận hàng.')
      }

      const quote = await buildQuote(c, items, body.promotion_code ?? null)
      // A code typed at checkout must still be usable at submit. If it expired, ran out or fell
      // below the minimum between preview and confirm, say so — the total would otherwise differ
      // from the one the shopper confirmed.
      if (body.promotion_code && !quote.promotion) {
        throw errors.conflict(
          'PROMOTION_EXPIRED',
          quote.promotion_error?.reason ?? 'Mã khuyến mãi không còn hiệu lực.',
        )
      }
      if (quote.version !== body.quote_version) {
        throw errors.priceChanged(quote)
      }

      const code = await nextOrderCode(c)
      const [order] = await txq<Receipt>(
        c,
        `INSERT INTO orders (code, customer_id, payment_method, address_snapshot, gross_subtotal_vnd,
                             batch_discount_vnd, subtotal_vnd, discount_vnd, ship_fee_vnd, total_vnd,
                             promotion_id, promotion_snapshot, payment_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id AS order_id, code, status, payment_status`,
        [
          code, s.sub, body.payment_method,
          JSON.stringify({
            ...a,
            province: PROVINCE.name,
            province_code: PROVINCE.code,
            ward: ward.name,
            ward_code: ward.code,
            note: body.note ?? '',
          }),
          quote.gross_subtotal_vnd, quote.batch_discount_vnd, quote.subtotal_vnd,
          // discount_vnd is the voucher alone: subtotal (net of batch markdown) - discount + ship = total.
          quote.promotion_discount_vnd, quote.ship_fee_vnd, quote.total_vnd,
          quote.promotion?.id ?? null,
          quote.promotion ? JSON.stringify({ ...quote.promotion, discount_vnd: quote.promotion_discount_vnd }) : null,
          // A voucher can cover the whole order (free shipping from 500.000₫ of goods). Nothing is
          // collectable then, so there is no receipt to record and the order is paid on creation.
          quote.total_vnd === 0 ? 'PAID' : 'UNPAID',
        ],
      )
      const orderId = order!.order_id

      await allocateAndReserve(c, orderId, quote)
      // The deadline shown to the shopper is fixed now; later setting changes do not move it.
      if (body.payment_method === 'BANK_TRANSFER' && quote.total_vnd > 0) {
        const { payment_deadline_hours } = await storeInfo(c)
        await txq(c, `UPDATE orders SET pay_before = placed_at + make_interval(hours => $2) WHERE id=$1`,
          [orderId, payment_deadline_hours])
      }

      if (quote.total_vnd > 0) {
        await txq(
          c,
          `INSERT INTO payments (order_id, method, amount_vnd, status) VALUES ($1,$2,$3,'UNPAID')`,
          [orderId, body.payment_method, quote.total_vnd],
        )
      }
      if (quote.promotion) {
        // Guarded in SQL: two orders racing for the last use cannot both take it. The loser's
        // transaction rolls back whole — no order, no stock reservation, no consumed use.
        try {
          await consumePromotionUse(c, quote.promotion.id)
        } catch (error) {
          if (!(error instanceof PromotionUsedUp)) throw error
          throw errors.conflict('PROMOTION_EXPIRED', 'Mã khuyến mãi vừa hết lượt sử dụng.')
        }
      }
      await txq(c, `UPDATE idempotency_records SET order_id = $3 WHERE customer_id = $1 AND key = $2`, [
        s.sub, idemKey, orderId,
      ])
      if (cart) await txq(c, `DELETE FROM cart_items WHERE cart_id = $1`, [cart.id])
      await audit(c, s.sub, 'order.created', 'order', orderId, '', null, { code, total: quote.total_vnd })
      return { ...order!, idempotent: false }
    })

    return reply.code(result.idempotent ? 200 : 201).send(result)
  })

  app.get('/orders/by-request/:key', async (req) => {
    const s = await requireCustomer(req)
    const { key } = parse(z.object({ key: z.string().min(8) }), req.params)
    const row = await one<{ order_id: string | null; code: string | null; status: string | null; payment_status: string | null }>(
      `SELECT i.order_id, o.code, o.status, o.payment_status
         FROM idempotency_records i LEFT JOIN orders o ON o.id = i.order_id
        WHERE i.customer_id = $1 AND i.key = $2`,
      [s.sub, key],
    )
    return {
      order_id: row?.order_id ?? null,
      code: row?.code ?? null,
      status: row?.status ?? null,
      payment_status: row?.payment_status ?? null,
    }
  })

  // ---------------- my orders ----------------
  async function loadOrder(customerId: string, orderId: string, isAdmin = false) {
    const orders = await q<Record<string, unknown>>(
      `SELECT o.*, c.recipient_name AS addr_recipient FROM orders o, jsonb_to_record(o.address_snapshot)
         AS c(recipient_name text) WHERE o.id = $1 ${isAdmin ? '' : 'AND o.customer_id = $2'}`,
      isAdmin ? [orderId] : [orderId, customerId],
    )
    const order = orders[0]
    if (!order) throw errors.notFound('đơn hàng')
    const lines = await q(
      `SELECT l.*, jsonb_agg(jsonb_build_object(
                'id', a.id, 'batch_code', b.code, 'batch_id', a.batch_id,
                'qr_token', (SELECT token FROM qr_codes WHERE batch_id = a.batch_id AND status='ACTIVE'),
                'expiry_date', b.expiry_date, 'safety_status', b.safety_status,
                'reserved_qty', a.reserved_qty, 'shipped_qty', a.shipped_qty,
                'status', a.status, 'unit_price_vnd', a.unit_price_vnd, 'discount_vnd', a.discount_vnd,
                'image', (SELECT url FROM product_images WHERE product_id = l.product_id ORDER BY sort_order LIMIT 1)
              ) ORDER BY b.code) AS allocations,
              (SELECT jsonb_build_object('id', r.id, 'rating', r.rating, 'comment', r.comment, 'status', r.status)
                 FROM reviews r WHERE r.order_line_id = l.id AND r.customer_id = $2) AS review
         FROM order_lines l
         LEFT JOIN order_line_allocations a ON a.order_line_id = l.id
         LEFT JOIN batches b ON b.id = a.batch_id
        WHERE l.order_id = $1
        GROUP BY l.id`,
      [orderId, customerId],
    )
    // Same rule as the admin console: an order can hold several receipts, so the paid amount is
    // their sum and never one arbitrary row. The customer's "còn phải trả" reads from this.
    const payment = await one(
      `SELECT COALESCE(SUM(amount_vnd) FILTER (WHERE status='PAID'),0)::int AS paid_vnd,
              BOOL_OR(status='PAID') AS is_paid,
              MAX(paid_at) AS paid_at,
              (ARRAY_AGG(method ORDER BY paid_at DESC NULLS LAST, created_at DESC))[1] AS method,
              (ARRAY_AGG(reference ORDER BY paid_at DESC NULLS LAST, created_at DESC))[1] AS reference
         FROM payments WHERE order_id = $1`,
      [orderId],
    )
    const refunds = await q(`SELECT * FROM refund_requests WHERE order_id = $1 ORDER BY created_at DESC`, [orderId])
    const shipment = await one(`SELECT * FROM shipments WHERE order_id = $1`, [orderId])
    const batchChange = await one<{ occurred_at: string }>(
      `SELECT created_at AS occurred_at FROM audit_logs WHERE entity_type='order' AND entity_id=$1
        AND action='order.reallocated' ORDER BY created_at DESC LIMIT 1`, [orderId],
    )
    type Alloc = { id: string; status: string; shipped_qty: number; safety_status: string; batch_code: string; batch_id: string }
    // Allocations still in play (or shipped) are the order's live view. Replaced/released rows are
    // history: kept so the trail is visible, but not offered for complaints.
    const complaint_options: Record<string, unknown>[] = []
    const shipped: Alloc[] = []
    for (const l of lines as (Record<string, unknown> & { allocations: Alloc[] | null })[]) {
      const all = (l.allocations ?? []).filter((a) => a && a.id)
      const live = all.filter((a) => a.status === 'ACTIVE' || a.shipped_qty > 0)
      l.history_allocations = all.filter((a) => !(a.status === 'ACTIVE' || a.shipped_qty > 0))
      l.allocations = live
      for (const a of live) {
        if (a.shipped_qty > 0) {
          shipped.push(a)
          complaint_options.push({
            allocation_id: a.id,
            order_line_id: l.id,
            batch_id: a.batch_id,
            batch_code: a.batch_code,
            product_name: l.product_name,
            shipped_qty: a.shipped_qty,
          })
        }
      }
    }
    if (order.total_vnd === 0) payment!.is_paid = true
    // What to pay, where and by when, for a transfer order that is still waiting for money.
    let payment_instructions = null
    if (order.payment_method === 'BANK_TRANSFER' && order.payment_status === 'UNPAID' && !payment!.is_paid
      && (order.status === 'PENDING' || order.status === 'CONFIRMED' || order.status === 'PREPARING')) {
      const info = await storeInfo()
      if (info.bank) {
        payment_instructions = {
          ...info.bank,
          amount_vnd: order.total_vnd as number,
          content: order.code as string,
          pay_before: order.status === 'PREPARING' ? null : order.pay_before,
        }
      }
    }
    return {
      ...order,
      payment_instructions,
      lines,
      complaint_options,
      payment,
      refunds,
      shipment,
      has_shipped: shipped.length > 0,
      batch_changed_at: batchChange?.occurred_at ?? null,
      recalled_batches: shipped.filter((a) => a.safety_status === 'RECALLED').map((a) => a.batch_code),
    }
  }

  app.get('/me/orders', async (req) => {
    const s = await requireCustomer(req)
    const { page, pageSize } = parse(pagination, req.query ?? {})
    const f = parse(
      z.object({ status: z.string().optional(), from: z.string().date().optional(), to: z.string().date().optional() }),
      req.query ?? {},
    )
    const where = ['o.customer_id = $1']
    const params: unknown[] = [s.sub]
    if (f.status) {
      params.push(f.status)
      where.push(`o.status = $${params.length}`)
    }
    if (f.from) {
      params.push(f.from)
      where.push(`(o.placed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $${params.length}::date`)
    }
    if (f.to) {
      params.push(f.to)
      where.push(`(o.placed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $${params.length}::date`)
    }
    const clause = where.join(' AND ')
    const rows = await q(
      `SELECT o.id, o.code, o.status, o.payment_status, o.payment_method, o.total_vnd, o.placed_at,
              (SELECT COUNT(*)::int FROM order_lines WHERE order_id = o.id) AS line_count,
              (SELECT jsonb_agg(jsonb_build_object('name', product_name, 'image',
                 (SELECT url FROM product_images WHERE product_id = order_lines.product_id ORDER BY sort_order LIMIT 1)))
                 FROM order_lines WHERE order_id = o.id) AS items
         FROM orders o
        WHERE ${clause}
        ORDER BY o.placed_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    )
    const total = await one<{ n: number }>(`SELECT COUNT(*)::int AS n FROM orders o WHERE ${clause}`, params)
    return { data: rows, page, pageSize, total: total?.n ?? 0 }
  })

  app.get('/me/orders/:id', async (req) => {
    const s = await requireCustomer(req)
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params)
    return loadOrder(s.sub, id)
  })

  app.post('/me/orders/:id/cancel', async (req) => {
    const s = await requireCustomer(req)
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params)
    const body = parse(z.object({ reason: z.string().trim().min(3, 'Vui lòng nhập lý do hủy').max(300) }), req.body)

    return tx((c) => cancelOrder(c, id, s.sub, body.reason, s.sub))
  })
  /**
   * "Buy again" from a past order. Prices, stock and product status are re-read now —
   * nothing from the old order is trusted — and only lines that can still be bought
   * are returned, each flagged with why it was kept or dropped.
   */
  app.get('/me/orders/:id/reorder', async (req) => {
    const s = await requireCustomer(req)
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params)
    const owns = await one(`SELECT 1 FROM orders WHERE id=$1 AND customer_id=$2`, [id, s.sub])
    if (!owns) throw errors.notFound('đơn hàng')
    const lines = await q<{
      product_id: string; product_name: string; slug: string | null; sku: string; unit: string
      quantity: number; base_price_vnd: number | null; status: string | null; image: string | null; available: number
    }>(
      `SELECT l.product_id, l.product_name, p.slug, l.sku, l.unit, l.quantity,
              p.base_price_vnd, p.status,
              (SELECT url FROM product_images WHERE product_id = l.product_id ORDER BY sort_order LIMIT 1) AS image,
              COALESCE((SELECT SUM(i.on_hand_qty - i.reserved_qty)
                          FROM inventory i JOIN batches b ON b.id = i.batch_id
                         WHERE b.product_id = l.product_id AND ${SELLABLE_SQL}), 0) AS available
         FROM order_lines l LEFT JOIN products p ON p.id = l.product_id
        WHERE l.order_id = $1 ORDER BY l.product_name`,
      [id],
    )
    const items = lines.map((l) => {
      const buyable = Math.min(Number(l.quantity), Number(l.available))
      const reason =
        l.status !== 'ACTIVE' ? 'Sản phẩm đã ngừng kinh doanh'
        : Number(l.available) <= 0 ? 'Tạm hết hàng'
        : buyable < Number(l.quantity) ? `Chỉ còn ${buyable}/${Number(l.quantity)} ${l.unit}`
        : null
      return { ...l, quantity: buyable, available: Number(l.available), unavailable_reason: reason }
    })
    return { items: items.filter((i) => i.quantity > 0), skipped: items.filter((i) => i.quantity <= 0) }
  })


  // ---------------- reviews ----------------
  app.post('/me/reviews', async (req, reply) => {
    const s = await requireCustomer(req)
    const body = parse(
      z.object({
        order_line_id: z.string().uuid(),
        rating: z.number().int().min(1, 'Chọn số sao từ 1 đến 5').max(5),
        comment: z.string().trim().max(1000).default(''),
      }),
      req.body,
    )
    const row = await one<{ order_status: string; product_id: string; customer_id: string }>(
      `SELECT o.status AS order_status, l.product_id, o.customer_id
         FROM order_lines l JOIN orders o ON o.id = l.order_id WHERE l.id = $1`,
      [body.order_line_id],
    )
    if (!row || row.customer_id !== s.sub) throw errors.notFound('dòng đơn hàng')
    if (!['DELIVERED', 'COMPLETED'].includes(row.order_status)) {
      throw new AppError(409, 'NOT_DELIVERED', 'Bạn chỉ có thể đánh giá sau khi đã nhận hàng.')
    }
    const dupe = await one(`SELECT 1 FROM reviews WHERE customer_id = $1 AND order_line_id = $2`, [s.sub, body.order_line_id])
    if (dupe) throw new AppError(409, 'ALREADY_REVIEWED', 'Bạn đã đánh giá dòng sản phẩm này.')
    const created = await one<{ id: string }>(
      `INSERT INTO reviews (customer_id, order_line_id, product_id, rating, comment)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [s.sub, body.order_line_id, row.product_id, body.rating, body.comment],
    )
    return reply.code(201).send({ id: created?.id })
  })

  app.get('/me/reviews', async (req) => {
    const s = await requireCustomer(req)
    return q(
      `SELECT r.id, r.rating, r.comment, r.status, r.created_at, l.product_name, o.code AS order_code
         FROM reviews r JOIN order_lines l ON l.id = r.order_line_id JOIN orders o ON o.id = l.order_id
        WHERE r.customer_id = $1 ORDER BY r.created_at DESC`,
      [s.sub],
    )
  })

  // ---------------- complaints ----------------
  app.post('/me/complaints', async (req, reply) => {
    const s = await requireCustomer(req)
    const body = parse(
      z.object({
        order_id: z.string().uuid().nullish(),
        order_line_id: z.string().uuid().nullish(),
        batch_id: z.string().uuid().nullish(),
        // A shipped allocation picked from the order's complaint_options; derives order/line/batch.
        allocation_id: z.string().uuid().nullish(),
        type: z.enum(['QUALITY', 'DAMAGED', 'WRONG_ITEM', 'SUSPECTED_FAKE', 'OTHER']),
        description: z.string().trim().min(10, 'Vui lòng mô tả vấn đề (tối thiểu 10 ký tự)').max(2000),
        // Only files this customer uploaded may be attached; `mime` is re-read from the
        // stored row so a crafted request cannot label an image as something else.
        files: z.array(z.object({ url: z.string().min(1) })).max(5).optional(),
      }),
      req.body,
    )
    const code = await tx(async (c) => {
      let orderId = body.order_id ?? null
      let lineId = body.order_line_id ?? null
      let batchId = body.batch_id ?? null
      if (body.allocation_id) {
        const [alloc] = await txq<{ order_line_id: string; order_id: string; batch_id: string }>(
          c,
          `SELECT a.order_line_id, l.order_id, a.batch_id
             FROM order_line_allocations a
             JOIN order_lines l ON l.id = a.order_line_id
             JOIN orders o ON o.id = l.order_id
            WHERE a.id = $1 AND o.customer_id = $2 AND a.shipped_qty > 0`,
          [body.allocation_id, s.sub],
        )
        if (!alloc) throw errors.invalid('Lô này chưa được giao cho bạn nên không thể khiếu nại.')
        if (
          (body.order_id && body.order_id !== alloc.order_id) ||
          (body.order_line_id && body.order_line_id !== alloc.order_line_id) ||
          (body.batch_id && body.batch_id !== alloc.batch_id)
        ) throw errors.invalid('Thông tin khiếu nại không khớp với lô đã giao.')
        orderId = alloc.order_id
        lineId = alloc.order_line_id
        batchId = alloc.batch_id
      }
      if (body.order_id) {
        const owned = await txq(c, `SELECT id FROM orders WHERE id = $1 AND customer_id = $2`, [body.order_id, s.sub])
        if (owned.length === 0) throw errors.notFound('đơn hàng')
      }
      if (lineId) {
        const [ownedLine] = await txq<{ order_id: string }>(
          c,
          `SELECT l.order_id FROM order_lines l JOIN orders o ON o.id = l.order_id WHERE l.id = $1 AND o.customer_id = $2`,
          [lineId, s.sub],
        )
        if (!ownedLine) throw errors.notFound('dòng đơn hàng')
        if (orderId && orderId !== ownedLine.order_id) throw errors.invalid('Dòng sản phẩm không thuộc đơn đã chọn.')
        orderId = ownedLine.order_id
      }
      if (batchId) {
        if (orderId) {
          const related = await txq(c, `SELECT 1 FROM order_line_allocations a JOIN order_lines l ON l.id=a.order_line_id
            WHERE a.batch_id=$1 AND l.order_id=$2 AND ($3::uuid IS NULL OR l.id=$3) AND a.shipped_qty>0 LIMIT 1`,
            [batchId, orderId, lineId])
          if (related.length === 0) throw errors.invalid('Lô này chưa được giao theo dòng sản phẩm hoặc đơn đã chọn.')
        } else {
          const b = await txq(c, `SELECT 1 FROM batches WHERE id=$1
            AND (publication_status='PUBLISHED' OR (published_at IS NOT NULL AND safety_status='RECALLED'))`, [batchId])
          if (b.length === 0) throw errors.notFound('lô hàng')
        }
      }
      // Same atomic counter as orders; the seed still carries the legacy KN-2026-0001.
      const seq = await txq<{ n: number }>(
        c,
        `INSERT INTO code_sequences (kind, year, last_value) VALUES ('complaint', $1, 1)
         ON CONFLICT (kind, year) DO UPDATE SET last_value = code_sequences.last_value + 1
         RETURNING last_value AS n`,
        [new Date().getFullYear()],
      )
      const ccode = `KN-${new Date().getFullYear()}-${String(seq[0]!.n).padStart(4, '0')}`
      const created = await txq<{ id: string }>(
        c,
        `INSERT INTO complaints (code, customer_id, order_id, order_line_id, batch_id, type, description)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [ccode, s.sub, orderId, lineId, batchId, body.type, body.description],
      )
      for (const f of body.files ?? []) {
        const owned = await txq<{ mime: string }>(
          c,
          `SELECT mime FROM evidence_files WHERE url = $1 AND owner_type = 'UPLOAD' AND owner_id = $2 LIMIT 1`,
          [f.url, s.sub],
        )
        if (owned.length === 0) throw errors.invalid('Tệp đính kèm không hợp lệ. Vui lòng tải lại ảnh.')
        await txq(c, `INSERT INTO complaint_files (complaint_id, url, mime) VALUES ($1,$2,$3)`,
          [created[0]!.id, f.url, owned[0]!.mime])
      }
      await audit(c, s.sub, 'complaint.created', 'complaint', created[0]!.id, '', null, { code: ccode })
      return ccode
    })
    return reply.code(201).send({ code })
  })

  app.get('/me/complaints', async (req) => {
    const s = await requireCustomer(req)
    return q(
      `SELECT c.id, c.code, c.type, c.status, c.created_at, b.code AS batch_code, o.code AS order_code,
              (SELECT COUNT(*)::int FROM complaint_messages WHERE complaint_id = c.id) AS message_count
         FROM complaints c LEFT JOIN batches b ON b.id = c.batch_id LEFT JOIN orders o ON o.id = c.order_id
        WHERE c.customer_id = $1 ORDER BY c.created_at DESC`,
      [s.sub],
    )
  })

  app.get('/me/complaints/:id', async (req) => {
    const s = await requireCustomer(req)
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params)
    const c = await one<Record<string, unknown>>(
      `SELECT c.*, b.code AS batch_code, o.code AS order_code FROM complaints c
         LEFT JOIN batches b ON b.id = c.batch_id LEFT JOIN orders o ON o.id = c.order_id
        WHERE c.id = $1 AND c.customer_id = $2`,
      [id, s.sub],
    )
    if (!c) throw errors.notFound('khiếu nại')
    const messages = await q(
      `SELECT m.id, m.content, m.actor_role, m.created_at, COALESCE(p.name, u.email) AS actor_name
         FROM complaint_messages m JOIN users u ON u.id = m.actor_id
         LEFT JOIN customer_profiles p ON p.user_id = u.id
        WHERE m.complaint_id = $1 ORDER BY m.created_at`,
      [id],
    )
    const files = await q(`SELECT id, url, mime FROM complaint_files WHERE complaint_id = $1`, [id])
    return { ...c, messages, files }
  })

  app.post('/me/complaints/:id/messages', async (req, reply) => {
    const s = await requireCustomer(req)
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params)
    const body = parse(z.object({ content: z.string().trim().min(1).max(2000) }), req.body)
    // Lock the complaint so an admin closing it cannot interleave between the status check and the insert.
    await tx(async (c) => {
      const [owned] = await txq<{ status: string }>(
        c,
        `SELECT status FROM complaints WHERE id = $1 AND customer_id = $2 FOR UPDATE`,
        [id, s.sub],
      )
      if (!owned) throw errors.notFound('khiếu nại')
      if (owned.status === 'CLOSED') throw new AppError(409, 'COMPLAINT_CLOSED', 'Khiếu nại đã đóng.')
      await txq(
        c,
        `INSERT INTO complaint_messages (complaint_id, actor_id, actor_role, content) VALUES ($1,$2,'CUSTOMER',$3)`,
        [id, s.sub, body.content],
      )
      await txq(c, `UPDATE complaints SET updated_at = now() WHERE id = $1`, [id])
    })
    return reply.code(201).send({ ok: true })
  })
}
