import Link from 'next/link'
import { PageHeader, Kpi } from '@agrimarket/ui'
import { authCookie } from '@/lib/session'
import { serverFetch } from '@/lib/api'
import { vnd, dateVN } from '@/lib/format'
import { CreateForm, Field } from '@/components/admin-kit'

import { purchaseStatus, type Purchase, type Options } from './purchase-types'

export default async function Purchases() {
  const cookie=await authCookie()
  const [orders,options]=await Promise.all([serverFetch<Purchase[]>('/admin/purchases',cookie),serverFetch<Options>('/admin/purchases/options',cookie)])
  if (!orders || !options) return <p>Không tải được dữ liệu đơn mua.</p>
  return <div className="space-y-5">
    <PageHeader title="Đơn mua & công nợ nhà cung cấp" description="Theo dõi đơn mua, nhập từng phần theo lô và khoản phải trả thực nhận." />
    <div className="grid gap-3 sm:grid-cols-3">
      <Kpi label="Giá trị thực nhận" value={vnd(orders.reduce((s,o)=>s+o.received_vnd,0))} />
      <Kpi label="Đã thanh toán" value={vnd(orders.reduce((s,o)=>s+o.paid_vnd,0))} />
      <Kpi label="Còn phải trả" value={vnd(orders.reduce((s,o)=>s+o.balance_vnd,0))} />
    </div>
    <CreateForm path="/admin/purchases" title="Tạo đơn mua" fields={<>
      <Field name="code" label="Mã đơn mua" required />
      <Field name="supplier_id" label="Nhà cung cấp" required options={options.suppliers.map(s=>({value:s.id,label:s.name}))} />
      <Field name="due_date" label="Hạn thanh toán" type="date" required />
    </>} />
    <div className="card overflow-x-auto"><table className="w-full text-sm"><thead><tr>
      {['Mã đơn','Nhà cung cấp','Trạng thái','Hạn trả','Thực nhận','Đã trả','Còn nợ'].map(x=><th className="p-3 text-left" key={x}>{x}</th>)}
    </tr></thead><tbody>{orders.map(o=><tr className="border-t" key={o.id}>
      <td className="p-3"><Link className="font-semibold underline" href={'/admin/mua-hang/'+o.id}>{o.code}</Link></td>
      <td className="p-3">{o.supplier_name}</td><td className="p-3">{purchaseStatus[o.status]}</td><td className="p-3">{dateVN(o.due_date)}</td>
      <td className="p-3">{vnd(o.received_vnd)}</td><td className="p-3">{vnd(o.paid_vnd)}</td><td className="p-3">{vnd(o.balance_vnd)}</td>
    </tr>)}</tbody></table>{orders.length===0 && <p className="p-4">Chưa có đơn mua.</p>}</div>
  </div>
}

