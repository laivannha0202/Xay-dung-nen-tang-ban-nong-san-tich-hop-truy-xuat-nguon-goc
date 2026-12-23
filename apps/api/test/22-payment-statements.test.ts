import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { bootstrap, type Ctx } from './helpers.js'
import { q } from '../src/db.js'

let ctx:Ctx
beforeAll(async()=>{ctx=await bootstrap()},180000)
afterAll(async()=>{await ctx?.app.close()})

async function fixture(method:'BANK_TRANSFER'|'COD',status='DELIVERED'){
  const [o]=await q(`INSERT INTO orders(code,customer_id,status,payment_method,address_snapshot,subtotal_vnd,total_vnd,placed_at)
    SELECT $1,id,$2,$3,'{}'::jsonb,100000,100000,now()-interval '1 day' FROM users WHERE role='CUSTOMER' LIMIT 1 RETURNING id,code`,
    ['ST-'+randomUUID(),status,method])
  await q("INSERT INTO payments(order_id,method,amount_vnd,status) VALUES($1,$2,100000,'UNPAID')",[o!.id,method])
  return o!
}

describe('statement reconciliation without a bank API',()=>{
  it('reconciles matching transfer, refuses mismatch, safely replays, and confirms actual approved refund',async()=>{
    const headers=await ctx.admin()
    const order=await fixture('BANK_TRANSFER')
    const occurred_at=new Date().toISOString()
    const entry={reference:'ST-IN-'+randomUUID(),kind:'BANK_TRANSFER',target:order.code,amount_vnd:100000,occurred_at}
    const post=(entries:unknown[],h=headers)=>ctx.app.inject({method:'POST',url:'/api/v1/admin/payment-statements',headers:h,payload:{entries}})
    expect((await post([entry],await ctx.customer())).statusCode).toBe(403)
    const wrong=await post([{...entry,reference:'ST-WRONG-'+randomUUID(),amount_vnd:90000}])
    expect(wrong.statusCode).toBe(200)
    expect(wrong.json().review).toBe(1)
    expect((await q('SELECT payment_status FROM orders WHERE id=$1',[order.id]))[0]!.payment_status).toBe('UNPAID')
    expect((await post([entry])).json().matched).toBe(1)
    expect((await post([entry])).json().matched).toBe(1)
    expect((await post([{...entry,amount_vnd:99999}])).statusCode).toBe(409)
    const [paid]=await q("SELECT count(*) AS n FROM payments WHERE order_id=$1 AND status='PAID'",[order.id])
    expect(paid!.n).toBe(1)
    const other=await fixture('BANK_TRANSFER')
    expect((await ctx.app.inject({method:'POST',url:'/api/v1/admin/orders/'+other.id+'/payment',headers,payload:{reference:entry.reference}})).statusCode).toBe(409)
    const [refund]=await q("INSERT INTO refund_requests(order_id,amount_vnd,reason,status,created_at) VALUES($1,40000,'test','PENDING',now()-interval '1 minute') RETURNING id",[order.id])
    const refundEntry={reference:'ST-OUT-'+randomUUID(),kind:'REFUND',target:refund!.id,amount_vnd:40000,occurred_at:new Date().toISOString()}
    expect((await post([refundEntry])).json().review).toBe(1)
    expect((await ctx.app.inject({method:'POST',url:'/api/v1/admin/refunds/'+refund!.id+'/approve',headers,payload:{}})).statusCode).toBe(200)
    expect((await post([refundEntry])).json().matched).toBe(1)
    expect((await post([refundEntry])).json().matched).toBe(1)
    const [state]=await q('SELECT payment_status FROM orders WHERE id=$1',[order.id])
    expect(state!.payment_status).toBe('PARTIALLY_REFUNDED')
    expect((await q('SELECT status FROM refund_requests WHERE id=$1',[refund!.id]))[0]!.status).toBe('COMPLETED')
    const dupe=await post([{...refundEntry,reference:'ST-DUP-'+randomUUID()}])
    expect(dupe.json().review).toBe(1)
  })
  it('reconciles COD only after delivery, permits review retry',async()=>{
    const headers=await ctx.admin()
    const order=await fixture('COD','SHIPPING')
    const entry={reference:'ST-COD-'+randomUUID(),kind:'COD',target:order.code,amount_vnd:100000,occurred_at:new Date().toISOString()}
    const post=()=>ctx.app.inject({method:'POST',url:'/api/v1/admin/payment-statements',headers,payload:{entries:[entry]}})
    expect((await post()).json().review).toBe(1)
    await q("UPDATE orders SET status='DELIVERED' WHERE id=$1",[order.id])
    expect((await post()).json().matched).toBe(1)
    expect((await q('SELECT payment_status FROM orders WHERE id=$1',[order.id]))[0]!.payment_status).toBe('PAID')
  })
  it('reports delivered sales, refunds and known cost by Vietnam date, without inventing missing profit', async () => {
    const headers = await ctx.admin()
    const order = await fixture('COD')
    const date = '2025-10-01'
    const timestamp = '2025-09-30T18:00:00Z'
    await q('UPDATE orders SET is_demo=false WHERE id=$1', [order.id])
    await q("INSERT INTO shipments(order_id,status,delivered_at) VALUES($1,'DELIVERED',$2)", [order.id,timestamp])
    const [line] = await q(`INSERT INTO order_lines(order_id,product_id,product_name,sku,unit,unit_price_vnd,quantity,total_vnd)
      SELECT $1,id,name,sku,unit,50000,2,100000 FROM products LIMIT 1 RETURNING id`, [order.id])
    const [allocation] = await q(`INSERT INTO order_line_allocations(order_line_id,warehouse_id,batch_id,reserved_qty,shipped_qty,unit_price_vnd)
      SELECT $1,warehouse_id,batch_id,2,2,50000 FROM inventory LIMIT 1 RETURNING id`,[line!.id])
    const report = async () => {
      const res = await ctx.app.inject({method:'GET',url:`/api/v1/admin/reports/profit?from=${date}&to=${date}`,headers})
      expect(res.statusCode).toBe(200)
      return res.json()
    }
    expect(await report()).toMatchObject({sales_vnd:100000,unknown_cost_lines:1,gross_profit_vnd:null})
    await q('UPDATE order_line_allocations SET shipped_unit_cost_vnd=20000 WHERE id=$1',[allocation!.id])
    await q("INSERT INTO refund_requests(order_id,amount_vnd,status,completed_at) VALUES($1,10000,'COMPLETED',$2)",[order.id,timestamp])
    expect(await report()).toMatchObject({sales_vnd:100000,refunds_vnd:10000,known_cogs_vnd:40000,unknown_cost_lines:0,gross_profit_vnd:50000,profit_after_losses_vnd:50000})
  })
})
