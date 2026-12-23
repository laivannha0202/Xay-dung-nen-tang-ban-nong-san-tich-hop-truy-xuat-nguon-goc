import Link from 'next/link'
import { authCookie, currentCustomer } from '@/lib/session'
import { serverFetch } from '@/lib/api'
import { dateVN } from '@/lib/format'
import { Alert } from '@agrimarket/ui'

interface RecallAlert {
  order_id: string
  order_code: string
  batch_code: string
  product_name: string
  reason: string
  started_at: string
}

/** Recalled lots this shopper holds or has on order; empty for guests and when none apply. */
export async function RecallAlerts() {
  const user = await currentCustomer()
  if (!user) return null
  const alerts = await serverFetch<RecallAlert[]>('/me/alerts', await authCookie()).catch(() => null)
  if (!alerts?.length) return null
  return (
    <Alert tone="danger">
      <p className="font-semibold">Lô hàng bạn đã mua đang bị thu hồi</p>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {alerts.map((a) => (
          <li key={`${a.order_id}-${a.batch_code}`}>
            {a.product_name} (lô {a.batch_code}, từ {dateVN(a.started_at)}): {a.reason}.{' '}
            <Link href={`/tai-khoan/don-hang/${a.order_id}`} className="font-medium underline">
              Xem đơn {a.order_code}
            </Link>
          </li>
        ))}
      </ul>
    </Alert>
  )
}
