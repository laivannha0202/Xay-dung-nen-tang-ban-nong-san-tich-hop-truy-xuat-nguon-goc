import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider, initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useFonts } from 'expo-font'
import {
  HOME_STATE,
  backRoute,
  openTab,
  pushRoute,
  replaceTop,
  type NavState,
  type Route,
  type Tab,
} from '@agrimarket/core'
import { AuthProvider, useAuth } from './src/auth'
import { DialogProvider } from './src/dialog'
import { CartProvider, useCart } from './src/cart'
import { refreshMemory } from './src/memory'
import type { Nav } from './src/nav'
import { AccountScreen, ScanScreen } from './src/screens2'
import { CartScreen, Screen } from './src/screens'
import { HomeScreen, ProductListScreen } from './src/home'
import { display, font, radius, theme } from './src/theme'
import { BottomSheet, BrandLogo, Button } from './src/ui'

const TABS: Array<{ key: Tab; label: string; icon: keyof typeof Ionicons.glyphMap; active: keyof typeof Ionicons.glyphMap }> = [
  { key: 'home', label: 'Trang chủ', icon: 'home-outline', active: 'home' },
  { key: 'catalog', label: 'Danh mục', icon: 'grid-outline', active: 'grid' },
  { key: 'cart', label: 'Giỏ hàng', icon: 'cart-outline', active: 'cart' },
  { key: 'orders', label: 'Đơn hàng', icon: 'receipt-outline', active: 'receipt' },
  { key: 'account', label: 'Tài khoản', icon: 'person-outline', active: 'person' },
]

/** Be Vietnam Pro ships in the bundle so the app matches the websites on every device. */
const FONTS = {
  ...Ionicons.font,
  [font[400]]: require('./assets/fonts/BeVietnamPro-400.ttf'),
  [font[500]]: require('./assets/fonts/BeVietnamPro-500.ttf'),
  [font[600]]: require('./assets/fonts/BeVietnamPro-600.ttf'),
  [font[700]]: require('./assets/fonts/BeVietnamPro-700.ttf'),
}

function Shell() {
  const [fontsLoaded, fontError] = useFonts(FONTS)
  const { user, booting } = useAuth()
  const { count, reload } = useCart()
  const insets = useSafeAreaInsets()
  const [navState, setNavState] = useState<NavState>(HOME_STATE)
  const [term, setTerm] = useState('')
  const [exitAsk, setExitAsk] = useState(false)

  // The system Back handler is registered once, so it must read the live state, not a capture.
  const stateRef = useRef(navState)
  stateRef.current = navState
  const exitRef = useRef(exitAsk)
  exitRef.current = exitAsk

  // Web: every screen change is a history entry, so the browser's Back button steps through the app
  // like the in-app "Quay lại". On web, pop() goes through history.back() so the two never drift apart.
  const historyIdx = useRef(0)
  const historyJson = useRef(JSON.stringify(HOME_STATE))
  const fromHistory = useRef(false)
  const replacing = useRef(false)
  useEffect(() => {
    if (Platform.OS !== 'web') return
    window.history.replaceState({ i: 0 }, '')
    const onPop = (e: PopStateEvent) => {
      const i = (e.state?.i as number | undefined) ?? 0
      const back = i < historyIdx.current
      historyIdx.current = i
      if (!back) return
      const next = backRoute(stateRef.current)
      if (!next) return
      fromHistory.current = true
      setNavState(next)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  useEffect(() => {
    if (Platform.OS !== 'web') return
    const json = JSON.stringify(navState)
    const replace = replacing.current
    replacing.current = false
    if (json === historyJson.current) return
    historyJson.current = json
    if (fromHistory.current) {
      fromHistory.current = false
      return
    }
    if (replace) {
      window.history.replaceState({ i: historyIdx.current }, '')
      return
    }
    historyIdx.current += 1
    window.history.pushState({ i: historyIdx.current }, '')
  }, [navState])

  const { tab, stack } = navState
  const top = stack[stack.length - 1]

  const nav = useMemo<Nav>(
    () => ({
      openAccount: () => setNavState((s) => openTab(s, 'account')),
      openCart: () => setNavState((s) => openTab(s, 'cart')),
      push: (r) => {
        if (r.name === 'saved') void refreshMemory()
        setNavState((s) => pushRoute(s, r))
      },
      replace: (r) => {
        replacing.current = true
        setNavState((s) => replaceTop(s, r))
      },
      pop: () => {
        const next = backRoute(stateRef.current)
        // Root of Home has nothing to pop to: the caller decides what to do instead.
        if (!next) return false
        if (Platform.OS === 'web') window.history.back()
        else setNavState(next)
        return true
      },
    }),
    [],
  )

  const goTab = useCallback(
    (next: Tab) => {
      setNavState((s) => openTab(s, next))
      if (next === 'home' || next === 'catalog') void refreshMemory()
      if (next === 'cart') void reload().catch(() => {})
    },
    [reload],
  )

  // Android back: sheet → screen → Home tab; the app only closes on an explicit confirmation.
  useEffect(() => {
    // BackHandler is native-only; on web the browser's own back control drives navigation.
    if (Platform.OS === 'web') return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (exitRef.current) {
        setExitAsk(false)
        return true
      }
      const next = backRoute(stateRef.current)
      if (next) {
        setNavState(next)
        return true
      }
      setExitAsk(true)
      return true
    })
    return () => sub.remove()
  }, [])

  // Signing out (or swapping accounts) drops every pushed screen so no private page survives.
  const userId = user?.id ?? null
  const lastUser = useRef(userId)
  useEffect(() => {
    if (lastUser.current === userId) return
    const keepTraceComplaint = !lastUser.current && userId && top?.name === 'traceComplaint'
    lastUser.current = userId
    if (keepTraceComplaint) return
    setNavState(HOME_STATE)
    setTerm('')
    setExitAsk(false)
  }, [top?.name, userId])

  if (booting || !fontsLoaded) {
    return (
      <View style={[s.safe, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={s.bootstrap}>
          <BrandLogo size={34} />
          {fontError ? (
            <Text accessibilityRole="alert" style={{ color: theme.danger, fontSize: 14, textAlign: 'center', paddingHorizontal: 24 }}>
              Không tải được phông chữ hoặc biểu tượng. Hãy mở lại AgriMarket.
            </Text>
          ) : (
            <>
              <ActivityIndicator color={theme.primary} />
              <Text style={s.loading}>Đang khởi động AgriMarket…</Text>
            </>
          )}
        </View>
      </View>
    )
  }

  return (
    <View style={[s.safe, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      <StatusBar style="dark" />
      {/* The header owns the status-bar inset, so nothing ever sits under the clock or the notch. */}
      <View style={[s.header, { paddingTop: insets.top + 6 }]}>
        {top ? (
          <View style={s.barRow}>
            <Pressable onPress={() => nav.pop()} accessibilityRole="button" accessibilityLabel="Quay lại" style={s.backBtn} hitSlop={8}>
              <Ionicons name="chevron-back" size={20} color={theme.text} />
              <Text style={s.back}>Quay lại</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={s.barRow}>
              <View style={s.brandRow}>
                <BrandLogo size={28} />
                <Text style={s.brand}>AgriMarket</Text>
              </View>
              <View style={s.headerActions}>
                <Pressable
                  onPress={() => nav.push({ name: 'scan' })}
                  accessibilityRole="button"
                  accessibilityLabel="Quét mã QR truy xuất"
                  hitSlop={6}
                  style={s.iconBtn}
                >
                  <Ionicons name="qr-code-outline" size={20} color={theme.text} />
                </Pressable>
                <Pressable
                  onPress={() => goTab('cart')}
                  accessibilityRole="button"
                  accessibilityLabel={`Giỏ hàng, ${count} sản phẩm`}
                  hitSlop={6}
                  style={s.iconBtn}
                >
                  <Ionicons name="cart-outline" size={21} color={theme.text} />
                  {count > 0 && (
                    <View style={s.cartBadge}>
                      <Text style={s.cartBadgeText}>{count > 9 ? '9+' : count}</Text>
                    </View>
                  )}
                </Pressable>
              </View>
            </View>
            <View style={s.searchRow}>
              <View style={s.searchField}>
                <Ionicons name="search" size={16} color={theme.muted} />
                <TextInput
                  style={s.searchInput}
                  value={term}
                  onChangeText={setTerm}
                  placeholder="Tìm nông sản…"
                  placeholderTextColor={theme.muted}
                  returnKeyType="search"
                  accessibilityLabel="Tìm kiếm nông sản"
                  onSubmitEditing={() =>
                    nav.push({ name: 'products', q: term.trim() || undefined })
                  }
                />
              </View>
              <Pressable
                onPress={() => nav.push({ name: 'products', q: term.trim() || undefined })}
                accessibilityRole="button"
                accessibilityLabel="Tìm kiếm"
                style={({ pressed }) => [s.searchBtn, pressed && { opacity: 0.85 }]}
              >
                <Ionicons name="search" size={18} color="#182230" />
              </Pressable>
            </View>
          </>
        )}
      </View>

      <View style={{ flex: 1 }}>
        {top?.name === 'products' ? (
          <ProductListScreen nav={nav} q={top.q} category={top.category} sort={top.sort} inStock={top.inStock} />
        ) : top?.name === 'scan' ? (
          <ScanScreen nav={nav} />
        ) : top ? (
          <Screen nav={nav} route={top} />
        ) : tab === 'home' ? (
          <HomeScreen nav={nav} />
        ) : tab === 'catalog' ? (
          <ProductListScreen nav={nav} />
        ) : tab === 'cart' ? (
          <CartScreen nav={nav} />
        ) : tab === 'orders' && user ? (
          <Screen nav={nav} route={{ name: 'orders' }} />
        ) : (
          <AccountScreen nav={nav} />
        )}
      </View>

      {/* Background runs into the gesture bar; the labels stay above it. */}
      <View style={[s.tabbar, { paddingBottom: Math.max(insets.bottom, 6) }]}>
        {TABS.map((t) => {
          const on = tab === t.key && !top
          return (
            <Pressable
              key={t.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={t.label}
              onPress={() => goTab(t.key)}
              style={s.tab}
            >
              <View>
                <Ionicons name={on ? t.active : t.icon} size={22} color={on ? theme.primary : theme.muted} />
                {t.key === 'cart' && count > 0 && (
                  <View style={s.tabBadge}>
                    <Text style={s.tabBadgeText}>{count > 9 ? '9+' : count}</Text>
                  </View>
                )}
              </View>
              <Text style={[s.tabText, on && s.tabActive]} numberOfLines={1}>{t.label}</Text>
            </Pressable>
          )
        })}
      </View>

      <BottomSheet open={exitAsk} onClose={() => setExitAsk(false)} title="Thoát AgriMarket?">
        <Text style={s.exitHint}>Bạn đang ở Trang chủ. Thoát ứng dụng hay tiếp tục mua sắm?</Text>
        <Button label="Tiếp tục mua sắm" variant="secondary" onPress={() => setExitAsk(false)} />
        <Button label="Thoát ứng dụng" icon="exit-outline" onPress={() => BackHandler.exitApp()} />
      </BottomSheet>
    </View>
  )
}

export default function App() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <DialogProvider>
        <AuthProvider>
          <CartProvider>
            <Shell />
          </CartProvider>
        </AuthProvider>
      </DialogProvider>
    </SafeAreaProvider>
  )
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.surface },
  bootstrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loading: { color: theme.muted, fontSize: 14, fontFamily: font[400] },
  header: {
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
    backgroundColor: theme.surface,
  },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 34 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 },
  brand: { fontSize: 17, fontFamily: display, color: theme.text, letterSpacing: -0.2 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 'auto' },
  // 44 pt target on a 34 pt icon, so the QR and cart buttons are easy to hit without crowding.
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  cartBadge: {
    position: 'absolute',
    top: 5,
    right: 4,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    borderRadius: 8,
    backgroundColor: theme.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cartBadgeText: { color: theme.white, fontSize: 10, fontFamily: font[700] },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchField: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.white,
  },
  searchInput: { flex: 1, fontSize: 14.5, color: theme.text, padding: 0, fontFamily: font[400] },
  searchBtn: {
    width: 44,
    height: 40,
    borderRadius: radius.sm,
    backgroundColor: theme.buy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: -4, minHeight: 44 },
  back: { fontSize: 15, color: theme.text, fontFamily: font[600] },
  tabbar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    backgroundColor: theme.surface,
  },
  tab: { flex: 1, paddingTop: 8, paddingBottom: 4, alignItems: 'center', gap: 3, minHeight: 50 },
  tabText: { fontSize: 10.5, color: theme.muted, fontFamily: font[500] },
  tabActive: { color: theme.primary, fontFamily: font[700] },
  tabBadge: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    borderRadius: 8,
    backgroundColor: theme.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadgeText: { color: theme.white, fontSize: 10, fontFamily: font[700] },
  exitHint: { fontSize: 14, lineHeight: 20, color: theme.muted, fontFamily: font[400], marginBottom: 12 },
})
