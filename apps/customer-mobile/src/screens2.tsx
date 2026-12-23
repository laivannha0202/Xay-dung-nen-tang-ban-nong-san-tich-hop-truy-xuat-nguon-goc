import { useRef, useState } from 'react'
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import Ionicons from '@expo/vector-icons/Ionicons'
import { ApiError, api } from './api'
import { useAuth } from './auth'
import { useFetch } from './useFetch'
import { radius, space, theme, font } from './theme'
import { extractToken, type Nav, type Route } from './nav'
import { Button, Card, ErrorText, Field } from './ui'
import { StoreInfoCard, useStoreInfo } from './shop'

export function ScanScreen({ nav }: { nav: Nav }) {
  const [permission, requestPermission] = useCameraPermissions()
  const [manual, setManual] = useState('')
  const [error, setError] = useState<string | null>(null)
  // A QR in view fires on every frame: one scan opens one dossier, and re-arms on the way back.
  const busy = useRef(false)

  async function openToken(raw: string) {
    if (busy.current) return
    const token = extractToken(raw)
    if (!token) return
    busy.current = true
    try {
      await api(`/public/trace/${encodeURIComponent(token)}/scan`, { method: 'POST' })
    } catch {
      /* scan counter is best-effort; the profile itself decides validity */
    }
    nav.push({ name: 'trace', token, scanned: true })
  }
  return (
    <ScrollView
      style={s.scroll}
      contentContainerStyle={s.root}
      keyboardShouldPersistTaps="handled"
    >
      <View style={s.header}>
        <Text style={s.h1}>Quét tem truy xuất</Text>
        <Text style={s.muted}>Hướng camera vào mã QR in trên tem bao bì để xem nguồn gốc lô hàng.</Text>
      </View>

      {permission?.granted ? (
        <View style={s.cameraWrap}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => void openToken(data)}
          />
          <View pointerEvents="none" style={s.frame} />
          <View pointerEvents="none" style={s.frameHint}>
            <Text style={s.frameHintText}>Căn mã QR vào giữa khung</Text>
          </View>
        </View>
      ) : (
        <Card style={s.blocked}>
          <Text style={s.cardTitle}>Chưa có quyền camera</Text>
          <Text style={s.muted}>
            Cần quyền camera để quét tem QR trên bao bì. Có thể nhập mã in trên tem thay thế.
          </Text>
          <ErrorText message={error} />
          <Button
            label="Cho phép dùng camera"
            variant="secondary"
            onPress={() => void requestPermission()}
          />
        </Card>
      )}

      <Card>
        <Text style={s.label}>NHẬP MÃ TEM</Text>
        <Field
          label="Mã tem hoặc đường dẫn QR"
          value={manual}
          onChangeText={setManual}
          placeholder="demo-ca-chua-lo-0001"
        />
        <ErrorText message={error} />
        <Button label="Tra cứu" onPress={() => void openToken(manual)} disabled={manual.trim().length === 0} />
      </Card>

      <Pressable
        accessibilityRole="button"
        onPress={() => nav.push({ name: 'trace', token: 'demo-ca-chua-lo-0001' })}
        style={s.sample}
      >
        <Text style={s.link}>Xem tem mẫu: demo-ca-chua-lo-0001</Text>
      </Pressable>
    </ScrollView>
  )
}

const MENU: { label: string; hint: string; route: Route; icon: keyof typeof Ionicons.glyphMap }[] = [
  { label: 'Quét mã QR truy xuất', icon: 'qr-code-outline', hint: 'Quét tem trên bao bì để xem nguồn gốc', route: { name: 'scan' } },
  { label: 'Đơn hàng của tôi', icon: 'receipt-outline', hint: 'Theo dõi đơn và trạng thái giao', route: { name: 'orders' } },
  { label: 'Sản phẩm yêu thích', icon: 'heart-outline', hint: 'Lưu theo tài khoản — xem giá và tồn kho mới nhất', route: { name: 'saved', kind: 'favourites' } },
  { label: 'Đã xem gần đây', icon: 'time-outline', hint: 'Theo tài khoản · mới nhất trước', route: { name: 'saved', kind: 'viewed' } },
  { label: 'Địa chỉ giao hàng', icon: 'location-outline', hint: 'Thêm, sửa, xóa và chọn địa chỉ mặc định', route: { name: 'addresses' } },
  { label: 'Hồ sơ cá nhân', icon: 'person-outline', hint: 'Cập nhật họ tên và số điện thoại', route: { name: 'profile' } },
  { label: 'Đăng nhập & bảo mật', icon: 'shield-checkmark-outline', hint: 'Đổi mật khẩu, đăng xuất thiết bị', route: { name: 'security' } },
  { label: 'Ví voucher', icon: 'ticket-outline', hint: 'Mã giảm giá đã lưu — dùng ngay khi thanh toán', route: { name: 'vouchers' } },
  { label: 'Đánh giá của tôi', icon: 'star-outline', hint: 'Đánh giá đã gửi', route: { name: 'reviews' } },
  { label: 'Khiếu nại & hỗ trợ', icon: 'chatbubbles-outline', hint: 'Theo dõi phản hồi và trạng thái xử lý', route: { name: 'complaints' } },
]

interface OrderList {
  data: unknown[]
  total?: number
}

export function AccountScreen({ nav }: { nav: Nav }) {
  const { user, login, register, logout } = useAuth()
  const { data: store } = useStoreInfo()
  const hotline = store?.store.hotline ?? ''
  // Counts come from the same endpoints the lists use, so the tiles never drift from the screens.
  const { data: counts } = useFetch<{ orders: number; reviews: number; complaints: number }>(
    async () => {
      if (!user) return { orders: 0, reviews: 0, complaints: 0 }
      const [o, r, c] = await Promise.all([
        api<OrderList>('/me/orders'),
        api<unknown[]>('/me/reviews'),
        api<unknown[]>('/me/complaints'),
      ])
      // /me/orders pages its result; reviews and complaints return plain arrays.
      return { orders: o.total ?? o.data.length, reviews: r.length, complaints: c.length }
    },
    [user?.id],
  )
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Field messages come from the API's `field_errors`; editing a field clears its own.
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const edit = (k: keyof typeof form) => (v: string) => {
    setForm((f) => ({ ...f, [k]: v }))
    setFieldErrors(({ [k]: _clear, ...rest }) => rest)
  }

  async function submit() {
    setBusy(true)
    setError(null)
    setFieldErrors({})
    try {
      if (mode === 'register') await register(form)
      else if (await login(form.email, form.password)) nav.push({ name: 'security' })
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors) setFieldErrors(e.fieldErrors)
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (user) {
    const name = user.name ?? user.email
    const words = name.trim().split(/\s+/).filter(Boolean)
    const initials = ((words[0]?.[0] ?? '') + (words.length > 1 ? words.at(-1)![0] : '')).toUpperCase()
    return (
      <ScrollView style={s.scroll} contentContainerStyle={s.root}>
        <View style={s.profile}>
          <View style={s.avatar}>
            <Text style={s.avatarText}>{initials}</Text>
          </View>
          <View style={s.profileText}>
            <Text style={s.h1}>{name}</Text>
            <Text style={s.muted}>{user.email}</Text>
            {user.phone ? <Text style={s.muted}>{user.phone}</Text> : null}
          </View>
        </View>

        <View style={s.kpiRow}>
          {[
            { label: 'Đơn hàng', route: 'orders' as const, count: counts?.orders },
            { label: 'Đánh giá', route: 'reviews' as const, count: counts?.reviews },
            { label: 'Khiếu nại', route: 'complaints' as const, count: counts?.complaints },
          ].map((k) => (
            <Pressable key={k.label} accessibilityRole="button" style={s.kpi} onPress={() => nav.push({ name: k.route })}>
              <Text style={s.kpiValue}>{k.count ?? '—'}</Text>
              <Text style={s.kpiLabel}>{k.label}</Text>
            </Pressable>
          ))}
        </View>

        <Card style={s.menu}>
          {MENU.map((m, i) => (
            <Pressable
              key={m.label}
              accessibilityRole="button"
              onPress={() => nav.push(m.route)}
              style={[s.menuRow, i < MENU.length - 1 && s.menuRowDivider]}
            >
              <View style={s.menuIcon}>
                <Ionicons name={m.icon} size={22} color={theme.primaryDark} accessible={false} />
              </View>
              <View style={s.menuText}>
                <Text style={s.cardTitle}>{m.label}</Text>
                <Text style={s.muted}>{m.hint}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.muted} accessible={false} />
            </Pressable>
          ))}
        </Card>

        <StoreInfoCard info={store} />

        <View style={s.logout}>
          <Button label="Đăng xuất" icon="log-out-outline" variant="secondary" onPress={() => void logout()} />
        </View>
      </ScrollView>
    )
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={8}
    >
      <ScrollView
        style={s.scroll}
        contentContainerStyle={s.root}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View style={s.header}>
          <Text style={s.h1}>{mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}</Text>
          <Text style={s.muted}>
            {mode === 'login'
              ? 'Đăng nhập để theo dõi đơn hàng, đánh giá và khiếu nại.'
              : 'Tạo tài khoản để lưu địa chỉ và theo dõi đơn hàng.'}
          </Text>
        </View>
        <Card>
          {mode === 'register' && (
            <>
              <Field
                label="Họ tên"
                value={form.name}
                onChangeText={edit('name')}
                autoComplete="name"
                error={fieldErrors?.name}
              />
              <Field
                label="Điện thoại"
                value={form.phone}
                onChangeText={edit('phone')}
                keyboardType="phone-pad"
                error={fieldErrors?.phone}
              />
            </>
          )}
          <Field
            label="Email"
            value={form.email}
            onChangeText={edit('email')}
            keyboardType="email-address"
            autoComplete="email"
            error={fieldErrors?.email}
          />
          <Field
            label="Mật khẩu"
            value={form.password}
            onChangeText={edit('password')}
            secureTextEntry
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            error={fieldErrors?.password}
          />
          <ErrorText message={error} />
          <Button label={mode === 'login' ? 'Đăng nhập' : 'Đăng ký'} onPress={() => void submit()} busy={busy} />
        </Card>
        {mode === 'login' && (
          <View style={s.forgot}>
            <Text style={s.muted}>Quên mật khẩu?</Text>
            {hotline ? (
              <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`tel:${hotline}`)}>
                <Text style={s.link}>Gọi hotline {hotline} để được cấp lại mật khẩu</Text>
              </Pressable>
            ) : (
              <Text style={s.muted}>Liên hệ AgriMarket để được cấp lại mật khẩu.</Text>
            )}
          </View>
        )}
        <Pressable accessibilityRole="button" onPress={() => setMode(mode === 'login' ? 'register' : 'login')} style={s.sample}>
          <Text style={s.link}>{mode === 'login' ? 'Chưa có tài khoản? Đăng ký' : 'Đã có tài khoản? Đăng nhập'}</Text>
        </Pressable>
        <StoreInfoCard info={store} />
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  scroll: { backgroundColor: theme.canvas },
  root: { padding: space.lg, gap: space.lg },
  header: { gap: space.xs },
  h1: { fontSize: 22, fontWeight: '700', fontFamily: font[700], color: theme.text },
  muted: { fontSize: 13, lineHeight: 19, color: theme.muted, fontFamily: font[400] },
  label: { fontSize: 11, fontWeight: '700', fontFamily: font[700], letterSpacing: 0.8, color: theme.muted },
  cardTitle: { fontSize: 15, fontWeight: '600', fontFamily: font[600], color: theme.text },
  link: { color: theme.leafDark, fontSize: 14, fontWeight: '600', fontFamily: font[600] },
  sample: { alignItems: 'center', paddingVertical: space.sm },
  forgot: { alignItems: 'center', gap: space.xs },
  cameraWrap: {
    height: 320,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  frame: {
    position: 'absolute',
    top: 48,
    left: 48,
    right: 48,
    bottom: 48,
    borderWidth: 2,
    borderColor: theme.leaf,
    borderRadius: radius.md,
  },
  frameHint: {
    position: 'absolute',
    bottom: space.lg,
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.sm,
  },
  frameHintText: { color: theme.white, fontSize: 13, fontWeight: '500', fontFamily: font[500] },
  blocked: { gap: space.md },
  profile: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  profileText: { flex: 1, gap: 2 },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: theme.softGreen,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 18, fontWeight: '700', fontFamily: font[700], color: theme.primaryDark },
  kpiRow: { flexDirection: 'row', gap: space.md },
  kpi: {
    flex: 1,
    backgroundColor: theme.white,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: radius.md,
    paddingVertical: space.md,
    paddingHorizontal: space.sm,
    alignItems: 'center',
  },
  kpiValue: { fontSize: 21, fontWeight: '700', fontFamily: font[700], color: theme.primaryDark, fontVariant: ['tabular-nums'] },
  kpiLabel: { marginTop: 2, fontSize: 11, fontFamily: font[500], color: theme.muted, textTransform: 'none', letterSpacing: 0 },
  menu: { padding: 0, gap: 0 },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
  },
  menuRowDivider: { borderBottomWidth: 1, borderBottomColor: theme.border },
  menuText: { flex: 1, gap: 2 },
  menuIcon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: theme.softGreen, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  logout: { marginTop: space.sm, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: space.lg },
})
