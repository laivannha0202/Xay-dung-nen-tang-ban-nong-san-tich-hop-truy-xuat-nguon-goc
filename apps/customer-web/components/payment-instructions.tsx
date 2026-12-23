'use client'

import { useState } from 'react'
import { dateTimeVN, vnd } from '@/lib/format'
import { Icon } from '@agrimarket/ui'

export interface PaymentInstructionsData {
  bank_name: string
  account_number: string
  account_name: string
  amount_vnd: number
  content: string
  pay_before: string | null
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }
  return (
    <button type="button" onClick={copy} aria-label={`Chép ${label}`} className="btn-ghost btn-sm shrink-0">
      <Icon name="copy" className="h-4 w-4" /> {copied ? 'Đã chép' : 'Chép'}
    </button>
  )
}

/** Bank details the shopper transfers to; the transfer content is the order code so staff can match it. */
export function PaymentInstructions({ data }: { data: PaymentInstructionsData }) {
  const rows = [
    { label: 'Ngân hàng', value: data.bank_name, copy: null },
    { label: 'Số tài khoản', value: data.account_number, copy: data.account_number },
    { label: 'Chủ tài khoản', value: data.account_name, copy: null },
    { label: 'Số tiền', value: vnd(data.amount_vnd), copy: String(data.amount_vnd) },
    { label: 'Nội dung chuyển khoản', value: data.content, copy: data.content },
  ]
  return (
    <section aria-labelledby="payment-instructions" className="surface p-5 sm:p-6">
      <h2 id="payment-instructions" className="font-semibold text-ink-900">Thông tin chuyển khoản</h2>
      <dl className="mt-3 divide-y divide-ink-100 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-3 py-2">
            <dt className="text-ink-500">{row.label}</dt>
            <dd className="flex min-w-0 items-center gap-2">
              <span className="break-all text-right font-medium text-ink-900">{row.value}</span>
              {row.copy !== null && <CopyButton value={row.copy} label={row.label.toLowerCase()} />}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm text-ink-700">
        {data.pay_before
          ? <>Thanh toán trước <strong>{dateTimeVN(data.pay_before)}</strong>. Đơn chưa thanh toán sau thời hạn này sẽ tự động bị hủy.</>
          : 'Đơn đã vào khâu chuẩn bị hàng. Vui lòng chuyển khoản đúng số tiền và nội dung để cửa hàng xác nhận.'}
      </p>
    </section>
  )
}
