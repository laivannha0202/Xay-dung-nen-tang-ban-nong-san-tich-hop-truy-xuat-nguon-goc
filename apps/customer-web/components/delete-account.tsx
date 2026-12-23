'use client'

import { useState, type FormEvent } from 'react'
import { api, ApiFailure, errorMessage } from '@/lib/api'
import { Alert } from '@agrimarket/ui'

/** Permanently deletes the signed-in account after password confirmation; the session ends with it. */
export function DeleteAccount({ customerId }: { customerId: string }) {
  const [password, setPassword] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      await api('/me/delete', { method: 'POST', body: JSON.stringify({ password }) })
      // Drop the unsent checkout kept for this account so it cannot be replayed by another login.
      localStorage.removeItem(`agri.checkout.pending.${customerId}`)
      window.location.replace('/')
    } catch (err) {
      const busyAccount = err instanceof ApiFailure && err.status === 409
      setMessage(busyAccount ? 'Tài khoản đang có đơn hoặc khoản hoàn tiền chưa xử lý xong. Hoàn tất các việc đó rồi thử lại.' : errorMessage(err, 'Không xóa được tài khoản. Thử lại sau.'))
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="delete-account" className="space-y-3 text-sm">
      <h2 id="delete-account" className="font-semibold text-rose-700">Xóa tài khoản</h2>
      <p className="text-ink-700">
        Xóa tài khoản sẽ đăng xuất bạn khỏi mọi thiết bị. Lịch sử đơn hàng và khiếu nại được giữ lại cho cửa hàng đối soát, nhưng bạn không đăng nhập lại được.
      </p>
      {message && <Alert tone="danger">{message}</Alert>}
      {!confirmed ? (
        <button type="button" className="btn-secondary btn-sm text-rose-700" onClick={() => setConfirmed(true)}>
          Tôi muốn xóa tài khoản
        </button>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="label" htmlFor="delete-password">Nhập mật khẩu để xác nhận</label>
            <input
              id="delete-password"
              type="password"
              className="input"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn-danger btn-sm" disabled={busy || !password}>
              {busy ? 'Đang xóa…' : 'Xóa tài khoản vĩnh viễn'}
            </button>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setConfirmed(false)} disabled={busy}>Hủy</button>
          </div>
        </form>
      )}
    </section>
  )
}
