import { StatementImport } from '@/components/statement-import'
import Link from 'next/link'
import { PageHeader, Kpi, StatusPill, EmptyState, Badge, Icon } from '@agrimarket/ui'
import { authCookie } from '@/lib/session'
import { serverFetch } from '@/lib/api'
import { vnd, dateTimeVN, REFUND_KIND } from '@/lib/format'
import { Act } from '@/components/admin-kit'

interface Refund {
  id: string
  order_id: string
  order_code: string
  customer_email: string
  amount_vnd: number
  reason: string
  status: string
  note: string
  created_at: string
  completed_at: string | null
  reference: string | null
  kind: 'COMPENSATION' | 'RETURN' | 'CANCEL'
  beneficiary_bank: string | null
  beneficiary_account: string | null
  beneficiary_name: string | null
}

const REFUND_STATUS: Record<string, string> = {
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  COMPLETED: 'Đã hoàn tất',
  REJECTED: 'Từ chối',
}

export default async function AdminPayments() {
  const cookie = await authCookie()
  const [refunds,statements] = await Promise.all([
    serverFetch<Refund[]>('/admin/refunds',cookie),
    serverFetch<{id:string;reference:string;kind:string;target:string;amount_vnd:number;status:string;detail:string;occurred_at:string}[]>('/admin/payment-statements',cookie),
  ])
  const rows = refunds ?? []
  const pending = rows.filter((r) => r.status === 'PENDING')
  const approved = rows.filter((r) => r.status === 'APPROVED')
  const completed = rows.filter((r) => r.status === 'COMPLETED')
  const pendingTotal = pending.reduce((s, r) => s + Number(r.amount_vnd ?? 0), 0)
  const completedTotal = completed.reduce((s, r) => s + Number(r.amount_vnd ?? 0), 0)
  const requestedTotal = rows.reduce((s, r) => s + Number(r.amount_vnd ?? 0), 0)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Thanh toán & hoàn tiền"
        breadcrumb="Bán hàng / Thanh toán"
        description="Xác nhận thanh toán chuyển khoản tại trang chi tiết đơn hàng. Yêu cầu hoàn tiền tạo tại đây hoặc từ trang đơn."
        actions={<Badge tone="neutral">{rows.length} yêu cầu</Badge>}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Chờ duyệt" value={pending.length} icon="clock" tone="warning" hint={pending.length ? `${vnd(pendingTotal)} đang chờ` : 'Không có yêu cầu mới'} />
        <Kpi label="Đã duyệt" value={approved.length} icon="check" tone="info" hint="Chờ chuyển tiền cho khách" />
        <Kpi label="Đã hoàn tất" value={completed.length} icon="payment" tone="success" hint={`Đã hoàn ${vnd(completedTotal)}`} />
        <Kpi label="Tổng đề nghị hoàn" value={vnd(requestedTotal)} icon="report" tone="brand" />
      </div>

      <StatementImport />
      <section className="card p-4 space-y-3">
        <h2 className="font-semibold">Lịch sử đối soát (500 giao dịch gần nhất)</h2>
        {!statements ? <p>Không tải được dữ liệu đối soát.</p> : statements.length===0 ? <p>Chưa nhập sao kê.</p> :
          <div className="overflow-x-auto"><table className="table-base"><thead><tr>
            <th>Mã giao dịch</th><th>Loại / Mã đối tượng</th><th>Số tiền</th><th>Thời gian</th><th>Kết quả</th>
          </tr></thead><tbody>{statements.map(s=><tr key={s.id}>
            <td>{s.reference}</td><td>{s.kind}<div className="text-xs break-all">{s.target}</div></td><td>{vnd(s.amount_vnd)}</td><td>{dateTimeVN(s.occurred_at)}</td>
            <td><strong>{s.status==='MATCHED'?'Đã khớp':'Cần kiểm tra'}</strong><div className="text-xs">{s.detail}</div></td>
          </tr>)}</tbody></table></div>}
        <p className="text-xs text-ink-600">Giao dịch cần kiểm tra có thể nhập lại nguyên dòng sau khi xử lý nguyên nhân. Hệ thống không tự chuyển tiền.</p>
      </section>

      {pending.length > 0 && (
        <p className="text-sm text-ink-600">
          {pending.length} yêu cầu đang chờ duyệt — duyệt xong mới chuyển tiền được.
        </p>
      )}

      {rows.length === 0 ? (
        <EmptyState
          title="Chưa có yêu cầu hoàn tiền"
          hint="Mọi yêu cầu hoàn tiền đều được lưu vết kiểm toán."
          icon="payment"
        />
      ) : (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Đơn</th>
                <th>Khách</th>
                <th className="text-right">Số tiền</th>
                <th>Lý do</th>
                <th>Trạng thái</th>
                <th>Tạo lúc</th>
                <th className="text-right">Thao tác</th>
                <th className="w-px" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`/admin/don-hang/${r.order_id}`} className="font-medium text-ink-900 hover:text-brand-700 hover:underline">
                      {r.order_code}
                    </Link>
                  </td>
                  <td className="text-xs text-ink-500">
                    {r.customer_email}
                    <div className="text-ink-700">
                      Nhận về: {r.beneficiary_account ? `${r.beneficiary_name ?? '—'} · ${r.beneficiary_bank ?? '—'} · ${r.beneficiary_account}` : 'chưa có tài khoản'}
                    </div>
                  </td>
                  <td className="text-right tabular-nums">
                    {vnd(r.amount_vnd)}
                    <div className="text-xs font-normal text-ink-600">{REFUND_KIND[r.kind] ?? r.kind}</div>
                  </td>
                  <td className="max-w-56 break-words text-xs text-ink-600">
                    {r.reason}<div className="text-xs break-all">Mã hoàn: {r.id}</div>
                    {r.reference && <div>Mã giao dịch {r.reference}</div>}
                  </td>
                  <td>
                    <StatusPill value={r.status} label={REFUND_STATUS[r.status] ?? r.status} />
                  </td>
                  <td className="text-xs text-ink-600">{dateTimeVN(r.created_at)}</td>
                  <td className="text-right">
                    {r.status === 'PENDING' && (
                      <div className="flex justify-end gap-1">
                        <Act path={`/admin/refunds/${r.id}/approve`} label="Duyệt" className="btn-primary btn-sm" />
                        <Act path={`/admin/refunds/${r.id}/reject`} label="Từ chối" className="btn-ghost btn-sm" />
                      </div>
                    )}
                    {r.status === 'APPROVED' && (
                      <Act path={`/admin/refunds/${r.id}/complete`} label="Đã chuyển tiền" className="btn-secondary btn-sm"
                        promptLabel="Tham chiếu giao dịch hoàn tiền" promptField="reference" promptMinLength={3} />
                    )}
                  </td>
                  <td>
                    <Link
                      href={`/admin/in/hoan-tien/${r.id}`}
                      target="_blank"
                      className="btn-ghost btn-sm"
                      title="In phiếu hoàn tiền"
                      aria-label="In phiếu hoàn tiền"
                    >
                      <Icon name="print" className="h-3.5 w-3.5" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export const dynamic = 'force-dynamic'
