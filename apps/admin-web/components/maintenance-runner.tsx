'use client'

import { useState } from 'react'
import { api, ApiFailure } from '@/lib/api'
import { Alert } from '@agrimarket/ui'

interface MaintenanceResult {
  cancelled_unpaid_orders: number
  released_expired_allocations: number
}

/** Runs the same sweep the scheduler does: cancels overdue unpaid orders and frees expired lot holds. */
export function MaintenanceRunner() {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<MaintenanceResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function run() {
    if (!window.confirm('Hủy các đơn chưa thanh toán quá hạn và giải phóng lô đang giữ đã hết hạn?')) return
    setBusy(true)
    setError(null)
    try {
      setResult(await api<MaintenanceResult>('/admin/maintenance/run', { method: 'POST' }))
    } catch (e) {
      setResult(null)
      setError(e instanceof ApiFailure ? e.payload.message : 'Không chạy được xử lý. Vui lòng thử lại.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <button type="button" className="btn-secondary" onClick={run} disabled={busy}>
        {busy ? 'Đang xử lý…' : 'Chạy xử lý đơn quá hạn'}
      </button>
      {error && <Alert tone="danger">{error}</Alert>}
      {result && (
        <Alert tone="success">
          Đã hủy {result.cancelled_unpaid_orders} đơn chưa thanh toán quá hạn · giải phóng {result.released_expired_allocations} phân bổ lô đã hết hạn.
        </Alert>
      )}
    </div>
  )
}
