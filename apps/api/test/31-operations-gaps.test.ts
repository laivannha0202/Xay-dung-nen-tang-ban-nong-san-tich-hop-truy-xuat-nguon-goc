import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { q } from '../src/db.js'
import { bootstrap, productIdBySlug, warehouseId, type AuthHeaders, type Ctx } from './helpers.js'

let ctx: Ctx
let admin: AuthHeaders
let customer: AuthHeaders
let product: string
let address: string

beforeAll(async () => {
  ctx = await bootstrap()
  admin = await ctx.admin()
  customer = await ctx.customer()
  product = await productIdBySlug('gao-st25')
  address = (await q<{ id: string }>(`SELECT a.id FROM addresses a JOIN users u ON u.id=a.user_id
    WHERE u.email='khach1@example.com' AND a.deleted_at IS NULL LIMIT 1`))[0]!.id
}, 180000)

const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, headers: AuthHeaders = admin, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1/${url}`, headers, payload })

async function place(method: 'COD' | 'BANK_TRANSFER') {
  const items = [{ product_id: product, quantity: 1 }]
  const preview = await call('POST', 'checkout/preview', customer, { items })
  return call('POST', 'orders', { ...customer, 'idempotency-key': randomUUID() },
    { items, quote_version: preview.json().version, address_id: address, payment_method: method })
}

async function ok(url: string, payload: object = {}) {
  const res = await call('POST', url, admin, payload)
  expect(res.statusCode, `${url} ${res.body}`).toBeLessThan(300)
  return res.json()
}

describe('bank transfer orders', () => {
  it('tell the shopper where to pay and are released when never paid', async () => {
    const id = (await place('BANK_TRANSFER')).json().order_id as string
    const view = (await call('GET', `me/orders/${id}`, customer)).json()
    expect(view.payment_instructions).toMatchObject({ amount_vnd: view.total_vnd, content: view.code })

    await ok('admin/maintenance/run')
    expect((await call('GET', `me/orders/${id}`, customer)).json().status).toBe('PENDING')
    // Shortening the setting must not touch the deadline already promised.
    await q(`UPDATE orders SET placed_at=now() - interval '2 hours' WHERE id=$1`, [id])
    await call('PATCH', 'admin/settings', admin, { key: 'payment_deadline_hours', value: '1' })
    expect((await ok('admin/maintenance/run')).cancelled_unpaid_orders).toBe(0)
    await call('PATCH', 'admin/settings', admin, { key: 'payment_deadline_hours', value: '24' })
    await q(`UPDATE orders SET pay_before=now() - interval '1 minute' WHERE id=$1`, [id])
    const reservedBefore = await q<{ n: number }>(`SELECT COALESCE(SUM(reserved_qty),0) AS n FROM inventory`)
    expect((await ok('admin/maintenance/run')).cancelled_unpaid_orders).toBe(1)
    expect((await call('GET', `me/orders/${id}`, customer)).json().status).toBe('CANCELLED')
    const reservedAfter = await q<{ n: number }>(`SELECT COALESCE(SUM(reserved_qty),0) AS n FROM inventory`)
    expect(reservedAfter[0]!.n).toBe(reservedBefore[0]!.n - 1)
  })

  it('can be queued by payment method for the daily follow-up', async () => {
    const list = (await call('GET', 'admin/orders?payment_method=BANK_TRANSFER&payment_status=UNPAID')).json()
    expect(list.data.length).toBe(list.total)
    const codes = list.data.map((o: { code: string }) => o.code)
    const banks = await q<{ code: string }>(`SELECT code FROM orders WHERE payment_method='BANK_TRANSFER' AND payment_status='UNPAID'`)
    expect(codes.sort()).toEqual(banks.map((b) => b.code).sort())
  })

  it('are refused when the shop has no receiving account', async () => {
    expect((await call('PATCH', 'admin/settings', admin, { key: 'bank_account_number', value: '' })).statusCode).toBe(200)
    expect((await place('BANK_TRANSFER')).statusCode).toBe(422)
    expect((await call('GET', 'store-info', {})).json().bank).toBeNull()
    await call('PATCH', 'admin/settings', admin, { key: 'bank_account_number', value: '123456789' })
    expect((await place('BANK_TRANSFER')).statusCode).toBe(201)
  })

  it('never save half of a new receiving account', async () => {
    const before = (await call('GET', 'store-info', {})).json().bank
    const bad = await call('PATCH', 'admin/settings', admin, { entries: [
      { key: 'bank_name', value: 'Ngân hàng mới' }, { key: 'bank_account_number', value: 'abc' },
    ] })
    expect(bad.statusCode).toBe(422)
    const partial = await call('PATCH', 'admin/settings', admin, { entries: [{ key: 'bank_account_name', value: '' }] })
    expect(partial.statusCode).toBe(422)
    expect((await call('GET', 'store-info', {})).json().bank).toEqual(before)
  })
})

describe('failed delivery and recall', () => {
  it('closes only after the goods are back, owes the money, and will not close a recall unhandled', async () => {
    const id = (await place('BANK_TRANSFER')).json().order_id as string
    await ok(`admin/orders/${id}/payment`, { reference: 'CK-CLOSE-1' })
    for (const step of ['confirm', 'prepare', 'ship', 'delivery_failed']) await ok(`admin/orders/${id}/${step}`)
    const blocked = await call('POST', `admin/orders/${id}/close-failed`, admin, { reason: 'Khách không nhận hàng' })
    expect(blocked.json().error.code).toBe('GOODS_NOT_RETURNED')

    const order = (await call('GET', `admin/orders/${id}`)).json()
    const allocation = order.lines[0].allocations[0]
    await ok(`admin/orders/${id}/returns`, {
      allocation_id: allocation.id, warehouse_id: await warehouseId(), quantity: 1,
      reason: 'Hàng quay về kho', request_key: randomUUID(),
    })
    await ok(`admin/orders/${id}/close-failed`, { reason: 'Khách không nhận hàng' })
    const closed = (await call('GET', `me/orders/${id}`, customer)).json()
    expect(closed.status).toBe('CANCELLED')
    expect(closed.refunds).toHaveLength(1)
    expect(closed.refunds[0].amount_vnd).toBe(closed.total_vnd)

    const account = await call('PUT', `me/orders/${id}/refund-account`, customer,
      { bank_name: 'Vietcombank', account_number: '0011223344', account_name: 'NGUYEN VAN AN' })
    expect(account.statusCode, account.body).toBe(200)

    const recall = await ok(`admin/batches/${allocation.batch_id}/recalls`, { reason: 'Thu hồi để kiểm tra' })
    const early = await call('POST', `admin/recalls/${recall.id}/close`, admin, { summary: 'Đóng khi chưa liên hệ' })
    const contacts = (await call('GET', `admin/recalls/${recall.id}`)).json().contacts
    expect(contacts.length).toBeGreaterThan(0)
    expect(contacts[0].recipient_phone).toBeTruthy()
    expect(early.json().error.code).toBe('CONTACTS_PENDING')
    for (const contact of contacts) await ok(`admin/recalls/${recall.id}/contacts/${contact.id}`, { contact_status: 'CONTACTED' })
    await ok(`admin/recalls/${recall.id}/close`, { summary: 'Đã liên hệ đủ khách' })
  })
})

describe('account help', () => {
  it('lets staff issue a one-time password that replaces the old one', async () => {
    const [user] = await q<{ id: string }>(`SELECT id FROM users WHERE email='khach2@example.com'`)
    const { temporary_password } = await ok(`admin/customers/${user!.id}/reset-password`, { reason: 'Gọi xác minh qua SĐT đơn hàng' })
    expect(await ctx.token('khach2@example.com', temporary_password)).toBeTruthy()
    await expect(ctx.token('khach2@example.com', temporary_password)).rejects.toThrow()
    await expect(ctx.token('khach2@example.com', 'Khach@123456')).rejects.toThrow()
  })

  it('erases a customer on request, but not while money or goods are outstanding', async () => {
    const email = 'xoa-toi@example.com'
    const registered = await call('POST', 'auth/customer/register', {}, { email, password: 'MatKhau@123', name: 'Xin Xóa' })
    const headers = { authorization: `Bearer ${registered.json().token}`, 'x-agri-csrf': '1' }
    expect((await call('POST', 'me/delete', headers, { password: 'sai-mat-khau' })).statusCode).toBe(422)
    const gone = await call('POST', 'me/delete', headers, { password: 'MatKhau@123' })
    expect(gone.statusCode, gone.body).toBe(200)
    await expect(ctx.token(email, 'MatKhau@123')).rejects.toThrow()
    expect((await q(`SELECT 1 FROM users WHERE email=$1`, [email])).length).toBe(0)
    const busy = await call('POST', 'me/delete', customer, { password: 'Khach@123456' })
    expect(busy.json().error.code).toBe('ACCOUNT_BUSY')
  })

  it('keeps the account while a late transfer is still owed back', async () => {
    const email = 'con-no@example.com'
    const registered = await call('POST', 'auth/customer/register', {}, { email, password: 'MatKhau@123', name: 'Còn Nợ' })
    const headers = { authorization: `Bearer ${registered.json().token}`, 'x-agri-csrf': '1' }
    const [order] = await q<{ id: string }>(`SELECT id FROM orders WHERE payment_method='BANK_TRANSFER' AND status='CANCELLED' LIMIT 1`)
    await q(`UPDATE orders SET customer_id=(SELECT id FROM users WHERE email=$2) WHERE id=$1`, [order!.id, email])
    await ok(`admin/orders/${order!.id}/late-transfers`, {
      amount_vnd: 1000, reference: 'TIEN-VE-MUON', reason: 'Tiền về sau khi hủy', received_at: new Date().toISOString(),
    })
    expect((await call('POST', 'me/delete', headers, { password: 'MatKhau@123' })).json().error.code).toBe('ACCOUNT_BUSY')
  })
})
