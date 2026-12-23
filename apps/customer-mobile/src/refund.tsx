import { useState } from 'react'
import { StyleSheet, Text } from 'react-native'
import { api, ApiError } from './api'
import { REFUND_STATUS, vnd } from './format'
import { space, theme, font } from './theme'
import { Button, Card, ErrorText, Field } from './ui'
import type { OrderDetail, OrderRefund } from './types'

const ACCOUNT_NUMBER = /^\d{6,20}$/

/**
 * Where a refund is paid. Shown while a refund is PENDING or APPROVED; the API rejects the
 * change once it is COMPLETED or REJECTED. Prefilled from the account already on file.
 */
export function RefundAccountCard({ order, onSaved }: { order: OrderDetail; onSaved: () => void }) {
  const open = (order.refunds ?? []).filter((r) => r.status === 'PENDING' || r.status === 'APPROVED')
  if (open.length === 0) return null
  const current = open.find((r) => r.beneficiary_account) ?? open[0]
  return <RefundAccountForm key={current.id ?? current.beneficiary_account ?? 'new'} orderId={order.id} refunds={open} current={current} onSaved={onSaved} />
}

function RefundAccountForm({
  orderId,
  refunds,
  current,
  onSaved,
}: {
  orderId: string
  refunds: OrderRefund[]
  current: OrderRefund
  onSaved: () => void
}) {
  const [bank, setBank] = useState(current.beneficiary_bank ?? '')
  const [number, setNumber] = useState(current.beneficiary_account ?? '')
  const [holder, setHolder] = useState(current.beneficiary_name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const valid = bank.trim() !== '' && ACCOUNT_NUMBER.test(number.trim()) && holder.trim() !== ''

  async function save() {
    setBusy(true)
    setError(null)
    setFieldError(null)
    setSaved(false)
    try {
      await api(`/me/orders/${encodeURIComponent(orderId)}/refund-account`, {
        method: 'PUT',
        body: { bank_name: bank.trim(), account_number: number.trim(), account_name: holder.trim() },
      })
      setSaved(true)
      onSaved()
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors?.account_number) setFieldError(err.fieldErrors.account_number)
      else setError(err instanceof Error ? err.message : 'Không lưu được tài khoản hoàn tiền.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <Text style={s.title}>Tài khoản nhận hoàn tiền</Text>
      {refunds.map((r, i) => (
        <Text key={r.id ?? i} style={s.muted}>
          {vnd(r.amount_vnd)} · {REFUND_STATUS[r.status] ?? r.status}
        </Text>
      ))}
      <Field label="Ngân hàng" value={bank} onChangeText={setBank} placeholder="Ví dụ: Vietcombank" />
      <Field
        label="Số tài khoản"
        value={number}
        onChangeText={setNumber}
        keyboardType="number-pad"
        maxLength={20}
        placeholder="6–20 chữ số"
        error={fieldError}
      />
      <Field label="Chủ tài khoản" value={holder} onChangeText={setHolder} />
      <ErrorText message={error} />
      {saved ? <Text style={s.muted}>Đã lưu tài khoản hoàn tiền.</Text> : null}
      <Button icon="save-outline" label="Lưu tài khoản" onPress={() => void save()} busy={busy} disabled={!valid} />
    </Card>
  )
}

const s = StyleSheet.create({
  title: { fontSize: 15, fontFamily: font[700], color: theme.text, marginBottom: space.xs },
  muted: { fontSize: 13, lineHeight: 18, fontFamily: font[400], color: theme.muted },
})
