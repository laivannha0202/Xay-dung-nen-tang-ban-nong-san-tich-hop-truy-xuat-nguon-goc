'use client'

import { useState, type FormEvent } from 'react'
import { api, ApiFailure } from '@/lib/api'
import { Alert, SectionHeader } from '@agrimarket/ui'

interface FieldDef {
  key: string
  label: string
  placeholder?: string
  type?: string
  inputMode?: 'numeric' | 'text' | 'tel' | 'email'
  min?: number
  max?: number
}

/** Each section is saved through the generic `PATCH /admin/settings {key,value}` endpoint, one key at a time. */
const SECTIONS: Array<{ title: string; hint: string; fields: FieldDef[] }> = [
  {
    title: 'Thông tin cửa hàng',
    hint: 'In trên phiếu và hiển thị cho khách. Để trống nếu chưa có.',
    fields: [
      { key: 'store_name', label: 'Tên cửa hàng' },
      { key: 'store_legal_name', label: 'Tên pháp lý' },
      { key: 'store_address', label: 'Địa chỉ' },
      { key: 'store_hotline', label: 'Hotline', placeholder: 'Ví dụ 0901 234 567', inputMode: 'tel' },
      { key: 'store_email', label: 'Email', placeholder: 'lienhe@example.vn', type: 'email', inputMode: 'email' },
      { key: 'store_tax_code', label: 'Mã số thuế', placeholder: '10 số hoặc 10-3 số', inputMode: 'numeric' },
    ],
  },
  {
    title: 'Tài khoản nhận chuyển khoản',
    hint: 'Khách chuyển khoản vào tài khoản này. Chưa cấu hình thì đơn chuyển khoản không tạo được.',
    fields: [
      { key: 'bank_name', label: 'Ngân hàng' },
      { key: 'bank_account_number', label: 'Số tài khoản', placeholder: '6–20 chữ số', inputMode: 'numeric' },
      { key: 'bank_account_name', label: 'Chủ tài khoản' },
    ],
  },
  {
    title: 'Thời hạn thanh toán',
    hint: 'Số giờ khách có để chuyển khoản sau khi đặt. Quá hạn đơn sẽ bị hủy khi chạy xử lý.',
    fields: [{ key: 'payment_deadline_hours', label: 'Số giờ (1–169)', type: 'number', inputMode: 'numeric', min: 1, max: 169 }],
  },
]

const ALL_FIELDS = SECTIONS.flatMap((s) => s.fields)

function failureText(e: unknown): string {
  if (!(e instanceof ApiFailure)) return 'Không lưu được. Vui lòng thử lại.'
  const fields = e.payload.field_errors
  return fields ? Object.values(fields).join(' ') : e.payload.message
}

export function ShopSettingsForm({ initial }: { initial: Record<string, string> }) {
  const [values, setValues] = useState<Record<string, string>>(initial)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [banner, setBanner] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const changed = ALL_FIELDS.map((f) => f.key).filter((k) => (values[k] ?? '') !== (initial[k] ?? ''))
    setFieldErrors({})
    setBanner(null)
    if (changed.length === 0) {
      setBanner('Chưa có thay đổi nào.')
      return
    }
    setBusy(true)
    // One request, all or nothing: the bank details must never be half updated.
    try {
      await api('/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ entries: changed.map((key) => ({ key, value: values[key] ?? '' })) }),
      })
    } catch (err) {
      const fields = err instanceof ApiFailure ? Object.keys(err.payload.field_errors ?? {}) : []
      const failed = fields.map((f) => changed[Number(f.split('.')[1])]).find(Boolean)
      if (failed) setFieldErrors({ [failed]: failureText(err) })
      setBanner(`Chưa lưu gì. ${failureText(err)}`)
      setBusy(false)
      return
    }
    window.location.reload()
  }

  return (
    <form onSubmit={save} className="space-y-5">
      {banner && <Alert tone="warning">{banner}</Alert>}
      {SECTIONS.map((s) => (
        <section key={s.title} className="card-pad space-y-3">
          <SectionHeader title={s.title} hint={s.hint} />
          <div className="grid gap-3 sm:grid-cols-2">
            {s.fields.map((f) => (
              <div key={f.key}>
                <label className="label" htmlFor={f.key}>{f.label}</label>
                <input
                  id={f.key}
                  name={f.key}
                  type={f.type ?? 'text'}
                  inputMode={f.inputMode}
                  min={f.min}
                  max={f.max}
                  placeholder={f.placeholder}
                  value={values[f.key] ?? ''}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  className="input"
                />
                {fieldErrors[f.key] && <p className="mt-1 text-xs text-rose-700">{fieldErrors[f.key]}</p>}
              </div>
            ))}
          </div>
        </section>
      ))}
      <div>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? 'Đang lưu…' : 'Lưu thông tin'}
        </button>
      </div>
    </form>
  )
}
