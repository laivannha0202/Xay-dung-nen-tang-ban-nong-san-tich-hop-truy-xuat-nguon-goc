import Link from 'next/link'
import { PageHeader, Kpi } from '@agrimarket/ui'
import { authCookie } from '@/lib/session'
import { serverFetch } from '@/lib/api'
import { vnd, qty, dateTimeVN } from '@/lib/format'
import { CreateForm, Field } from '@/components/admin-kit'
import { purchaseStatus, type Purchase, type Options } from '../purchase-types'

interface Detail {
  order: Purchase
  lines: {id:string; product_id:string; product_name:string; unit:string; ordered_qty:number; received_qty:number; unit_cost_vnd:number}[]
  receipts: {id:string;batch_code:string;warehouse_name:string;quantity:number;amount_vnd:number;received_at:string}[]
  payments: {id:string;amount_vnd:number;reference:string;recorded_at:string}[]
}

export default async function PurchaseDetail({params}:{params:Promise<{id:string}>}) {
  const {id}=await params
  const cookie=await authCookie()
  const path='/admin/purchases/'+id
  const [detail,options]=await Promise.all([serverFetch<Detail>(path,cookie),serverFetch<Options>('/admin/purchases/options',cookie)])
  if (!detail || !options) return <p>Không tải được đơn mua.</p>
  const {order,lines,receipts,payments}=detail
  const products=options.products.map(p=>({value:p.id,label:p.name+' ('+p.unit+')'}))
  return <div className="space-y-5">
    <Link className="underline" href="/admin/mua-hang">← Đơn mua & công nợ</Link>
    <PageHeader title={order.code} description={order.supplier_name+' · '+purchaseStatus[order.status]} />
    <div className="grid gap-3 sm:grid-cols-3">
      <Kpi label="Thực nhận" value={vnd(order.received_vnd)} />
      <Kpi label="Đã trả" value={vnd(order.paid_vnd)} />
      <Kpi label="Phải trả" value={vnd(order.balance_vnd)} />
    </div>
    {order.status==='DRAFT' && <CreateForm path={path+'/lines'} title="Thêm hoặc sửa dòng hàng" fields={<>
      <Field name="product_id" label="Sản phẩm" options={products} required />
      <Field name="ordered_qty" label="Số lượng mua" type="number" step="0.001" required />
      <Field name="unit_cost_vnd" label="Đơn giá mua (₫)" type="number" step="1" required />
    </>} />}
    <div className="card p-4 space-y-4"><h2 className="font-semibold">Các dòng hàng</h2>
      {lines.map(l=><div key={l.id} className="border-t pt-3 space-y-2">
        <p className="font-medium">{l.product_name} · {qty(l.received_qty)} / {qty(l.ordered_qty)} {l.unit} · {vnd(l.unit_cost_vnd)}/{l.unit}</p>
        {order.status==='OPEN' && l.received_qty<l.ordered_qty && <CreateForm path={path+'/receipts'} title={'Nhận hàng '+l.product_name} submitLabel="Xác nhận nhập kho" requestKeyField="request_key" preset={{line_id:l.id}} fields={<>
          <Field name="batch_id" label="Lô hàng" options={options.batches.filter(b=>b.product_id===l.product_id&&b.supplier_id===order.supplier_id).map(b=>({value:b.id,label:b.code}))} required />
          <Field name="warehouse_id" label="Kho nhận" options={options.warehouses.map(w=>({value:w.id,label:w.name}))} required />
          <Field name="quantity" label={'Số lượng ('+l.unit+')'} type="number" step="0.001" required />
        </>} />}
      </div>)}
      {!lines.length&&<p>Chưa có dòng hàng.</p>}
    </div>
    {(order.status==='DRAFT'||order.status==='OPEN')&&<CreateForm path={path+'/status'} title="Cập nhật trạng thái đơn mua" fields={<>
      <Field name="status" label="Trạng thái" required options={order.status==='DRAFT'?[{value:'OPEN',label:'Xác nhận đơn mua'},{value:'CANCELLED',label:'Hủy đơn'}]:[{value:'CLOSED',label:'Đóng đơn / kết thúc phần còn lại'},{value:'CANCELLED',label:'Hủy nếu chưa nhận'}]} />
      <Field name="reason" label="Lý do" required />
    </>} />}
    <div className="card p-4 space-y-2"><h2 className="font-semibold">Lịch sử nhận hàng</h2>
      {receipts.map(r=><p key={r.id}>{dateTimeVN(r.received_at)} · {r.batch_code} · {r.warehouse_name} · {qty(r.quantity)} · {vnd(r.amount_vnd)}</p>)}
      {!receipts.length&&<p>Chưa nhận hàng.</p>}
    </div>
    {order.balance_vnd>0&&<CreateForm path={path+'/payments'} title="Ghi nhận thanh toán nhà cung cấp" submitLabel="Ghi nhận" requestKeyField="request_key" fields={<>
      <Field name="amount_vnd" label="Số tiền (₫)" type="number" step="1" required />
      <Field name="reference" label="Mã chứng từ / giao dịch đã thực hiện" required />
    </>} />}
    <div className="card p-4 space-y-2"><h2 className="font-semibold">Lịch sử thanh toán</h2>
      {payments.map(p=><p key={p.id}>{dateTimeVN(p.recorded_at)} · {p.reference} · {vnd(p.amount_vnd)}</p>)}
      {!payments.length&&<p>Chưa thanh toán.</p>}
    </div>
  </div>
}

