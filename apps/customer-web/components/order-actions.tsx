'use client'

import { useState } from 'react'
import { api, ApiFailure } from '@/lib/api'
import { Alert } from '@agrimarket/ui'

interface Line {
  id: string
  product_name: string
  reviewed: boolean
}

export interface ComplaintOption {
  allocation_id: string
  batch_code: string
  product_name: string
  shipped_qty: number
}

export function OrderActions({ orderId, status, lines, complaintOptions }: { orderId: string; status: string; lines: Line[]; complaintOptions: ComplaintOption[] }) {
  const [tab, setTab] = useState<'none' | 'review' | 'complaint' | 'cancel'>('none')
  const [lineId, setLineId] = useState(lines[0]?.id ?? '')
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  const [reason, setReason] = useState('')
  const [type, setType] = useState('QUALITY')
  const [description, setDescription] = useState('')
  // A complaint is raised against one shipped lot the shopper picks; never defaulted silently.
  const [allocationId, setAllocationId] = useState('')
  const [files, setFiles] = useState<Array<{ url: string; mime: string }>>([])
  const [uploading, setUploading] = useState(false)
  const [message, setMessage] = useState<{ text: string; tone: 'success' | 'danger' } | null>(null)
  const [busy, setBusy] = useState(false)

  async function upload(file: File) {
    setUploading(true)
    setMessage(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await api<{ url: string; mime: string }>('/uploads', { method: 'POST', body: fd })
      setFiles((f) => [...f, res].slice(0, 5))
    } catch (e) {
      setMessage({ tone: 'danger', text: e instanceof ApiFailure ? e.payload.message : 'Không tải được ảnh.' })
    } finally {
      setUploading(false)
    }
  }

  const canCancel = ['PENDING', 'CONFIRMED', 'PREPARING'].includes(status)
  const canReview = ['DELIVERED', 'COMPLETED'].includes(status)
  const canComplain = ['SHIPPING', 'DELIVERED', 'COMPLETED', 'DELIVERY_FAILED'].includes(status)
  if (!canCancel && !canReview && !canComplain) return null

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true)
    setMessage(null)
    try {
      await fn()
      setMessage({ tone: 'success', text: ok })
      setTimeout(() => window.location.reload(), 800)
    } catch (e) {
      setMessage({ tone: 'danger', text: e instanceof ApiFailure ? e.payload.message : 'Thao tác thất bại.' })
      setBusy(false)
    }
  }

  return (
    <section className="card-pad space-y-3">
      <div className="flex flex-wrap gap-2">
        {canReview && <button type="button" className="btn-secondary btn-sm" onClick={() => setTab(tab === 'review' ? 'none' : 'review')}>Đánh giá</button>}
        {canComplain && <button type="button" className="btn-secondary btn-sm" onClick={() => setTab(tab === 'complaint' ? 'none' : 'complaint')}>Gửi khiếu nại</button>}
        {canCancel && <button type="button" className="btn-danger btn-sm" onClick={() => setTab(tab === 'cancel' ? 'none' : 'cancel')}>Hủy đơn</button>}
      </div>

      {tab === 'review' && (
        <div className="space-y-2 rounded-lg border border-ink-100 bg-sand-50 p-3">
          <label className="label" htmlFor="line">Sản phẩm</label>
          <select id="line" className="select" value={lineId} onChange={(e) => setLineId(e.target.value)}>
            {lines.map((l) => (
              <option key={l.id} value={l.id} disabled={l.reviewed}>
                {l.product_name}{l.reviewed ? ' (đã đánh giá)' : ''}
              </option>
            ))}
          </select>
          <label className="label" htmlFor="rating">Số sao</label>
          <select id="rating" className="select" value={rating} onChange={(e) => setRating(Number(e.target.value))}>
            {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} ★</option>)}
          </select>
          <label className="label" htmlFor="comment">Nhận xét</label>
          <textarea id="comment" className="input" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
          <button
            type="button"
            className="btn-primary btn-sm"
            disabled={busy}
            onClick={() => act(() => api('/me/reviews', { method: 'POST', body: JSON.stringify({ order_line_id: lineId, rating, comment }) }), 'Đã gửi đánh giá.')}
          >
            Gửi đánh giá
          </button>
        </div>
      )}

      {tab === 'complaint' && (
        <div className="space-y-2 rounded-lg border border-ink-100 bg-sand-50 p-3">
          <label className="label" htmlFor="type">Loại vấn đề</label>
          <select id="type" className="select" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="QUALITY">Chất lượng</option>
            <option value="DAMAGED">Hư hỏng</option>
            <option value="WRONG_ITEM">Sai hàng</option>
            <option value="SUSPECTED_FAKE">Nghi hàng giả</option>
            <option value="OTHER">Khác</option>
          </select>
          <label className="label" htmlFor="alloc">Lô hàng liên quan</label>
          <select id="alloc" className="select" value={allocationId} onChange={(e) => setAllocationId(e.target.value)}>
            <option value="" disabled>Chọn lô hàng đã giao</option>
            {complaintOptions.map((o) => (
              <option key={o.allocation_id} value={o.allocation_id}>
                {o.product_name} · Lô {o.batch_code} · đã xuất {o.shipped_qty}
              </option>
            ))}
          </select>
          <label className="label" htmlFor="desc">Mô tả</label>
          <textarea id="desc" className="input" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Mô tả chi tiết vấn đề (tối thiểu 10 ký tự)" />
          <label className="label" htmlFor="ev">Ảnh bằng chứng (JPG/PNG/PDF, tối đa 8MB mỗi tệp)</label>
          <input
            id="ev"
            type="file"
            accept="image/jpeg,image/png,application/pdf"
            className="input"
            disabled={uploading || files.length >= 5}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void upload(f)
            }}
          />
          {uploading && <p className="hint">Đang tải tệp…</p>}
          {files.length > 0 && (
            <ul className="flex flex-wrap gap-2 text-xs">
              {files.map((f) => (
                <li key={f.url} className="rounded border border-ink-200 bg-white px-2 py-1">{f.url.split('/').pop()}</li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className="btn-primary btn-sm"
            disabled={busy || uploading || !allocationId || description.trim().length < 10}
            onClick={() =>
              act(
                () =>
                  api('/me/complaints', {
                    method: 'POST',
                    body: JSON.stringify({
                      allocation_id: allocationId,
                      type,
                      description,
                      files: files.length ? files : undefined,
                    }),
                  }),
                'Đã gửi khiếu nại.',
              )
            }
          >
            Gửi khiếu nại
          </button>
        </div>
      )}

      {tab === 'cancel' && (
        <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50/50 p-3">
          <label className="label" htmlFor="reason">Lý do hủy</label>
          <input id="reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button
            type="button"
            className="btn-danger btn-sm"
            disabled={busy || reason.trim().length < 3}
            onClick={() => act(() => api(`/me/orders/${orderId}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }), 'Đã hủy đơn.')}
          >
            Xác nhận hủy
          </button>
        </div>
      )}

      {message && <Alert tone={message.tone}>{message.text}</Alert>}
    </section>
  )
}
