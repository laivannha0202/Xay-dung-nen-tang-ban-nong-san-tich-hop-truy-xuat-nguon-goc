'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { api, errorMessage } from '@/lib/api'
import { REFUND_STATUS } from '@/lib/format'
import { Alert } from '@agrimarket/ui'

export interface OpenRefund {
  id: string
  amount_vnd: number
  status: string
  kind: string
  beneficiary_bank: string | null
  beneficiary_account: string | null
  beneficiary_name: string | null
}

const REFUND_KIND: Record<string, string> = {
  COMPENSATION: 'Bồi thường',
  RETURN: 'Hoàn tiền hàng trả về',
  CANCEL: 'Hoàn tiền hủy đơn',
}

/** Bank account the shopper gives for a refund that is still open (PENDING or APPROVED). */
export function RefundAccountForm({ orderId, refunds }: { orderId: string; refunds: OpenRefund[] }) {
  const router = useRouter()
  const saved = refunds.find((r) => r.beneficiary_account) ?? null
  const [editing, setEditing] = useState(!saved)
  const [bankName, setBankName] = useState(saved?.beneficiary_bank ?? '')
  const [accountNumber, setAccountNumber] = useState(saved?.beneficiary_account ?? '')
  const [accountName, setAccountName] = useState(saved?.beneficiary_name ?? '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; tone: 'success' | 'danger' } | null>(null)

  const valid = bankName.trim().length >= 2 && /^\d{6,20}$/.test(accountNumber.trim()) && accountName.trim().length >= 2

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      await api(`/me/orders/${orderId}/refund-account`, {
        method: 'PUT',
        body: JSON.stringify({ bank_name: bankName.trim(), account_number: accountNumber.trim(), account_name: accountName.trim() }),
      })
      setMessage({ tone: 'success', text: 'Đã lưu tài khoản nhận hoàn tiền.' })
      setEditing(false)
      router.refresh()
    } catch (err) {
      setMessage({ tone: 'danger', text: errorMessage(err, 'Không lưu được tài khoản. Thử lại sau.') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="refund-account" className="card-pad space-y-3">
      <h2 id="refund-account" className="font-semibold text-ink-900">Tài khoản nhận hoàn tiền</h2>
      <ul className="space-y-1 text-sm text-ink-700">
        {refunds.map((r) => (
          <li key={r.id}>
            {REFUND_KIND[r.kind] ?? 'Hoàn tiền'}: {r.amount_vnd.toLocaleString('vi-VN')}₫ · {REFUND_STATUS[r.status] ?? r.status}
          </li>
        ))}
      </ul>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {saved && !editing ? (
        <div className="space-y-2 text-sm">
          <dl className="grid grid-cols-[7rem_1fr] gap-y-1">
            <dt className="text-ink-500">Ngân hàng</dt>
            <dd className="text-ink-900">{saved.beneficiary_bank}</dd>
            <dt className="text-ink-500">Số tài khoản</dt>
            <dd className="text-ink-900">{saved.beneficiary_account}</dd>
            <dt className="text-ink-500">Chủ tài khoản</dt>
            <dd className="text-ink-900">{saved.beneficiary_name}</dd>
          </dl>
          <button type="button" className="btn-secondary btn-sm" onClick={() => setEditing(true)}>Sửa tài khoản</button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <p className="hint">Nhập tài khoản đứng tên bạn để cửa hàng chuyển khoản hoàn tiền.</p>
          <div>
            <label className="label" htmlFor="refund-bank">Ngân hàng</label>
            <input id="refund-bank" className="input" value={bankName} onChange={(e) => setBankName(e.target.value)} maxLength={80} required />
          </div>
          <div>
            <label className="label" htmlFor="refund-account-number">Số tài khoản</label>
            <input
              id="refund-account-number"
              className="input"
              inputMode="numeric"
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder="6–20 chữ số"
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="refund-account-name">Chủ tài khoản</label>
            <input id="refund-account-name" className="input" value={accountName} onChange={(e) => setAccountName(e.target.value)} maxLength={80} required />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn-primary btn-sm" disabled={busy || !valid}>
              {busy ? 'Đang lưu…' : 'Lưu tài khoản'}
            </button>
            {saved && (
              <button type="button" className="btn-ghost btn-sm" onClick={() => setEditing(false)} disabled={busy}>Hủy</button>
            )}
          </div>
        </form>
      )}
    </section>
  )
}
