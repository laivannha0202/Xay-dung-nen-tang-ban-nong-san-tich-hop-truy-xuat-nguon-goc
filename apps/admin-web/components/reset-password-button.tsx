'use client'

import { useState, type FormEvent } from 'react'
import { Alert, Modal } from '@agrimarket/ui'
import { api, ApiFailure } from '@/lib/api'
import { CopyButton } from '@/components/quick-tools'

/**
 * Issues a temporary password. The API returns it once; it is kept only in this dialog's state
 * and is dropped as soon as the dialog closes, so it cannot be recovered from the page later.
 */
export function ResetPasswordButton({ customerId }: { customerId: string }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [password, setPassword] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function close() {
    setOpen(false)
    setReason('')
    setPassword(null)
    setError(null)
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await api<{ temporary_password: string }>(`/admin/customers/${customerId}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      })
      setPassword(res.temporary_password)
    } catch (err) {
      setError(err instanceof ApiFailure ? err.payload.message : 'Không cấp lại được mật khẩu.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="btn-secondary btn-sm" onClick={() => setOpen(true)}>
        Cấp lại mật khẩu
      </button>
      <Modal
        open={open}
        title="Cấp lại mật khẩu cho khách"
        onClose={close}
        footer={
          password ? (
            <button type="button" className="btn-primary" onClick={close}>
              Đã đưa mật khẩu cho khách
            </button>
          ) : null
        }
      >
        {password ? (
          <div className="space-y-3">
            <Alert tone="warning">Mật khẩu tạm chỉ hiển thị một lần. Sao chép và đưa cho khách, khách cần đổi ngay khi đăng nhập.</Alert>
            <div className="flex items-center gap-2">
              <code className="input font-mono text-base select-all">{password}</code>
              <CopyButton value={password} label="Sao chép mật khẩu tạm" />
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label className="label" htmlFor="reset-reason">Lý do cấp lại (tối thiểu 5 ký tự)</label>
              <textarea
                id="reset-reason"
                className="input"
                rows={3}
                minLength={5}
                maxLength={200}
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ví dụ: khách yêu cầu qua điện thoại, đã xác minh"
              />
            </div>
            {error && <Alert tone="danger">{error}</Alert>}
            <div className="flex justify-end">
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Đang cấp…' : 'Cấp mật khẩu tạm'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </>
  )
}
