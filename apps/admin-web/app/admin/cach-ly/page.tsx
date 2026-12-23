import Link from 'next/link'
import { PageHeader, Kpi } from '@agrimarket/ui'
import { authCookie } from '@/lib/session'
import { serverFetch } from '@/lib/api'
import { qty, vnd, dateTimeVN } from '@/lib/format'
import { CreateForm, Field } from '@/components/admin-kit'

interface ReturnRow {id:string;order_id:string;order_code:string;batch_code:string;product_name:string;unit:string;warehouse_name:string;quantity:number;status:string;reason:string;received_at:string}
interface Loss {id:string;warehouse_name:string;batch_code:string;product_name:string;unit:string;quantity:number;kind:string;reason:string;loss_vnd:number|null;recorded_at:string}
interface Inv {warehouse_id:string;batch_id:string;warehouse_name:string;batch_code:string;product_name:string;unit:string;available_qty:number;inventory_value_vnd:number|null;on_hand_qty:number}
export default async function Quarantine(){
  const cookie=await authCookie()
  const [returns,losses,inventory]=await Promise.all([serverFetch<ReturnRow[]>('/admin/quarantine',cookie),serverFetch<Loss[]>('/admin/stock/losses',cookie),serverFetch<Inv[]>('/admin/inventory',cookie)])
  if (!returns||!losses||!inventory) return <p>Không tải được dữ liệu kho.</p>
  return <div className="space-y-5">
    <PageHeader title="Hàng cách ly, hao hụt & tiêu hủy" description="Hàng hoàn được cách ly khỏi tồn bán. Ghi nhận giảm tồn thực tế cho hàng hỏng, mất hoặc hết hạn." />
    <div className="grid gap-3 sm:grid-cols-3">
      <Kpi label="Phiếu đang cách ly" value={returns.filter(r=>r.status==='QUARANTINED').length} />
      <Kpi label="Hao hụt có giá vốn" value={vnd(losses.reduce((s,r)=>s+(r.loss_vnd??0),0))} />
      <Kpi label="Phiếu hao hụt chưa có giá vốn" value={losses.filter(r=>r.loss_vnd===null).length} />
    </div>
    <section className="card p-4 space-y-3"><h2 className="font-semibold">Hàng hoàn cách ly</h2>
      {returns.map(r=><div key={r.id} className="border-t pt-3">
        <p><Link href={'/admin/don-hang/'+r.order_id} className="underline">{r.order_code}</Link> · {r.batch_code} · {r.product_name} · {qty(r.quantity)} {r.unit} · {r.warehouse_name}</p>
        <p>{r.status==='QUARANTINED'?'Đang cách ly':'Đã tiêu hủy'} · {r.reason} · {dateTimeVN(r.received_at)}</p>
      </div>)}
      {!returns.length&&<p>Chưa có hàng hoàn.</p>}
    </section>
    <section className="card p-4 space-y-3"><h2 className="font-semibold">Tồn kho có thể xử lý</h2>
      {inventory.filter(i=>i.available_qty>0).map(i=><div key={i.warehouse_id+i.batch_id} className="border-t pt-3">
        <p>{i.warehouse_name} · {i.batch_code} · {i.product_name} · {qty(i.available_qty)} {i.unit} khả dụng</p>
        <CreateForm path="/admin/stock/losses" title="Ghi nhận hao hụt / tiêu hủy" submitLabel="Xác nhận giảm tồn" preset={{warehouse_id:i.warehouse_id,batch_id:i.batch_id}} requestKeyField="request_key" fields={<>
          <Field name="kind" label="Loại xử lý" options={[{value:'DISPOSAL',label:'Tiêu hủy'},{value:'SHRINKAGE',label:'Hao hụt'}]} required />
          <Field name="quantity" label={'Số lượng ('+i.unit+')'} type="number" step="0.001" required />
          <Field name="reason" label="Lý do, chứng từ" required />
        </>} />
      </div>)}
    </section>
    <section className="card p-4 space-y-2"><h2 className="font-semibold">Lịch sử giảm tồn</h2>
      {losses.map(r=><p key={r.id}>{dateTimeVN(r.recorded_at)} · {r.batch_code} · {r.kind==='DISPOSAL'?'Tiêu hủy':'Hao hụt'} · {qty(r.quantity)} {r.unit} · {r.loss_vnd===null?'Chưa có giá vốn':vnd(r.loss_vnd)} · {r.reason}</p>)}
      {!losses.length&&<p>Chưa có phiếu xử lý.</p>}
    </section>
  </div>
}

