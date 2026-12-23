import { useEffect, useRef, useState } from 'react'
import { Image, Linking, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import * as ImagePicker from 'expo-image-picker'
import type { Address, OrderDetail, OrderSummary, ProductDetail, Quote, TracePayload, Voucher } from './types'
import { productPrice } from '@agrimarket/core'
import { ApiError, API_BASE, api } from './api'
import { useAuth } from './auth'
import { useCart } from './cart'
import { useConfirm } from './dialog'
import { storage } from './storage'
import { favourites, recentlyViewed, useMemory } from './memory'
import {
  FREE_SHIPPING_FROM_VND, ORDER_STATUS, PAYMENT_METHOD, PAYMENT_STATUS,
  codDue, dateVN, orderAmounts, orderLineTotals, qty, qtyStep, REFUND_STATUS, REVIEW_STATUS, vnd,
} from './format'
import { imgUrl, type Nav, type Route } from './nav'
import { radius, space, theme, font } from './theme'
import { useFetch } from './useFetch'
import {
  Badge,
  Button,
  Card,
  Choice,
  Divider,
  EmptyState,
  ErrorText,
  Field,
  KpiTile,
  SectionLabel,
} from './ui'
import { AccountScreen, ScanScreen } from './screens2'
import {
  AddressBookScreen,
  ComplaintDetailScreen,
  ComplaintsScreen,
  ProfileScreen,
  ReviewFormScreen,
  ReviewsScreen,
  SecurityScreen,
} from './screens3'
import { VoucherSheet, VouchersScreen } from './vouchers'
import { WardPicker } from './ward-picker'
import { OrderPaymentInstructions, PaymentInstructionsCard, RecallAlerts, useStoreInfo } from './shop'
import { RefundAccountCard } from './refund'
import { SavedScreen } from './home'

/**
 * Batch dossier PDF: the API renders the same public document the website links to. Handing the
 * URL to the OS keeps the file off the JS heap and lets the viewer save or share it.
 * OWNER UAT REQUIRED: the save/share dialog only exists on a real device.
 */
async function openPdf(share: boolean, token: string) {
  const url = `${API_BASE}/t/${encodeURIComponent(token)}/pdf`
  try {
    if (share) await Share.share({ message: url, url })
    else await Linking.openURL(url)
  } catch {
    /* no PDF viewer / share sheet: the trace screen itself shows the same dossier */
  }
}

/** Random key for the checkout idempotency header (CUS-06-06). */
const newIdempotencyKey = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

export function Screen({ nav, route }: { nav: Nav; route: Route }) {
  switch (route.name) {
    case 'products':
      return null
    case 'product':
      return <ProductScreen nav={nav} productKey={route.key} />
    case 'scan':
      return <ScanScreen nav={nav} />
    case 'trace':
      return <TraceScreen nav={nav} token={route.token} scanned={route.scanned} />
    case 'checkout':
      return <CheckoutScreen nav={nav} initialCode={route.code} />
    case 'vouchers':
      return <VouchersScreen nav={nav} />
    case 'orders':
      return <OrdersScreen nav={nav} />
    case 'order':
      return <OrderScreen nav={nav} id={route.id} />
    case 'review':
      return <ReviewFormScreen nav={nav} orderLineId={route.orderLineId} productName={route.productName} />
    case 'reviews':
      return <ReviewsScreen />
    case 'complaints':
      return <ComplaintsScreen nav={nav} />
    case 'traceComplaint':
      return <TraceComplaintScreen nav={nav} route={route} />
    case 'complaint':
      return <ComplaintDetailScreen id={route.id} />
    case 'profile':
      return <ProfileScreen />
    case 'addresses':
      return <AddressBookScreen />
    case 'saved':
      return <SavedScreen nav={nav} kind={route.kind} />
    case 'security':
      return <SecurityScreen />
  }
}

/** Square product thumbnail with an initial-letter fallback for missing art. */
function Thumb({ uri, name, size = 64 }: { uri: string | null; name: string; size?: number }) {
  const box = { width: size, height: size, borderRadius: radius.md }
  if (!uri) {
    return (
      <View style={[s.thumbFallback, box]}>
        <Text style={s.thumbInitial}>{name.trim().charAt(0).toUpperCase()}</Text>
      </View>
    )
  }
  return <Image source={{ uri }} style={box} resizeMode="cover" accessibilityLabel={name} />
}

function ProductScreen({ nav, productKey }: { nav: Nav; productKey: string }) {
  const { add, cart } = useCart()
  const [amount, setAmount] = useState(1)
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { data: p, error: loadError } = useFetch<ProductDetail>(
    () => api<ProductDetail>(`/products/${encodeURIComponent(productKey)}`),
    [productKey],
  )

  const { favourites: favIds } = useMemory()
  const saved = p ? favIds.includes(p.id) : false
  // Recorded only once the product actually loaded; the memory helper de-duplicates and caps.
  useEffect(() => {
    if (p) recentlyViewed.add(p.id)
  }, [p?.id])

  if (!p) {
    return (
      <Scroll>
        {loadError ? <ErrorText message={loadError} /> : <Text style={s.muted}>Đang tải…</Text>}
      </Scroll>
    )
  }

  const { listed, discount, from } = productPrice(p)
  const step = qtyStep(p.unit)
  const inCart = cart?.items.find((item) => item.product_id === p.id)?.quantity ?? 0
  const remaining = Math.max(0, p.available - inCart)
  const quantity = Math.min(amount, remaining)
  // A residual below one step (e.g. 0.25 kg left) is still buyable; only an empty remainder goes to the cart.
  const canAdd = p.in_stock && quantity > 0 && !adding

  async function addToCart(openCart = false) {
    if (!canAdd || !p) return
    setAdding(true)
    try {
      await add(p, quantity)
      if (openCart) nav.openCart()
      else setNotice(`Đã thêm ${qty(quantity)} ${p.unit} vào giỏ.`)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setAdding(false)
    }
  }

  return (
    <View style={{ flex: 1 }}>
    <Scroll>
      {p.images[0]?.url || p.image ? (
        <Image
          source={{ uri: imgUrl(p.images[0]?.url ?? p.image)! }}
          style={s.heroImage}
          resizeMode="cover"
          accessibilityLabel={p.name}
        />
      ) : null}
      <View style={s.wrap}>
        {p.review_count > 0 ? (
          <Badge label={`★ ${Number(p.rating).toFixed(1)} · ${p.review_count} đánh giá`} tone="warn" />
        ) : null}
      </View>
      <Text style={s.h1}>{p.name}</Text>
      <Text style={s.price}>
        {discount > 0 && 'Từ '}{vnd(from)}/{p.unit}
      </Text>
      {discount > 0 && (
        <View style={{ gap: space.xs }}>
          <View style={s.wrap}>
            <Text style={[s.muted, { textDecorationLine: 'line-through' }]}>{vnd(listed)}</Text>
            <Badge label={`−${discount}%`} tone="warn" />
          </View>
          <Text style={s.muted}>Giá tùy lô được phân bổ. Xem giá chính xác khi thanh toán.</Text>
        </View>
      )}
      {p.in_stock && (
        <View style={s.stepperRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="Giảm" style={s.stepBtn}
            disabled={quantity <= step} onPress={() => setAmount(Math.max(step, quantity - step))}>
            <Text style={s.stepText}>−</Text>
          </Pressable>
          <Text style={s.stepValue}>{qty(quantity)} {p.unit}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Tăng" style={s.stepBtn}
            disabled={quantity + step > remaining} onPress={() => setAmount(quantity + step)}>
            <Text style={s.stepText}>+</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <Button label={remaining <= 0 ? 'Xem giỏ' : 'Mua ngay'} disabled={adding}
              onPress={() => remaining <= 0 ? nav.openCart() : void addToCart(true)} />
          </View>
        </View>
      )}
      {p.description && <Text style={s.body}>{p.description}</Text>}
      {(p.origin_note || p.storage) && (
        <Card>
          {p.origin_note && <Row label="Xuất xứ" value={p.origin_note} />}
          {p.storage && <Row label="Bảo quản" value={p.storage} />}
        </Card>
      )}
      {!p.in_stock && <Text style={s.muted}>Hết hàng — quay lại sau nhé.</Text>}
      {notice && <Text style={s.success}>{notice}</Text>}
      <ErrorText message={error} />

      <SectionLabel>Lô đang bán ({p.public_batches.length})</SectionLabel>
      {p.public_batches.map((b) => (
        <Card key={b.code}>
          <View style={s.between}>
            <Text style={s.cardTitle}>{b.code}</Text>
            {b.discount_percent ? <Badge label={`−${b.discount_percent}%`} tone="warn" /> : null}
          </View>
          <Text style={s.muted}>
            {b.farm_name} · {b.province}
          </Text>
          <Divider />
          <Row label="Hạn sử dụng" value={dateVN(b.expiry_date)} />
          {b.discount_percent ? <Text style={s.muted}>Giảm giá do cận hạn.</Text> : null}
        </Card>
      ))}
      {p.public_batches.length === 0 && <EmptyState title="Chưa có lô nào đang bán." />}

      <SectionLabel>Đánh giá ({p.reviews.length})</SectionLabel>
      {p.reviews.length === 0 && <EmptyState icon="star-outline" title="Chưa có đánh giá." hint="Đơn đã giao mới có thể đánh giá." />}
      {p.reviews.map((r, i) => (
        <Card key={i}>
          <View style={s.between}>
            <Text style={s.cardTitle}>
              {'★'.repeat(r.rating)} {r.customer_name}
            </Text>
            <Text style={s.muted}>{dateVN(r.created_at)}</Text>
          </View>
          {r.comment && <Text style={s.body}>{r.comment}</Text>}
        </Card>
      ))}
    </Scroll>
    {/* Price + CTA stay reachable while the shopper reads traceability details. */}
    <View style={s.stickyBar}>
      <View style={{ flex: 1 }}>
        <Text style={s.stickyPrice}>
          {discount > 0 && 'Từ '}{vnd(from)}
          <Text style={s.priceUnit}>/{p.unit}</Text>
        </Text>
        <Text style={p.in_stock ? s.inStock : s.outOfStock}>{p.in_stock ? 'Còn hàng' : 'Hết hàng'}</Text>
      </View>
      <Pressable
        onPress={() => void favourites.toggle(p.id)}
        accessibilityRole="button"
        accessibilityState={{ selected: saved }}
        accessibilityLabel={saved ? `Bỏ ${p.name} khỏi yêu thích` : `Lưu ${p.name} vào yêu thích`}
        style={({ pressed }) => [s.stickyHeart, saved && s.stickyHeartOn, pressed && { opacity: 0.8 }]}
      >
        <Ionicons name={saved ? 'heart' : 'heart-outline'} size={20} color={saved ? theme.danger : theme.muted} />
      </Pressable>
      <Pressable
        onPress={() => void addToCart()}
        disabled={!canAdd}
        accessibilityRole="button"
        accessibilityLabel={`Thêm ${qty(quantity)} ${p.unit} vào giỏ`}
        style={({ pressed }) => [s.stickyBtn, !canAdd && { opacity: 0.5 }, pressed && { opacity: 0.85 }]}
      >
        <Ionicons name="cart-outline" size={17} color="#182230" />
        <Text style={s.stickyBtnText}>Thêm vào giỏ</Text>
      </Pressable>
    </View>
    </View>
  )
}

export function CartScreen({ nav }: { nav: Nav }) {
  const { cart, setQty, reload, clear, merge, syncError, retrySync, dismissRejected } = useCart()
  const confirm = useConfirm()
  const { user } = useAuth()
  const [error, setError] = useState<string | null>(null)
  // The server's own price of this basket: near-expiry lots are discounted per batch and the
  // delivery rule applies to the discounted goods. Guests and unpriceable baskets keep the estimate.
  const { data: priced, error: pricingError } = useFetch(
    async () => user && cart?.items.length
      ? { cart, quote: await api<Quote>('/checkout/preview', { method: 'POST', body: {} }) }
      : null,
    [user?.id, cart],
  )
  const [hasPending, setHasPending] = useState(false)
  useEffect(() => {
    let active = true
    setHasPending(false)
    if (user) void storage.get(`agri.checkout.pending.${user.id}`).then((saved) => {
      if (active) setHasPending(Boolean(saved))
    }).catch(() => undefined)
    return () => { active = false }
  }, [user?.id])

  if (hasPending) return (
    <Scroll>
      <Text style={s.h1}>Giỏ hàng</Text>
      <EmptyState icon="cart-outline" title="Đơn hàng đang chờ xác nhận" hint="Kiểm tra yêu cầu đặt hàng trước khi thay đổi giỏ hàng." />
      <Button label="Kiểm tra đơn đang xử lý" onPress={() => nav.push({ name: 'checkout' })} />
    </Scroll>
  )

  // Device lines still waiting for the account, refused lines and sync failures are shown, never hidden.
  const waiting = merge.lines.length > 0
  const notice = merge.lines.length > 0 || merge.rejected.length > 0 || syncError ? (
    <>
      {merge.lines.length > 0 && (
        <Card>
          <Text style={s.muted}>
            Chưa lưu được {merge.lines.length} sản phẩm từ giỏ trên thiết bị vào tài khoản: {merge.lines.map((l) => l.name).join(', ')}. Ứng dụng sẽ tự thử lại.
          </Text>
        </Card>
      )}
      {merge.rejected.length > 0 && (
        <Card>
          <Text style={s.cardTitle}>Một số sản phẩm không thể thêm vào giỏ:</Text>
          {merge.rejected.map((message, i) => <Text key={i} style={s.muted}>{message}</Text>)}
          <Button label="Đã hiểu" onPress={dismissRejected} />
        </Card>
      )}
      {syncError && (
        <>
          <ErrorText message={syncError} />
          <Button label="Thử lại" onPress={retrySync} />
        </>
      )}
    </>
  ) : null

  if (!cart || cart.items.length === 0) {
    return (
      <Scroll>
        <Text style={s.h1}>Giỏ hàng</Text>
        {notice}
        <EmptyState icon="cart-outline" title="Giỏ hàng trống." hint="Chọn sản phẩm ở tab Trang chủ để bắt đầu." />
      </Scroll>
    )
  }

  const change = (productId: string, next: number) =>
    void setQty(productId, next).catch((e: Error) => setError(e.message))
  const quote = !pricingError && priced?.cart === cart ? priced.quote : null
  const goodsListed = quote ? quote.gross_subtotal_vnd : cart.subtotal_vnd
  const lotDiscount = quote ? quote.batch_discount_vnd : 0
  const goodsNet = quote ? quote.subtotal_vnd : cart.subtotal_vnd
  const shipFee = quote ? quote.ship_fee_vnd : cart.ship_fee_estimate_vnd
  const total = quote ? quote.total_vnd : cart.total_estimate_vnd
  const untilFree = FREE_SHIPPING_FROM_VND - goodsNet
  const clearCart = async () => {
    const ok = await confirm({
      title: 'Xoá toàn bộ giỏ hàng?',
      message: `${cart.items.length} sản phẩm sẽ bị bỏ khỏi giỏ hàng.`,
      confirmLabel: 'Xoá hết',
      destructive: true,
    })
    if (ok) await clear().catch((e: Error) => setError(e.message))
  }
  const removeLine = async (productId: string, name: string) => {
    const ok = await confirm({ title: 'Xóa sản phẩm khỏi giỏ?', message: name, confirmLabel: 'Xóa', destructive: true })
    if (ok) change(productId, 0)
  }

  return (
    <Scroll reload={() => void reload()}>
      <Text style={s.h1}>Giỏ hàng</Text>
      <Text style={s.muted}>{cart.items.length} sản phẩm</Text>
      {notice}
      {cart.items.map((i) => (
        <Card key={i.product_id}>
          <View style={s.productRow}>
            <Thumb uri={imgUrl(i.image, 128)} name={i.name} />
            <View style={s.productBody}>
              <Text style={s.cardTitle} numberOfLines={2}>
                {i.name}
              </Text>
              <Text style={s.muted}>
                {vnd(i.base_price_vnd)}/{i.unit}
              </Text>
              <Text style={s.price}>{vnd(i.line_total_vnd)}</Text>
            </View>
          </View>
          <Divider />
          <View style={s.stepperRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Giảm ${i.name}`}
              onPress={() => change(i.product_id, Math.max(0, i.quantity - qtyStep(i.unit)))}
              style={({ pressed }) => [s.stepBtn, pressed && s.stepBtnPressed]}
            >
              <Text style={s.stepText}>−</Text>
            </Pressable>
            <Text style={s.stepValue}>
              {qty(i.quantity)} {i.unit}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Tăng ${i.name}`}
              onPress={() => change(i.product_id, i.quantity + qtyStep(i.unit))}
              style={({ pressed }) => [s.stepBtn, pressed && s.stepBtnPressed]}
            >
              <Text style={s.stepText}>+</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Xóa ${i.name} khỏi giỏ`}
              onPress={() => void removeLine(i.product_id, i.name)}
              hitSlop={8}
              style={({ pressed }) => [s.removeBtn, pressed && s.stepBtnPressed]}
            >
              <Ionicons name="trash-outline" size={16} color={theme.danger} />
            </Pressable>
          </View>
          {!i.is_available && <Badge label="Không đủ tồn" tone="danger" />}
        </Card>
      ))}
      <ErrorText message={error} />
      <Card>
        <Row label="Tiền hàng theo giá niêm yết" value={vnd(goodsListed)} />
        {lotDiscount > 0 && <Row label="Giảm giá theo lô" value={`−${vnd(lotDiscount)}`} />}
        <Row label={quote ? 'Phí giao (theo giỏ hiện tại)' : 'Phí giao (ước tính)'} value={shipFee === 0 ? 'Miễn phí' : vnd(shipFee)} />
        <Divider />
        <View style={s.between}>
          <Text style={s.cardTitle}>{quote ? 'Tổng dự kiến' : 'Tổng ước tính'}</Text>
          <Text style={s.price}>{vnd(total)}</Text>
        </View>
        {untilFree > 0 ? (
          <Text style={s.muted}>Thêm {vnd(untilFree)} để được miễn phí giao hàng.</Text>
        ) : (
          <Text style={s.success}>Đơn của bạn được miễn phí giao hàng.</Text>
        )}
        <View style={s.progressTrack}>
          <View
            style={[s.progressFill, { width: `${Math.min(100, Math.round((goodsNet / FREE_SHIPPING_FROM_VND) * 100))}%` }]}
          />
        </View>
        <Text style={s.muted}>
          {quote
            ? `Giá đã tính theo lô hiện tại, có giảm lô cận hạn nếu có. Lô và giá chốt lại ở bước thanh toán; miễn phí giao từ ${vnd(FREE_SHIPPING_FROM_VND)}.`
            : user
              ? 'Chưa tính được giảm lô cận hạn; tổng theo giá niêm yết. Bước thanh toán hiển thị giá chốt.'
              : 'Lô cận hạn có thể được giảm giá. Đăng nhập để xem giá đã tính theo lô.'}
        </Text>
      </Card>
      {waiting ? (
        <Text style={s.muted}>Chưa thể đặt hàng: còn {merge.lines.length} sản phẩm từ giỏ trên thiết bị chưa lưu vào tài khoản.</Text>
      ) : (
        <Button icon="cart-outline" label={user ? 'Tiến hành đặt hàng' : 'Đăng nhập để đặt hàng'}
          onPress={() => user ? nav.push({ name: 'checkout' }) : nav.openAccount()} />
      )}
      <Button label="Xoá toàn bộ giỏ" variant="ghost" onPress={clearCart} />
    </Scroll>
  )
}

function CheckoutScreen({ nav, initialCode }: { nav: Nav; initialCode?: string }) {
  const { reload } = useCart()
  const { user } = useAuth()
  const [addressId, setAddressId] = useState<string | null>(null)
  const [payment, setPayment] = useState<'COD' | 'BANK_TRANSFER'>('COD')
  // Transfer needs a configured bank account; without one the API refuses the order (422).
  const { data: store } = useStoreInfo()
  const bankReady = !!store?.bank
  const method = bankReady ? payment : 'COD'
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Keyed on the order id: a replay can answer without a code, and an id is never absent.
  const [placed, setPlaced] = useState<{ id: string; code: string | null } | null>(null)
  const [form, setForm] = useState({ recipient_name: '', phone: '', ward_code: '', street_detail: '' })
  const { data: addresses, reload: reloadAddresses } = useFetch<Address[]>(() => api<Address[]>('/me/addresses'), [])
  const { data: me } = useFetch<{ name: string | null; phone: string | null }>(() => api('/me'), [])
  type Attempt = { key: string; body: { address_id: string; payment_method: 'COD' | 'BANK_TRANSFER'; quote_version: string; promotion_code?: string; note: string } }
  const storageKey = `agri.checkout.pending.${user?.id ?? 'guest'}`
  const [pending, setPending] = useState<Attempt | null>(null)
  const [ready, setReady] = useState(false)
  const submitting = useRef(false)
  useEffect(() => {
    let alive = true
    setReady(false)
    setPending(null)
    if (user) void storage.get(storageKey).then((saved) => {
      if (!alive) return
      if (saved) setPending(JSON.parse(saved) as Attempt)
      setReady(true)
    }).catch(() => {
      if (alive) setError('Không đọc được trạng thái đặt hàng. Vui lòng mở lại ứng dụng.')
    })
    return () => { alive = false }
  }, [storageKey, user?.id])

  const selected = addressId ?? addresses?.find((a) => a.is_default && a.ward_code)?.id ?? addresses?.find((a) => a.ward_code)?.id ?? addresses?.[0]?.id ?? null
  // The applied code is what the server last accepted — typing or picking re-quotes with it.
  const [promo, setPromo] = useState<string | null>(initialCode ?? null)
  const [promoInput, setPromoInput] = useState(initialCode ?? '')
  const [promoError, setPromoError] = useState<string | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)

  // Address or code change invalidates the quote: drop the old one at once so the button
  // cannot submit a total the shopper has not seen, then re-quote under a new request.
  const {
    data: quote, error: quoteError, pending: quotePending, reload: reloadQuote, reset: resetQuote,
  } = useFetch<Quote>(
    () =>
      api<Quote>('/checkout/preview', {
        method: 'POST',
        body: { address_id: selected ?? null, promotion_code: promo },
      }),
    [selected, promo],
  )
  // Wallet list for the picker: its own quote, so an address change re-reads it too.
  const { data: vouchers } = useFetch<Quote>(
    () =>
      api<Quote>('/checkout/preview', {
        method: 'POST',
        body: { address_id: selected ?? null, promotion_code: null },
      }),
    [selected],
  )
  const availableVouchers = vouchers?.available_promotions ?? quote?.available_promotions ?? []

  /** Re-quote whenever the address changes: the fee shown must be the fee charged. */
  function chooseAddress(id: string) {
    if (id === selected) return
    resetQuote()
    setAddressId(id)
  }

  function applyVoucher(code: string) {
    if (code === promo) return
    resetQuote()
    setPromo(code)
    setPromoInput(code)
    setPromoError(null)
  }

  function removeVoucher() {
    resetQuote()
    setPromo(null)
    setPromoInput('')
    setPromoError(null)
  }

  async function createAddress() {
    if (!form.ward_code) {
      setError('Chọn xã/phường nhận hàng trong tỉnh Hưng Yên.')
      return
    }
    setBusy(true)
    try {
      const created = await api<{ id: string }>('/me/addresses', {
        method: 'POST',
        body: {
          recipient_name: form.recipient_name || me?.name || '',
          phone: form.phone || me?.phone || '',
          ward_code: form.ward_code,
          street_detail: form.street_detail,
          is_default: true,
        },
      })
      resetQuote()
      setAddressId(created.id)
      reloadAddresses()
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function placeOrder() {
    // A quote that is being recomputed (or was dropped) is never submitted: its version
    // belongs to an older address/voucher than the one the shopper is confirming.
    if (!user || !ready || submitting.current || busy || (!pending && (!selected || !quote || quotePending))) return
    submitting.current = true
    setBusy(true)
    setError(null)
    let attempt = pending
    try {
      const saved = await storage.get(storageKey)
      if (saved) attempt = JSON.parse(saved) as Attempt
      if (!attempt) {
        if (!selected || !quote) return
        attempt = { key: newIdempotencyKey(), body: {
          // A rejected code is shown with its reason but never submitted with the order.
          address_id: selected, payment_method: method, quote_version: quote.version, promotion_code: quote.promotion ? promo ?? undefined : undefined, note,
        } }
        await storage.set(storageKey, JSON.stringify(attempt))
      }
      setPending(attempt)
      const found = await api<{ order_id: string | null; code: string | null }>(`/orders/by-request/${encodeURIComponent(attempt.key)}`)
      if (found.order_id) {
        await storage.del(storageKey)
        setPending(null)
        setPlaced({ id: found.order_id, code: found.code })
        await reload().catch(() => undefined)
        return
      }
      const res = await api<{ order_id: string; code: string }>('/orders', {
        method: 'POST',
        headers: { 'idempotency-key': attempt.key },
        body: attempt.body,
      })
      await storage.del(storageKey)
      setPending(null)
      setPlaced({ id: res.order_id, code: res.code })
      await reload().catch(() => undefined)
      return
    } catch (e) {
      const err = e as ApiError
      // No answer (offline, timeout, server fault): the order may exist. Ask by key — the same
      // key never creates a second order — instead of sending the shopper back to re-submit.
      if (!(e instanceof ApiError) || err.code === 'NETWORK' || err.status >= 500 || err.status === 429 || err.code === 'IN_PROGRESS' || err.code === 'IDEMPOTENCY_MISMATCH') {
        setError('Mất kết nối khi đặt hàng. Đang kiểm tra lại đơn của bạn…')
        try {
          const found = attempt && await api<{ order_id: string | null; code: string | null }>(
            `/orders/by-request/${encodeURIComponent(attempt.key)}`,
          )
          if (found?.order_id) {
            await storage.del(storageKey)
            setPending(null)
            setPlaced({ id: found.order_id, code: found.code })
            await reload().catch(() => undefined)
            return
          }
          setError('Chưa xác nhận được đơn. Kiểm tra mạng rồi bấm "Kiểm tra / gửi lại đơn trước" để tránh tạo đơn trùng.')
        } catch {
          setError('Chưa xác nhận được đơn. Kiểm tra mạng rồi bấm "Kiểm tra / gửi lại đơn trước" để tránh tạo đơn trùng.')
        }
        return
      }
      if (![401, 403].includes(err.status)) {
        await storage.del(storageKey)
        setPending(null)
      }
      if (err.code === 'PRICE_CHANGED') {
        setError('Giá, tồn kho hoặc khuyến mãi vừa thay đổi. Xem lại tổng tiền mới rồi xác nhận lần nữa.')
        setPromo(null)
        setPromoInput('')
        // The shopper re-confirms against the fresh quote, so this is a new request,
        // not a retry of the rejected one.
      } else if (err.code === 'PROMOTION_EXPIRED') {
        setPromoError(err.message)
        setPromo(null)
        setPromoInput('')
        setError(null)
      } else if (err.code === 'OUT_OF_STOCK') {
        setError(`${err.message} Xem lại số lượng trong giỏ rồi đặt lại.`)
      } else {
        setError(err.message)
      }
      // Whatever the cause, the old quote no longer describes the cart: refetch it so the
      // button has a fresh total to submit instead of staying locked on an empty quote.
      resetQuote()
      reloadQuote()
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  if (placed) {
    return (
      <Scroll>
        <Text style={s.h1}>Đặt hàng thành công</Text>
        <Text style={s.body}>
          {placed.code ? `Mã đơn ${placed.code}. ` : ''}Tồn kho đã được giữ chỗ theo lô hiển thị.
        </Text>
        <OrderPaymentInstructions orderId={placed.id} />
        {/* Replace, don't push: a finished checkout must never sit under a Back press — that
            would re-mount the form and could mint a second order. */}
        <Button
          label="Theo dõi đơn này"
          variant="secondary"
          onPress={() => nav.replace({ name: 'order', id: placed.id })}
        />
        <Button label="Về trang đơn hàng" variant="ghost" onPress={() => nav.replace({ name: 'orders' })} />
      </Scroll>
    )
  }

  if (pending) return (
    <Scroll>
      <Text style={s.h1}>Đơn hàng chưa xác nhận</Text>
      <Text style={s.body}>Kiểm tra hoặc gửi lại đúng yêu cầu trước đó để tránh trùng đơn.</Text>
      {error && <ErrorText message={error} />}
      <Button label="Kiểm tra / gửi lại đơn trước" disabled={busy || !ready} onPress={() => void placeOrder()} />
    </Scroll>
  )

  return (
    <Scroll>
      <Text style={s.h1}>Thanh toán</Text>
      <ErrorText message={error ?? quoteError} />

      <SectionLabel>Địa chỉ giao hàng</SectionLabel>
      {(addresses ?? []).map((a) => (
        <Pressable key={a.id} onPress={() => void chooseAddress(a.id)}>
          <Card style={selected === a.id ? s.selected : undefined}>
            <View style={s.between}>
              <Text style={s.cardTitle}>
                {a.recipient_name} · {a.phone}
              </Text>
              <View style={{ flexDirection: 'row', gap: 4 }}>
                {a.is_default && <Badge label="Mặc định" tone="muted" />}
                {a.needs_confirmation && <Badge label="Cần chọn lại xã/phường" tone="warn" />}
                {a.in_service_area === false && <Badge label="Ngoài vùng giao" tone="danger" />}
              </View>
            </View>
            <Text style={s.muted}>{[a.street_detail, a.ward_name ?? a.ward, a.province].filter(Boolean).join(', ')}</Text>
          </Card>
        </Pressable>
      ))}
      {(addresses?.length ?? 0) === 0 && (
        <Card>
          <Text style={s.cardTitle}>Thêm địa chỉ giao hàng</Text>
          <Text style={s.muted}>Tỉnh Hưng Yên — chỉ cần chọn xã/phường và ghi số nhà.</Text>
          <Field
            label="Người nhận"
            value={form.recipient_name}
            onChangeText={(v) => setForm({ ...form, recipient_name: v })}
            placeholder={me?.name ?? ''}
          />
          <Field
            label="Điện thoại"
            value={form.phone}
            onChangeText={(v) => setForm({ ...form, phone: v })}
            keyboardType="phone-pad"
            placeholder={me?.phone ?? ''}
          />
          <WardPicker value={form.ward_code} onChange={(code) => setForm({ ...form, ward_code: code })} />
          <Field
            label="Số nhà, đường, thôn/tổ dân phố"
            value={form.street_detail}
            onChangeText={(v) => setForm({ ...form, street_detail: v })}
          />
          <Button icon="checkmark-circle-outline" label="Lưu địa chỉ" onPress={() => void createAddress()} busy={busy} />
        </Card>
      )}

      <SectionLabel>Kiện hàng theo lô</SectionLabel>
      {(quote?.lines ?? []).map((l, i) => (
        <Card key={i}>
          <Text style={s.cardTitle}>
            {l.product_name} · {qty(l.quantity)} {l.unit}
          </Text>
          {l.allocations.map((a, j) => (
            <Text key={j} style={s.muted}>
              Lô {a.batch_code} — {qty(a.qty)} {l.unit} · HSD {dateVN(a.expiry_date)}
              {a.discount_vnd > 0 ? ` · giảm ${vnd(a.discount_vnd)} (cận hạn ${a.discount_percent}%)` : ''}
            </Text>
          ))}
        </Card>
      ))}

      <SectionLabel>Voucher AgriMarket</SectionLabel>
      <Card>
        <View style={s.between}>
          <Text style={s.cardTitle}>{quote?.promotion ? `Đang dùng ${quote.promotion.code}` : 'Chưa áp mã'}</Text>
          {quote?.promotion ? (
            <Button icon="close-circle-outline" label="Gỡ mã" variant="ghost" onPress={removeVoucher} disabled={busy} />
          ) : (
            <Button icon="ticket-outline" label="Chọn voucher" variant="secondary" onPress={() => setSheetOpen(true)} />
          )}
        </View>
        {(promoError ?? quote?.promotion_error?.reason) && (
          <Text style={s.promoError}>{promoError ?? quote?.promotion_error?.reason}</Text>
        )}
        {!quote?.promotion && !quotePending && (
          <Text style={s.muted}>Chọn mã đã lưu, ưu đãi đang chạy hoặc nhập mã của bạn.</Text>
        )}
      </Card>
      <VoucherSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        subtotal={quote?.subtotal_vnd ?? 0}
        vouchers={availableVouchers}
        current={quote?.promotion?.code ?? null}
        busy={busy}
        onApply={applyVoucher}
        onRemove={removeVoucher}
      />

      <SectionLabel>Ghi chú cho người bán</SectionLabel>
      <Card>
        <Field
          label="Ghi chú"
          value={note}
          onChangeText={setNote}
          placeholder="Ví dụ: giao ngoài giờ hành chính"
          maxLength={500}
        />
      </Card>

      <SectionLabel>Phương thức thanh toán</SectionLabel>
      {([
        ['COD', 'Thanh toán khi nhận hàng (COD)'],
        ['BANK_TRANSFER', bankReady ? 'Chuyển khoản — Admin xác nhận thủ công' : 'Chuyển khoản — hiện chưa khả dụng'],
      ] as const).map(([value, label]) => {
        const enabled = value === 'COD' || bankReady
        return (
        <Pressable key={value} disabled={!enabled} onPress={() => setPayment(value)} accessibilityState={{ disabled: !enabled, selected: method === value }}>
          <Card style={[method === value ? s.selected : undefined, !enabled && { opacity: 0.5 }]}>
            <Text style={s.body}>{label}</Text>
          </Card>
        </Pressable>
        )
      })}

      {quotePending && (
        <Card>
          <Text style={s.cardTitle}>Đang tính lại giá…</Text>
          <Text style={s.muted}>Báo giá mới theo địa chỉ và voucher bạn vừa chọn.</Text>
        </Card>
      )}
      {quote && (
        <Card>
          <Row label="Tiền hàng theo giá niêm yết" value={vnd(quote.gross_subtotal_vnd)} />
          {quote.batch_discount_vnd > 0 && <Row label="Giảm giá theo lô" value={`−${vnd(quote.batch_discount_vnd)}`} />}
          <Row label="Tiền hàng sau giảm lô" value={vnd(quote.subtotal_vnd)} />
          {quote.promotion_discount_vnd > 0 && <Row label="Khuyến mãi" value={`−${vnd(quote.promotion_discount_vnd)}`} />}
          <Row label={quote.ship_fee_final ? 'Phí giao' : 'Phí giao (tạm tính)'} value={quote.ship_fee_vnd === 0 ? 'Miễn phí' : vnd(quote.ship_fee_vnd)} />
          <Divider />
          <View style={s.between}>
            <Text style={s.cardTitle}>Tổng</Text>
            <Text style={s.price}>{vnd(quote.total_vnd)}</Text>
          </View>
          {quote.ship_fee_vnd > 0 && quote.subtotal_vnd < FREE_SHIPPING_FROM_VND && (
            <Text style={s.muted}>
              Thêm {vnd(FREE_SHIPPING_FROM_VND - quote.subtotal_vnd)} để được miễn phí giao hàng.
            </Text>
          )}
        </Card>
      )}
      {!quote && !quotePending && quoteError && (
        <Card>
          <Text style={s.cardTitle}>Chưa tính lại được giá</Text>
          <Text style={s.muted}>{quoteError}</Text>
          <Button icon="refresh-outline" label="Thử lại" variant="secondary" onPress={reloadQuote} />
        </Card>
      )}

      {quote && quote.address_status !== 'OK' && (
        <Text style={s.muted}>
          {quote.address_status === 'OUTSIDE_SERVICE_AREA'
            ? 'AgriMarket chỉ giao trong tỉnh Hưng Yên. Chọn xã/phường khác để tiếp tục.'
            : 'Chọn địa chỉ giao hàng trong tỉnh Hưng Yên để chốt phí giao.'}
        </Text>
      )}
      <Button
        label={quotePending ? 'Đang tính lại giá…' : 'Xác nhận đặt hàng'}
        onPress={() => void placeOrder()}
        busy={busy}
        disabled={!ready || !selected || !quote || quotePending || quote.address_status !== 'OK'}
      />
    </Scroll>
  )
}

const ORDER_TABS: Array<{ v: string; label: string }> = [
  { v: '', label: 'Tất cả' },
  { v: 'PENDING', label: 'Chờ xác nhận' },
  { v: 'SHIPPING', label: 'Đang giao' },
  { v: 'DELIVERED', label: 'Đã giao' },
]

function OrdersScreen({ nav }: { nav: Nav }) {
  const [status, setStatus] = useState('')
  const [range, setRange] = useState({ from: '', to: '' })
  const [applied, setApplied] = useState({ from: '', to: '' })
  const qs = new URLSearchParams()
  if (status) qs.set('status', status)
  if (applied.from) qs.set('from', applied.from)
  if (applied.to) qs.set('to', applied.to)
  const { data, error, reload } = useFetch<{ data: OrderSummary[]; total: number }>(
    () => api<{ data: OrderSummary[]; total: number }>(`/me/orders${qs.size ? `?${qs}` : ''}`),
    [status, applied.from, applied.to],
  )
  // The API takes ISO dates only; half-typed input is held back instead of filtered wrongly.
  const valid = (v: string) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v)
  return (
    <Scroll reload={reload}>
      <Text style={s.h1}>Đơn hàng</Text>
      <Text style={s.muted}>{data?.total ?? 0} đơn · lọc theo trạng thái hoặc khoảng ngày đặt.</Text>
      <RecallAlerts nav={nav} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabs} contentContainerStyle={s.tabsRow}>
        {ORDER_TABS.map((t) => (
          <Pressable key={t.v} onPress={() => setStatus(t.v)} style={[s.tab, status === t.v && s.tabOn]}>
            <Text style={[s.tabText, status === t.v && s.tabTextOn]}>{t.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={s.form}>
        <Field
          label="Từ ngày (YYYY-MM-DD)"
          value={range.from}
          onChangeText={(v) => setRange({ ...range, from: v.trim() })}
          placeholder="2026-01-31"
        />
        <Field
          label="Đến ngày (YYYY-MM-DD)"
          value={range.to}
          onChangeText={(v) => setRange({ ...range, to: v.trim() })}
          placeholder="2026-12-31"
        />
        {(!valid(range.from) || !valid(range.to)) && <Text style={s.muted}>Ngày cần đúng dạng YYYY-MM-DD.</Text>}
        <View style={s.actions}>
          <Button
            label="Lọc theo ngày"
            variant="secondary"
            disabled={!valid(range.from) || !valid(range.to)}
            onPress={() => setApplied({ from: range.from, to: range.to })}
          />
          {!!(applied.from || applied.to) && (
            <Button
              label="Xóa lọc ngày"
              variant="ghost"
              onPress={() => {
                setRange({ from: '', to: '' })
                setApplied({ from: '', to: '' })
              }}
            />
          )}
        </View>
      </View>
      <ErrorText message={error} />
      {data?.data.length === 0 && <EmptyState icon="receipt-outline" title="Chưa có đơn nào." hint="Đơn mới sẽ xuất hiện ở đây." />}
      {(data?.data ?? []).map((o) => (
        <Pressable key={o.id} onPress={() => nav.push({ name: 'order', id: o.id })}>
          <Card>
            <View style={s.between}>
              <Text style={s.cardTitle}>{o.code}</Text>
              <Badge label={ORDER_STATUS[o.status] ?? o.status} />
            </View>
            <Text style={s.muted}>
              {dateVN(o.placed_at)} · {o.line_count} sản phẩm
            </Text>
            <Divider />
            <Text style={s.price}>{vnd(o.total_vnd)}</Text>
          </Card>
        </Pressable>
      ))}
    </Scroll>
  )
}

const COMPLAINT_TYPES = [
  { value: 'QUALITY', label: 'Chất lượng' },
  { value: 'DAMAGED', label: 'Hư hỏng' },
  { value: 'WRONG_ITEM', label: 'Sai hàng' },
  { value: 'SUSPECTED_FAKE', label: 'Nghi hàng giả' },
  { value: 'OTHER', label: 'Khác' },
]

function OrderScreen({ nav, id }: { nav: Nav; id: string }) {
  const { data: o, error, reload } = useFetch<OrderDetail>(() => api<OrderDetail>(`/me/orders/${id}`), [id])
  const confirm = useConfirm()
  const { reload: cartReload } = useCart()
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  // The complaint form opens on the line the shopper picked; nothing is sent until they describe it.
  const [reporting, setReporting] = useState<{ lineId: string; allocationId: string | null } | null>(null)
  const [complaintType, setComplaintType] = useState('QUALITY')
  const [complaintText, setComplaintText] = useState('')
  if (!o) {
    return (
      <Scroll>
        {error ? <ErrorText message={error} /> : <Text style={s.muted}>Đang tải…</Text>}
      </Scroll>
    )
  }

  const cancellable = ['PENDING', 'CONFIRMED', 'PREPARING'].includes(o.status)
  const reviewable = ['DELIVERED', 'COMPLETED'].includes(o.status)
  const amounts = orderAmounts(o)
  const complaintOptionsFor = (lineId: string) => (o.complaint_options ?? []).filter((x) => x.order_line_id === lineId)
  const paid = o.payment?.paid_vnd ?? 0
  const due = codDue({
    payment_method: o.payment_method,
    status: o.status,
    total_vnd: o.total_vnd,
    paid_vnd: paid,
  })
  const canReorder = ['DELIVERED', 'COMPLETED', 'CANCELLED'].includes(o.status)

  /** Reorder prices the *current* catalogue and stock, never the historical snapshot. */
  async function reorder() {
    setBusy(true)
    setActionError(null)
    try {
      const res = await api<{
        items: Array<{ product_id: string; quantity: number }>
        skipped: Array<{ product_name: string; unavailable_reason: string | null }>
      }>(`/me/orders/${id}/reorder`)
      for (const i of res.items) await api(`/me/cart/items/${i.product_id}`, { method: 'PUT', body: { quantity: i.quantity } })
      await cartReload()
      if (res.items.length === 0) {
        setActionError('Không còn sản phẩm nào trong đơn này có thể mua lại.')
        return
      }
      if (res.skipped.length > 0) {
        setActionError(`Đã bỏ qua: ${res.skipped.map((s) => `${s.product_name} (${s.unavailable_reason ?? 'không khả dụng'})`).join('; ')}`)
      }
      nav.push({ name: 'checkout' })
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : 'Không mua lại được đơn này.')
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    const ok = await confirm({
      title: 'Hủy đơn hàng này?',
      message: 'Đơn sẽ bị hủy và không thể khôi phục.',
      confirmLabel: 'Hủy đơn',
      cancelLabel: 'Giữ đơn',
      destructive: true,
    })
    if (!ok) return
    setBusy(true)
    setActionError(null)
    try {
      await api(`/me/orders/${id}/cancel`, { method: 'POST', body: { reason: 'Khách hủy trên ứng dụng' } })
      reload()
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : 'Không hủy được đơn.')
    } finally {
      setBusy(false)
    }
  }

  async function report() {
    if (!reporting) return
    setBusy(true)
    setActionError(null)
    try {
      await api('/me/complaints', {
        method: 'POST',
        body: {
          allocation_id: reporting.allocationId,
          type: complaintType,
          description: complaintText,
        },
      })
      setReporting(null)
      setComplaintText('')
      nav.push({ name: 'complaints' })
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : 'Không gửi được khiếu nại.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Scroll reload={reload}>
      <Text style={s.kicker}>{dateVN(o.placed_at)}</Text>
      <Text style={s.h1}>Đơn {o.code}</Text>
      <View style={s.wrap}>
        <Badge label={ORDER_STATUS[o.status] ?? o.status} />
        <Badge label={PAYMENT_STATUS[o.payment_status] ?? o.payment_status} tone={o.payment_status === 'PAID' ? 'leaf' : 'warn'} />
      </View>
      <Card>
        <Text style={s.cardTitle}>Theo dõi đơn</Text>
        {['PENDING', 'CONFIRMED', 'PREPARING', 'SHIPPING', 'DELIVERED'].map((step, i, all) => {
          // Cancelled orders freeze the tracker at whatever had already happened.
          const reached = ['CANCELLED', 'DELIVERY_FAILED'].includes(o.status)
            ? false
            : all.indexOf(o.status === 'COMPLETED' ? 'DELIVERED' : o.status) >= i
          const last = i === all.length - 1
          return (
            <View key={step} style={s.timelineRow}>
              <View style={{ alignItems: 'center' }}>
                <View style={reached ? s.stepDotOn : s.stepDot} />
                {!last && <View style={reached ? s.stepLineOn : s.stepLine} />}
              </View>
              <Text style={[s.timelineBody, reached ? s.stepLabelOn : s.muted]}>
                {ORDER_STATUS[step]}
                {o.status === step ? ' · hiện tại' : ''}
              </Text>
            </View>
          )
        })}
      </Card>
      {o.needs_reallocation && <Badge label="Đơn đang chờ đổi lô" tone="warn" />}
      {!o.needs_reallocation && o.batch_changed_at && o.status !== 'CANCELLED' && (
        <Text style={s.muted}>Đơn đã được cập nhật lô giao ngày {dateVN(o.batch_changed_at)}.</Text>
      )}
      {!!o.recalled_batches?.length && (
        <View style={s.alert}>
          <Text style={s.alertTitle}>Lô đã giao thuộc diện thu hồi</Text>
          <Text style={s.body}>{o.recalled_batches.join(', ')}. Ngừng sử dụng và liên hệ hỗ trợ.</Text>
        </View>
      )}

      <SectionLabel>Sản phẩm</SectionLabel>
      {o.lines.map((l) => (
        <Card key={l.id}>
          <Text style={s.cardTitle}>
            {l.product_name} · {qty(l.quantity)} {l.unit}
          </Text>
          <Text style={s.price}>{vnd(orderLineTotals(l).net_vnd)}</Text>
          {orderLineTotals(l).lot_vnd > 0 && (
            <Text style={s.muted}>
              Giá niêm yết {vnd(orderLineTotals(l).gross_vnd)} · giảm giá theo lô {vnd(orderLineTotals(l).lot_vnd)}
            </Text>
          )}
          {l.allocations.map((a, i) => (
            <Text key={i} style={s.muted}>
              Lô {a.batch_code} · giữ {qty(a.reserved_qty)} · đã xuất {qty(a.shipped_qty)}
            </Text>
          ))}
          {reviewable && l.review && (
            <Text style={s.muted}>
              Đã đánh giá {l.review.rating}★{l.review.status !== 'VISIBLE' ? ` · ${REVIEW_STATUS[l.review.status] ?? l.review.status}` : ''}
            </Text>
          )}
          {reviewable && !l.review && (
            <Button
              label="Đánh giá sản phẩm"
              variant="secondary"
              onPress={() => nav.push({ name: 'review', orderLineId: l.id, productName: l.product_name })}
            />
          )}
          {reviewable && (
            <Button
              label={reporting?.lineId === l.id ? 'Đóng biểu mẫu' : 'Báo cáo vấn đề'}
              variant="ghost"
              onPress={() =>
                setReporting(reporting?.lineId === l.id ? null : {
                  lineId: l.id,
                  allocationId: complaintOptionsFor(l.id).length === 1 ? complaintOptionsFor(l.id)[0].allocation_id : null,
                })
              }
            />
          )}
          {reporting?.lineId === l.id && (
            <View style={s.form}>
              {complaintOptionsFor(l.id).length === 0 && (
                <Text style={s.muted}>Chưa có lô đã xuất để khiếu nại.</Text>
              )}
              {complaintOptionsFor(l.id).length > 1 && (
                <Choice
                  label="Lô hàng"
                  value={reporting.allocationId ?? ''}
                  options={complaintOptionsFor(l.id).map((x) => ({
                    value: x.allocation_id,
                    label: `Lô ${x.batch_code} · đã xuất ${qty(x.shipped_qty)} ${l.unit}`,
                  }))}
                  onChange={(v) => setReporting({ lineId: l.id, allocationId: v })}
                />
              )}
              <Choice label="Loại vấn đề" value={complaintType} options={COMPLAINT_TYPES} onChange={setComplaintType} />
              <Field label="Mô tả" value={complaintText} onChangeText={setComplaintText} placeholder="Tối thiểu 10 ký tự" />
              <Button
                label="Gửi khiếu nại"
                busy={busy}
                disabled={complaintText.trim().length < 10 || !reporting.allocationId}
                onPress={() => void report()}
              />
            </View>
          )}
        </Card>
      ))}

      <SectionLabel>Giao tới</SectionLabel>
      <Card>
        <Text style={s.cardTitle}>
          {o.address_snapshot?.recipient_name} · {o.address_snapshot?.phone}
        </Text>
        <Text style={s.muted}>{o.address_snapshot?.full_address ?? o.address_snapshot?.street_detail}</Text>
        {o.address_snapshot?.note ? <Text style={s.muted}>Ghi chú cho người bán: {o.address_snapshot.note}</Text> : null}
      </Card>

      <Card>
        <Row label="Tiền hàng niêm yết" value={vnd(amounts.gross_vnd)} />
        {amounts.lot_vnd > 0 && <Row label="Giảm giá theo lô" value={`−${vnd(amounts.lot_vnd)}`} />}
        <Row label="Tiền hàng sau giảm lô" value={vnd(amounts.subtotal_vnd)} />
        {amounts.voucher_vnd > 0 && (
          <Row
            label={o.promotion_snapshot?.code ? `Voucher ${o.promotion_snapshot.code}` : 'Voucher'}
            value={`−${vnd(amounts.voucher_vnd)}`}
          />
        )}
        <Row label="Phí giao hàng" value={o.ship_fee_vnd ? vnd(o.ship_fee_vnd) : 'Miễn phí'} />
        <Divider />
        <View style={s.between}>
          <Text style={s.cardTitle}>Tổng cộng</Text>
          <Text style={s.price}>{vnd(o.total_vnd)}</Text>
        </View>
        <Divider />
        <Row label="Thanh toán" value={PAYMENT_METHOD[o.payment_method] ?? o.payment_method} />
        <Row label="Trạng thái thanh toán" value={PAYMENT_STATUS[o.payment_status] ?? o.payment_status} />
        {paid > 0 && <Row label="Đã thanh toán" value={vnd(paid)} />}
        {due > 0 && <Row label="Còn phải trả khi nhận hàng" value={vnd(due)} />}
      </Card>
      {o.payment_method === 'BANK_TRANSFER' && o.payment_status === 'UNPAID' && !['CANCELLED', 'DELIVERY_FAILED'].includes(o.status) && (
        <Text style={s.muted}>
          Đơn chuyển khoản được xác nhận thủ công. Ghi mã đơn {o.code} trong nội dung chuyển khoản.
        </Text>
      )}
      <PaymentInstructionsCard instructions={o.payment_instructions} />
      {!!o.refunds?.length && (
        <Card>
          <Text style={s.cardTitle}>Hoàn tiền</Text>
          {o.refunds.map((r, i) => (
            <Row
              key={i}
              label={r.reason || 'Yêu cầu hoàn tiền'}
              value={`${vnd(r.amount_vnd)} · ${REFUND_STATUS[r.status] ?? r.status}`}
            />
          ))}
        </Card>
      )}
      <RefundAccountCard order={o} onSaved={reload} />
      {o.shipment && (
        <Card>
          <Text style={s.cardTitle}>Vận chuyển</Text>
          <Row label="Đơn vị" value={o.shipment.carrier} />
          <Row label="Mã vận đơn" value={o.shipment.tracking_code} />
          <Row label="Đã gửi" value={dateVN(o.shipment.shipped_at)} />
          <Row label="Đã giao" value={dateVN(o.shipment.delivered_at)} />
        </Card>
      )}
      {!!o.cancel_reason && <Text style={s.muted}>Lý do hủy: {o.cancel_reason}</Text>}
      {cancellable && <Button label="Hủy đơn" variant="secondary" busy={busy} onPress={() => void cancel()} />}
      {canReorder && <Button icon="repeat-outline" label="Mua lại (giá hiện tại)" variant="secondary" busy={busy} onPress={() => void reorder()} />}
      <ErrorText message={actionError} />
    </Scroll>
  )
}

function TraceComplaintScreen({ nav, route }: { nav: Nav; route: Extract<Route, { name: 'traceComplaint' }> }) {
  const { user } = useAuth()
  const [type, setType] = useState('QUALITY')
  const [description, setDescription] = useState('')
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!user) return <AccountScreen nav={nav} />

  async function pickPhoto() {
    setError(null)
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 })
      const selected = result.assets?.[0]
      if (!selected) return
      if (selected.fileSize && selected.fileSize > 8 * 1024 * 1024) {
        setError('Ảnh đính kèm tối đa 8 MB.')
        return
      }
      setPhoto(selected)
    } catch {
      setError('Không mở được thư viện ảnh.')
    }
  }

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      const files: Array<{ url: string }> = []
      if (photo) {
        const form = new FormData()
        if (photo.file) form.append('file', photo.file)
        else form.append('file', { uri: photo.uri, name: photo.fileName ?? 'anh-khieu-nai.jpg', type: photo.mimeType ?? 'image/jpeg' } as unknown as Blob)
        files.push(await api<{ url: string }>('/uploads', { method: 'POST', body: form }))
      }
      await api('/me/complaints', { method: 'POST', body: { batch_id: route.batchId, type, description: description.trim(), files } })
      nav.replace({ name: 'complaints' })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không gửi được khiếu nại.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Scroll>
      <Text style={s.h1}>Báo cáo vấn đề</Text>
      <Text style={s.muted}>{route.productName} · Lô {route.batchCode}</Text>
      <Choice label="Loại vấn đề" value={type} options={COMPLAINT_TYPES} onChange={setType} />
      <Field label="Mô tả" value={description} onChangeText={setDescription} placeholder="Tối thiểu 10 ký tự" maxLength={2000} />
      <Button label={photo ? 'Đổi ảnh đính kèm' : 'Đính kèm ảnh JPG hoặc PNG'} variant="secondary" onPress={() => void pickPhoto()} disabled={busy} />
      {photo && <Button label="Bỏ ảnh" variant="ghost" onPress={() => setPhoto(null)} disabled={busy} />}
      <ErrorText message={error} />
      <Button label="Gửi khiếu nại" onPress={() => void submit()} disabled={description.trim().length < 10} busy={busy} />
    </Scroll>
  )
}

export function TraceScreen({ nav, token, scanned }: { nav: Nav; token: string; scanned?: boolean }) {
  // The QR scan POST already counted this view; the dossier GET must not count it again.
  const { data, error, reload } = useFetch<TracePayload>(
    () => api<TracePayload>(`/t/${encodeURIComponent(token)}${scanned ? '?count=0' : ''}`),
    [token, scanned],
  )

  if (!data) {
    return (
      <Scroll>
        {error ? <ErrorText message={error} /> : <Text style={s.muted}>Đang tải…</Text>}
      </Scroll>
    )
  }

  const recalled = data.alert?.level === 'RECALL'
  const openComplaint = () => nav.push({
    name: 'traceComplaint', batchId: data.batch.id, batchCode: data.batch.code, productName: data.product.name,
  })

  return (
    <Scroll reload={reload}>
      {data.alert && (
        <View style={s.alert}>
          <Text style={s.alertTitle}>{data.alert.title}</Text>
          <Text style={s.body}>{data.alert.message}</Text>
          {data.alert.reason && <Text style={s.body}>{data.alert.reason}</Text>}
          {recalled && <Button label="Gửi khiếu nại về lô này" variant="secondary" onPress={openComplaint} />}
        </View>
      )}
      {data.qr_status !== 'ACTIVE' && <Badge label={data.qr_status === 'REPLACED' ? 'Tem đã được thay thế' : 'Tem đã bị vô hiệu hóa'} tone="warn" />}
      {data.batch.is_demo && data.alert?.level !== 'DEMO' && <Badge label="Dữ liệu mẫu" tone="warn" />}

      <Text style={s.kicker}>Hồ sơ truy xuất nguồn gốc</Text>
      <Text style={s.h1}>{data.product.name}</Text>
      <Text style={s.muted}>
        Lô {data.batch.code} · SKU {data.product.sku}
      </Text>
      <View style={s.wrap}>
        <Badge
          label={data.batch.is_expired ? 'Đã hết hạn sử dụng' : 'Trong hạn sử dụng'}
          tone={data.batch.is_expired ? 'danger' : data.alert ? 'muted' : 'leaf'}
        />
        <Badge label={`Kiểm nghiệm: ${data.batch.quality_status === 'PASS' ? 'Đạt' : data.batch.quality_status}`} tone="muted" />
      </View>

      {/*
        Same public API document as the website's "Tải phiếu PDF": /t/:token/pdf. The OS viewer
        (or share sheet) fetches the URL itself, so no PDF library and no in-memory copy.
      */}
      <View style={s.wrap}>
        <Button icon="document-text-outline" label="Mở phiếu PDF" variant="secondary" onPress={() => void openPdf(false, token)} />
        <Button icon="share-outline" label="Chia sẻ phiếu PDF" variant="secondary" onPress={() => void openPdf(true, token)} />
      </View>

      <View style={s.kpiRow}>
        <KpiTile label="Nhật ký" value={qty(data.timeline.length)} hint="bước canh tác" />
        <KpiTile label="Kiểm nghiệm" value={qty(data.lab_tests.length)} hint="phiếu công khai" />
        <KpiTile label="Chứng nhận" value={qty(data.certificates.length)} hint="còn hiệu lực" />
      </View>

      <SectionLabel>Thông tin lô</SectionLabel>
      <Card>
        <Row label="Ngày thu hoạch" value={dateVN(data.batch.harvest_date)} />
        <Divider />
        <Row label="Ngày đóng gói" value={dateVN(data.batch.pack_date)} />
        <Divider />
        <Row label="Hạn sử dụng" value={dateVN(data.batch.expiry_date)} />
        <Divider />
        <Row label="Bảo quản" value={data.batch.storage_condition ?? '—'} />
        <Divider />
        <Row label="Kết quả kiểm nghiệm" value={data.batch.quality_status === 'PASS' ? 'Đạt' : data.batch.quality_status} />
      </Card>

      <SectionLabel>Nông trại</SectionLabel>
      <Card>
        <Row label="Tên" value={data.farm?.name ?? '—'} />
        <Divider />
        <Row label="Tỉnh/Thành" value={data.farm?.province ?? '—'} />
        <Divider />
        <Row label="Nhà cung cấp" value={data.supplier?.name ?? '—'} />
      </Card>

      <SectionLabel>Mùa vụ</SectionLabel>
      <Card>
        <Row label="Mã mùa vụ" value={data.season?.code ?? '—'} />
        <Divider />
        <Row label="Giống" value={data.season?.variety ?? '—'} />
        <Divider />
        <Row label="Gieo trồng" value={dateVN(data.season?.sown_at)} />
        <Divider />
        <Row label="Dự kiến thu hoạch" value={dateVN(data.season?.expected_harvest_at)} />
        <Divider />
        <Row label="Diện tích" value={data.season?.area_ha != null ? `${data.season.area_ha} ha` : '—'} />
      </Card>

      <SectionLabel>Nhật ký canh tác ({data.timeline.length})</SectionLabel>
      {data.timeline.length === 0 && <EmptyState title="Chưa có nhật ký canh tác." />}
      {data.timeline.map((t, i) => (
        <Card key={i}>
          <View style={s.timelineRow}>
            <View style={s.timelineMark} />
            <View style={s.timelineBody}>
              <Text style={s.cardTitle}>{labelActivity(t.activity)}</Text>
              <Text style={s.muted}>{dateVN(t.activity_at)}</Text>
              {t.pesticide_name ? <Text style={s.body}>Thuốc BVTV: {t.pesticide_name}</Text> : null}
              {t.materials ? <Text style={s.muted}>Vật tư: {t.materials}</Text> : null}
              {t.isolation_days != null && <Text style={s.muted}>Cách ly {t.isolation_days} ngày trước thu hoạch</Text>}
              {t.note ? <Text style={s.muted}>{t.note}</Text> : null}
            </View>
          </View>
        </Card>
      ))}

      <SectionLabel>Phiếu kiểm nghiệm ({data.lab_tests.length})</SectionLabel>
      {data.pending_lab_result && (
        <View style={s.alert}>
          <Text style={s.alertTitle}>Có kết quả kiểm nghiệm mới đang chờ xử lý</Text>
          <Text style={s.body}>
            Phòng {data.pending_lab_result.laboratory ?? 'kiểm nghiệm'} ghi nhận kết quả{' '}
            {data.pending_lab_result.overall_result === 'PASS' ? 'đạt' : 'không đạt'} ngày{' '}
            {dateVN(data.pending_lab_result.resulted_at ?? data.pending_lab_result.sampled_at)}. Kết quả này chưa được xác nhận nên chưa thay thế kết quả đang có hiệu lực.
          </Text>
        </View>
      )}
      {data.lab_tests.length === 0 && <EmptyState title="Chưa có phiếu kiểm nghiệm." />}
      {data.lab_tests.map((t) => (
        <Card key={t.id}>
          <View style={s.between}>
            <Text style={s.cardTitle}>{t.laboratory ?? 'Phòng kiểm nghiệm'}</Text>
            <Badge label={t.overall_result} tone={t.overall_result === 'PASS' && !data.alert ? 'leaf' : 'warn'} />
          </View>
          <Text style={s.muted}>Lấy mẫu {dateVN(t.sampled_at)}</Text>
          {t.superseded && <Badge label="Lịch sử · đã thay thế" tone="muted" />}
          {t.is_demo && <Badge label="Dữ liệu mẫu" tone="warn" />}
          {t.notes ? <Text style={s.muted}>{t.notes}</Text> : null}
        </Card>
      ))}

      {data.certificates.length > 0 && (
        <>
          <SectionLabel>Chứng nhận ({data.certificates.length})</SectionLabel>
          {data.certificates.map((c) => (
            <Card key={c.number}>
              <Text style={s.cardTitle}>{c.type}</Text>
              <Text style={s.muted}>
                {c.number} · {c.issuer ?? '—'}
              </Text>
              <Text style={s.muted}>
                Hiệu lực {dateVN(c.valid_from)} → {c.valid_until ? dateVN(c.valid_until) : 'không thời hạn'}
              </Text>
              {c.scope ? <Text style={s.muted}>Phạm vi: {c.scope}</Text> : null}
            </Card>
          ))}
        </>
      )}

      <SectionLabel>Có vấn đề với lô này?</SectionLabel>
      <Card>
        <Text style={s.muted}>
          Khiếu nại sẽ được gắn trực tiếp với lô {data.batch.code} để bộ phận hỗ trợ kiểm tra đúng hồ sơ.
        </Text>
        <Button label="Báo cáo vấn đề" variant="secondary" onPress={openComplaint} />
      </Card>
    </Scroll>
  )
}

const ACT = {
  TILLING: 'Làm đất',
  SOWING: 'Gieo trồng',
  FERTILIZING: 'Bón phân',
  PESTICIDE: 'Phun thuốc BVTV',
  IRRIGATION: 'Tưới nước',
  PRUNING: 'Tỉa cành',
  HARVEST: 'Thu hoạch',
  OTHER: 'Khác',
} as const

const labelActivity = (a: string) => (ACT as Record<string, string>)[a] ?? a

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.between}>
      <Text style={s.muted}>{label}</Text>
      <Text style={[s.body, { flexShrink: 1, textAlign: 'right' }]}>{value}</Text>
    </View>
  )
}

function Scroll({
  children,
  reload,
}: {
  children: React.ReactNode
  reload?: () => void
}) {
  // `reload` merely bumps a fetch counter, so the spinner needs its own frame to show.
  const [spinning, setSpinning] = useState(false)
  return (
    <ScrollView
      style={s.scroll}
      contentContainerStyle={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md }}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        reload ? (
          <RefreshControl
            refreshing={spinning}
            onRefresh={() => {
              setSpinning(true)
              reload()
              setTimeout(() => setSpinning(false), 400)
            }}
            tintColor={theme.leaf}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  )
}

const s = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: theme.canvas },
  heroImage: { width: '100%', height: 200, borderRadius: radius.lg, backgroundColor: theme.ivory },
  priceUnit: { fontSize: 12, fontWeight: '400', fontFamily: font[400], color: theme.muted },
  outOfStock: { fontSize: 13, color: theme.danger, fontFamily: font[400] },
  kicker: { fontSize: 11, letterSpacing: 1.1, textTransform: 'uppercase', color: theme.clay, fontWeight: '600', fontFamily: font[600] },
  h1: { fontSize: 22, fontWeight: '700', fontFamily: font[700], color: theme.text },
  cardTitle: { fontSize: 15, fontWeight: '600', fontFamily: font[600], color: theme.text },
  body: { fontSize: 14, color: theme.text, lineHeight: 20, fontFamily: font[400] },
  muted: { fontSize: 13, color: theme.muted, lineHeight: 19, fontFamily: font[400] },
  success: { fontSize: 13, color: theme.leafDark, fontWeight: '600', fontFamily: font[600] },
  price: { fontSize: 16, fontWeight: '700', fontFamily: font[700], color: theme.leafDark },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs + 2 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
  promoError: { fontSize: 12, color: theme.danger, fontFamily: font[500], marginTop: space.xs },
  kpiRow: { flexDirection: 'row', gap: space.sm },
  productRow: { flexDirection: 'row', gap: space.md, alignItems: 'center' },
  productBody: { flex: 1, gap: 2 },
  thumbFallback: { backgroundColor: theme.ivory, alignItems: 'center', justifyContent: 'center' },
  thumbInitial: { fontSize: 22, fontWeight: '700', fontFamily: font[700], color: theme.leaf },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stepBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnPressed: { backgroundColor: theme.ivory },
  stepText: { fontSize: 18, fontWeight: '600', fontFamily: font[600], color: theme.leafDark },
  stepValue: { minWidth: 76, textAlign: 'center', fontSize: 14, fontWeight: '600', fontFamily: font[600], color: theme.text },
  removeBtn: {
    marginLeft: 'auto',
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: { height: 6, borderRadius: 999, backgroundColor: theme.ivory, overflow: 'hidden', marginTop: 4 },
  progressFill: { height: 6, borderRadius: 999, backgroundColor: theme.primary },
  tabs: { flexGrow: 0 },
  tabsRow: { flexDirection: 'row', gap: space.xs + 2, paddingRight: space.md },
  tab: { paddingHorizontal: space.md, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.white },
  tabOn: { backgroundColor: theme.primary, borderColor: theme.primary },
  tabText: { fontSize: 12, color: theme.text, fontWeight: '600', fontFamily: font[600] },
  tabTextOn: { color: theme.white },
  selected: { borderColor: theme.primary, borderWidth: 2 },
  alert: {
    backgroundColor: '#FEF2F2',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: theme.danger,
    padding: space.md,
    gap: space.xs,
  },
  alertTitle: { fontSize: 14, fontWeight: '700', fontFamily: font[700], color: theme.danger, letterSpacing: 0.3 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, paddingTop: space.xs },
  form: { gap: space.sm, paddingTop: space.xs },
  timelineRow: { flexDirection: 'row', gap: space.md },
  timelineMark: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.leaf, marginTop: 6 },
  timelineBody: { flex: 1, gap: 2 },
  stickyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.md,
    backgroundColor: theme.white,
    borderTopWidth: 1,
    borderTopColor: theme.border,
  },
  stickyPrice: { fontSize: 18, fontWeight: '700', fontFamily: font[700], color: theme.text },
  stickyHeart: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.white,
  },
  stickyHeartOn: { borderColor: '#FECDD3', backgroundColor: '#FFF1F2' },
  stickyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.buy,
    borderRadius: radius.md,
    paddingHorizontal: space.xl,
    paddingVertical: 13,
  },
  stickyBtnText: { color: '#182230', fontSize: 14, fontWeight: '700', fontFamily: font[700] },
  inStock: { fontSize: 13, color: theme.primary, fontFamily: font[600] },
  stepDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: theme.border, backgroundColor: theme.white, marginTop: 4 },
  stepDotOn: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.primary, marginTop: 4 },
  stepLine: { width: 2, flex: 1, minHeight: 18, backgroundColor: theme.border },
  stepLineOn: { width: 2, flex: 1, minHeight: 18, backgroundColor: theme.primary },
  stepLabelOn: { fontSize: 13.5, color: theme.text, fontWeight: '600', fontFamily: font[600] },
})
