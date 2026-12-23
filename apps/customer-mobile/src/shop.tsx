import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { api } from './api'
import { useAuth } from './auth'
import { dateVN, dateTimeVN, vnd } from './format'
import type { Nav } from './nav'
import { radius, space, theme, font } from './theme'
import { useFetch } from './useFetch'
import { Card, SectionLabel } from './ui'
import type { PaymentInstructions, RecallAlert, StoreInfo } from './types'

/** Public store identity and bank account. Callers treat `bank: null` as "no transfer possible". */
export const useStoreInfo = () => useFetch<StoreInfo>(() => api<StoreInfo>('/store-info'), [])

/** A label/value line whose value can be selected and copied (account numbers, transfer content). */
function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.line}>
      <Text style={s.muted}>{label}</Text>
      <Text selectable style={s.value}>{value}</Text>
    </View>
  )
}

/** Recalled lots this customer received. Pressing one opens the order that holds it. Hidden when none. */
export function RecallAlerts({ nav }: { nav: Nav }) {
  const { user } = useAuth()
  const { data } = useFetch<RecallAlert[]>(
    () => (user ? api<RecallAlert[]>('/me/alerts') : Promise.resolve([])),
    [user?.id],
  )
  if (!data?.length) return null
  return (
    <View style={s.stack}>
      {data.map((a) => (
        <Pressable
          key={`${a.order_id}-${a.batch_code}`}
          accessibilityRole="button"
          accessibilityLabel={`Lô ${a.batch_code} thuộc diện thu hồi, xem đơn ${a.order_code}`}
          onPress={() => nav.push({ name: 'order', id: a.order_id })}
          style={({ pressed }) => [s.alert, pressed && { opacity: 0.85 }]}
        >
          <View style={s.row}>
            <Ionicons name="warning-outline" size={18} color={theme.danger} accessible={false} />
            <Text style={[s.alertTitle, s.flex]}>
              Lô {a.batch_code} · {a.product_name} thuộc diện thu hồi
            </Text>
          </View>
          {a.reason ? <Text style={s.body}>{a.reason}</Text> : null}
          <Text style={s.muted}>
            Đơn {a.order_code} · từ {dateVN(a.started_at)} · Xem đơn ›
          </Text>
        </Pressable>
      ))}
    </View>
  )
}

/** Where and how much to transfer for a bank order. Renders nothing when the API issues none. */
export function PaymentInstructionsCard({ instructions }: { instructions: PaymentInstructions | null | undefined }) {
  if (!instructions) return null
  return (
    <Card>
      <Text style={s.title}>Thông tin chuyển khoản</Text>
      <Line label="Ngân hàng" value={instructions.bank_name} />
      <Line label="Số tài khoản" value={instructions.account_number} />
      <Line label="Chủ tài khoản" value={instructions.account_name} />
      <Line label="Số tiền" value={vnd(instructions.amount_vnd)} />
      <Line label="Nội dung chuyển khoản" value={instructions.content} />
      {instructions.pay_before ? <Line label="Chuyển trước" value={dateTimeVN(instructions.pay_before)} /> : null}
      <Text style={s.muted}>Chuyển đúng số tiền và nội dung để đơn được xác nhận thủ công.</Text>
    </Card>
  )
}

/** Shop identity for the account tab. Only configured fields are shown. */
export function StoreInfoCard({ info }: { info: StoreInfo | null | undefined }) {
  if (!info) return null
  const { store } = info
  const rows: Array<[string, string]> = [
    ['Tên cửa hàng', store.name],
    ['Đơn vị pháp lý', store.legal_name],
    ['Địa chỉ', store.address],
    ['Hotline', store.hotline],
    ['Email', store.email],
    ['Mã số thuế', store.tax_code],
  ].filter((r): r is [string, string] => r[1] !== '')
  if (rows.length === 0) return null
  return (
    <>
      <SectionLabel>Thông tin cửa hàng</SectionLabel>
      <Card>
        {rows.map(([label, value]) => (
          <Line key={label} label={label} value={value} />
        ))}
      </Card>
    </>
  )
}

/** Fetches the order's transfer instructions right after checkout, so the shopper can pay at once. */
export function OrderPaymentInstructions({ orderId }: { orderId: string }) {
  const { data } = useFetch<{ payment_instructions?: PaymentInstructions | null }>(
    () => api(`/me/orders/${encodeURIComponent(orderId)}`),
    [orderId],
  )
  return <PaymentInstructionsCard instructions={data?.payment_instructions} />
}

const s = StyleSheet.create({
  stack: { gap: space.sm },
  alert: {
    backgroundColor: '#FEF2F2',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: theme.danger,
    padding: space.md,
    gap: space.xs,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  flex: { flex: 1 },
  alertTitle: { fontSize: 14, fontFamily: font[700], color: theme.danger },
  title: { fontSize: 15, fontFamily: font[700], color: theme.text },
  body: { fontSize: 14, lineHeight: 20, fontFamily: font[400], color: theme.text },
  muted: { fontSize: 13, lineHeight: 18, fontFamily: font[400], color: theme.muted },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.md, paddingVertical: 3 },
  value: { flexShrink: 1, textAlign: 'right', fontSize: 14, lineHeight: 20, fontFamily: font[500], color: theme.text },
})
