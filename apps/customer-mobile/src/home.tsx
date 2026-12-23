import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import type { Category, HomePayload, Product, ProductList } from './types'
import { api } from './api'
import { useCart } from './cart'
import { vnd } from './format'
import { favourites, useMemory } from './memory'
import { resolveHomeRows, CATEGORY_BANNERS, filterWards, uniqueById, type Ward } from '@agrimarket/core'
import { imgUrl, type Nav } from './nav'
import { radius, space, theme, font, display } from './theme'
import { useFetch } from './useFetch'
import { BottomSheet, EmptyState, ErrorText, SearchBar } from './ui'
import { RecallAlerts } from './shop'

/** Mirrors the website's sort list, so the same server param means the same order on both. */
const SORTS = [
  { value: 'newest', label: 'Mới nhất' },
  { value: 'price_asc', label: 'Giá thấp đến cao' },
  { value: 'price_desc', label: 'Giá cao đến thấp' },
  { value: 'rating', label: 'Đánh giá cao' },
  { value: 'name', label: 'Tên A→Z' },
] as const
type Sort = (typeof SORTS)[number]['value']
const PAGE = 24

function HeartButton({ id }: { id: string }) {
  const { favourites: ids } = useMemory()
  const on = ids.includes(id)
  return (
    <Pressable
      onPress={() => void favourites.toggle(id)}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={on ? 'Bỏ khỏi yêu thích' : 'Lưu vào yêu thích'}
      hitSlop={6}
      style={s.heart}
    >
      <Ionicons name={on ? 'heart' : 'heart-outline'} size={17} color={on ? theme.danger : theme.text} />
    </Pressable>
  )
}

/** Two-column shop card: big photo, price, stock state, one-tap add. */
function GridCard({ p, onOpen }: { p: Product; onOpen: () => void }) {
  const { add } = useCart()
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')
  const out = !p.in_stock || Number(p.available) <= 0

  async function quickAdd() {
    setState('busy')
    try {
      await add(p, 1)
      setState('done')
      setTimeout(() => setState('idle'), 1400)
    } catch {
      setState('error')
    }
  }

  return (
    <View style={s.card}>
      {/* The photo's open-area is a sibling of the heart, never its ancestor: nested buttons are invalid HTML. */}
      <View style={s.photoWrap}>
        {p.image ? (
          <Image source={{ uri: imgUrl(p.image, 384) ?? undefined }} style={s.photo} resizeMode="cover" />
        ) : (
          <View style={[s.photo, s.photoFallback]}>
            <Ionicons name="leaf" size={26} color={theme.border} />
          </View>
        )}
        {p.has_batch_promo && !out ? (
          <View style={s.promoTag}>
            <Text style={s.promoTagText}>Ưu đãi</Text>
          </View>
        ) : null}
        {out ? (
          <View style={s.outTag}>
            <Text style={s.promoTagText}>Hết hàng</Text>
          </View>
        ) : null}
        <Pressable
          onPress={onOpen}
          accessibilityRole="button"
          accessibilityLabel={`${p.name}, ${vnd(p.base_price_vnd)} mỗi ${p.unit}`}
          style={StyleSheet.absoluteFill}
        />
        <HeartButton id={p.id} />
      </View>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${p.name}, ${vnd(p.base_price_vnd)} mỗi ${p.unit}`}>
        <Text style={s.name} numberOfLines={2}>
          {p.name}
        </Text>
        <View style={s.priceRow}>
          <Text style={s.price}>
            {vnd(p.base_price_vnd)}
            <Text style={s.priceUnit}>/{p.unit}</Text>
          </Text>
          {p.review_count > 0 ? (
            <Text style={s.rating}>
              <Ionicons name="star" size={11} color={theme.accent} /> {Number(p.rating).toFixed(1)}
            </Text>
          ) : null}
        </View>
        <Text style={out ? s.outText : s.stock}>{out ? 'Hết hàng' : 'Còn hàng'}</Text>
      </Pressable>
      <Pressable
        onPress={() => void quickAdd()}
        disabled={out || state === 'busy'}
        accessibilityRole="button"
        accessibilityLabel={out ? `${p.name} tạm hết hàng` : `Thêm ${p.name} vào giỏ`}
        style={({ pressed }) => [
          s.addBtn,
          state === 'done' && s.addBtnDone,
          out && s.addBtnOff,
          pressed && !out && s.addBtnPressed,
        ]}
      >
        <Ionicons
          name={state === 'done' ? 'checkmark' : 'cart-outline'}
          size={14}
          color={out ? theme.muted : '#182230'}
        />
        <Text style={[s.addBtnText, out && { color: theme.muted }]}>
          {out ? 'Hết hàng' : state === 'done' ? 'Đã thêm' : state === 'error' ? 'Thử lại' : 'Thêm vào giỏ'}
        </Text>
      </Pressable>
    </View>
  )
}

/** Hero copy and category banners: the same words and photos as the website home. */
const HERO_TITLE = 'Nông sản tươi, giá tốt mỗi ngày'
const HERO_LEAD = 'Trái cây, rau củ và đặc sản Hưng Yên chọn lọc từ nông trại đối tác — giao tận cửa trong tỉnh.'

interface ServiceArea {
  province: { name: string }
  free_ship_threshold_vnd: number
}


/** Section header: title, optional hint, and "Xem tất cả" to the full list. */
function HomeSection({ title, hint, onAll, children }: { title: string; hint?: string; onAll: () => void; children: ReactNode }) {
  return (
    <View style={s.section}>
      <View style={s.sectionHead}>
        <View style={{ flexShrink: 1 }}>
          <Text style={s.sectionTitle}>{title}</Text>
          {hint ? <Text style={s.sectionHint}>{hint}</Text> : null}
        </View>
        <Pressable onPress={onAll} accessibilityRole="button" hitSlop={6}>
          <Text style={s.seeAll}>Xem tất cả</Text>
        </Pressable>
      </View>
      {children}
    </View>
  )
}

export function HomeScreen({ nav }: { nav: Nav }) {
  const { data, error, pending, reload } = useFetch<HomePayload>(() => api<HomePayload>('/home'), [])
  const { data: area } = useFetch<ServiceArea>(() => api<ServiceArea>('/locations/service-area'), [])
  const memory = useMemory()
  const viewedIds = memory.viewed.slice(0, 4)
  const viewedKey = viewedIds.join(',')
  const { data: viewed, reload: reloadViewed } = useFetch<{ data: Product[] }>(
    () => (viewedKey === '' ? Promise.resolve({ data: [] }) : api<{ data: Product[] }>(`/products/by-ids?ids=${viewedKey}`)),
    [viewedKey],
  )
  // The ward list (~100 rows) is only needed by the picker sheet, so it loads on first open.
  const [wardsAsked, setWardsAsked] = useState(false)
  const { data: wardData, error: wardError, reload: retryWards } = useFetch<{ data: Ward[] } | null>(
    () => (wardsAsked ? api<{ data: Ward[] }>('/locations/wards') : Promise.resolve(null)),
    [wardsAsked],
  )
  const wards = wardData?.data ?? null
  const [ward, setWard] = useState('Hưng Yên')
  const [sheet, setSheet] = useState(false)
  const [q, setQ] = useState('')
  // The spinner follows the real /home load, not a timer, so stock shown is the refreshed stock.
  const [pulling, setPulling] = useState(false)
  useEffect(() => {
    if (!pending) setPulling(false)
  }, [pending])

  const categories = data?.categories ?? []
  const rows = useMemo(() => resolveHomeRows(data), [data])
  const hasProducts = rows.deals.length + rows.rated.length + rows.aisles.length + rows.arrivals.length > 0
  const viewedById = new Map((viewed?.data ?? []).map((p) => [p.id, p] as const))
  const viewedRows = viewedIds.flatMap((id) => {
    const p = viewedById.get(id)
    return p ? [p] : []
  })
  const banners = CATEGORY_BANNERS.flatMap((b) => {
    const category = categories.find((c) => c.slug === b.slug)
    return category ? [{ ...b, category }] : []
  })
  const freeShipLabel = `Miễn phí giao đơn từ ${vnd(area?.free_ship_threshold_vnd ?? 500_000)} · ${area?.province.name ?? 'Hưng Yên'}`
  const shownWards = useMemo(() => (wards ? filterWards(wards, q) : []), [wards, q])

  const refresh = () => {
    setPulling(true)
    reload()
    reloadViewed()
  }
  const openProducts = (category?: string) => nav.push({ name: 'products', category })
  const card = (p: Product) => <GridCard key={p.id} p={p} onOpen={() => nav.push({ name: 'product', key: p.slug })} />

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={s.homeContent}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={theme.primary} />}
      keyboardShouldPersistTaps="handled"
    >
      <View style={s.topRow}>
        <Pressable
          onPress={() => {
            setWardsAsked(true)
            setSheet(true)
          }}
          accessibilityRole="button"
          accessibilityLabel="Chọn xã/phường giao hàng"
          style={s.location}
        >
          <Ionicons name="location-outline" size={15} color={theme.primary} />
          <Text style={s.locValue} numberOfLines={1}>
            Giao tới: {ward}
          </Text>
          <Ionicons name="chevron-down" size={14} color={theme.muted} />
        </Pressable>
        <Pressable
          onPress={() => nav.push({ name: 'scan' })}
          accessibilityRole="button"
          accessibilityLabel="Quét mã QR tem truy xuất"
          hitSlop={6}
          style={s.traceLink}
        >
          <Ionicons name="qr-code-outline" size={14} color={theme.primary} />
          <Text style={s.traceLinkText}>Quét tem QR</Text>
        </Pressable>
      </View>

      <View style={s.hero}>
        <Image
          source={{ uri: imgUrl('/images/banners/hero-produce.jpg') ?? undefined }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          accessibilityLabel="Trái cây và rau củ tươi bày trên bàn gỗ sáng màu"
        />
        <View style={s.heroBody}>
          <Text style={s.heroPill}>{freeShipLabel}</Text>
          <Text style={s.heroTitle}>{HERO_TITLE}</Text>
          <Text style={s.heroLead}>{HERO_LEAD}</Text>
          <View style={s.heroActions}>
            <Pressable onPress={() => openProducts()} accessibilityRole="button" style={s.heroBuy}>
              <Text style={s.heroBuyText}>Mua ngay</Text>
              <Ionicons name="chevron-forward" size={14} color="#182230" />
            </Pressable>
            <Pressable onPress={() => openProducts('dac-san')} accessibilityRole="button" style={s.heroGhost}>
              <Text style={s.heroGhostText}>Đặc sản Hưng Yên</Text>
            </Pressable>
          </View>
        </View>
      </View>

      <ErrorText message={error} />
      <RecallAlerts nav={nav} />

      {categories.length > 0 && (
        <View style={s.catRow}>
          {categories.map((c) => (
            <Pressable key={c.slug} onPress={() => openProducts(c.slug)} accessibilityRole="button" style={s.catTile}>
              {c.image ? (
                <Image source={{ uri: imgUrl(c.image, 128) ?? undefined }} style={s.catImage} resizeMode="cover" />
              ) : (
                <View style={[s.catImage, s.photoFallback]}>
                  <Ionicons name="leaf" size={20} color={theme.border} />
                </View>
              )}
              <Text style={s.catName}>{c.name}</Text>
              <Text style={s.catCount}>{c.product_count} sản phẩm</Text>
            </Pressable>
          ))}
        </View>
      )}

      {banners.length > 0 && (
        <View style={s.bannerStack}>
          {banners.map((b) => (
            <Pressable
              key={b.slug}
              onPress={() => openProducts(b.slug)}
              accessibilityRole="button"
              accessibilityLabel={`${b.title}, ${b.category.product_count} sản phẩm`}
              style={s.catBanner}
            >
              <Image source={{ uri: imgUrl(`/images/banners/${b.file}`) ?? undefined }} style={StyleSheet.absoluteFill} resizeMode="cover" />
              <View style={s.catBannerBody}>
                <Text style={s.catBannerTitle}>{b.title}</Text>
                <Text style={s.catBannerNote}>
                  {b.note}
                </Text>
                <Text style={s.catBannerCount}>{b.category.product_count} sản phẩm ›</Text>
              </View>
            </Pressable>
          ))}
        </View>
      )}

      {viewedRows.length > 0 && (
        <HomeSection title="Đã xem gần đây" onAll={() => nav.push({ name: 'saved', kind: 'viewed' })}>
          <View style={s.grid}>{viewedRows.map(card)}</View>
        </HomeSection>
      )}

      {rows.deals.length > 0 && (
        <View style={s.dealBox}>
          <Text style={s.dealTitle}>Ưu đãi hôm nay</Text>
          <Text style={s.dealLead}>Giá tốt cho lô sắp hết hạn dùng — số lượng có hạn.</Text>
          <View style={s.grid}>{rows.deals.map(card)}</View>
          <Pressable onPress={() => nav.push({ name: 'products', sort: 'price_asc', inStock: true })} accessibilityRole="button" style={s.dealMore}>
            <Text style={s.dealMoreText}>Xem thêm ưu đãi</Text>
          </Pressable>
        </View>
      )}

      {rows.rated.length > 0 && (
        <HomeSection title="Khách đánh giá cao" hint="Theo điểm đánh giá thật" onAll={() => nav.push({ name: 'products', sort: 'rating' })}>
          <View style={s.grid}>{rows.rated.map(card)}</View>
        </HomeSection>
      )}

      {rows.aisles.map((a) => (
        <HomeSection key={a.category.id} title={a.category.name} onAll={() => openProducts(a.category.slug)}>
          <View style={s.grid}>{a.items.map(card)}</View>
        </HomeSection>
      ))}

      {rows.arrivals.length > 0 && (
        <HomeSection title="Mới về cửa hàng" onAll={() => openProducts()}>
          <View style={s.grid}>{rows.arrivals.map(card)}</View>
        </HomeSection>
      )}

      {!hasProducts && data && (
        <EmptyState title="Chưa có sản phẩm nào đang mở bán." hint="Quay lại sau khi lô mới được công bố." />
      )}

      <BottomSheet open={sheet} onClose={() => setSheet(false)} title="Chọn xã/phường nhận hàng">
        <SearchBar value={q} onChangeText={setQ} onSubmit={() => undefined} />
        {wardError && !wards ? (
          <Pressable onPress={retryWards} accessibilityRole="button">
            <Text style={s.muted}>Không tải được danh sách xã/phường. Thử lại</Text>
          </Pressable>
        ) : (
          <Text style={s.muted}>{wards ? `${shownWards.length} xã/phường` : 'Đang tải xã/phường…'}</Text>
        )}
        <View>
          {shownWards.map((w) => (
            <Pressable
              key={w.code}
              onPress={() => {
                setWard(w.name)
                setSheet(false)
                setQ('')
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: w.name === ward }}
              style={({ pressed }) => [s.wardRow, pressed && { backgroundColor: theme.ivory }]}
            >
              <Text style={[s.wardName, w.name === ward && { color: theme.primary, fontFamily: font[600] }]}>{w.name}</Text>
              {w.name === ward ? <Ionicons name="checkmark" size={16} color={theme.primary} /> : null}
            </Pressable>
          ))}
          {wards && shownWards.length === 0 && <Text style={s.muted}>Không tìm thấy xã/phường khớp.</Text>}
        </View>
        <Text style={s.sheetHint}>AgriMarket giao toàn tỉnh Hưng Yên; địa chỉ chính xác nhập ở bước thanh toán.</Text>
      </BottomSheet>
    </ScrollView>
  )
}

/**
 * Catalog + the same filters as `/san-pham` on the website: diacritic-free search, category,
 * price range, in-stock only, five sort orders, clear-all and an honest empty state.
 * Filters are not applied until "Áp dụng", so the list never refetches on every keystroke.
 */
export function ProductListScreen({ nav, q, category, sort = 'newest', inStock = false }: {
  nav: Nav; q?: string; category?: string; sort?: Sort; inStock?: boolean
}) {
  const initial = { q: q ?? '', category: category ?? '', min: '', max: '', inStock, sort }
  const [applied, setApplied] = useState(initial)
  const [draft, setDraft] = useState(initial)
  const [term, setTerm] = useState(q ?? '')
  const [sheet, setSheet] = useState(false)
  const [page, setPage] = useState(1)

  const qs = new URLSearchParams({ pageSize: String(PAGE), sort: applied.sort })
  if (applied.q) qs.set('search', applied.q)
  if (applied.category) qs.set('category_slug', applied.category)
  if (applied.min) qs.set('min_price', applied.min)
  if (applied.max) qs.set('max_price', applied.max)
  if (applied.inStock) qs.set('in_stock', 'true')
  qs.set('page', String(page))

  const { data, error, pending } = useFetch<ProductList>(() => api<ProductList>(`/products?${qs.toString()}`), [qs.toString()])
  const categories = useFetch<Category[]>(() => api<Category[]>('/categories'), [])
  const list = uniqueById(data?.data ?? [])
  const total = data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / PAGE))
  const active = [applied.q, applied.category, applied.min, applied.max, applied.inStock ? 'true' : ''].filter(Boolean).length
  const sortLabel = SORTS.find((x) => x.value === applied.sort)?.label ?? 'Mới nhất'

  const apply = (next: typeof initial) => {
    setApplied(next)
    setDraft(next)
    setPage(1)
    setSheet(false)
  }

  return (
    <View style={s.screen}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <SearchBar value={term} onChangeText={setTerm} onSubmit={() => apply({ ...applied, q: term.trim() })} />

        <View style={s.toolRow}>
          <Pressable onPress={() => setSheet(true)} accessibilityRole="button" style={s.toolBtn}>
            <Ionicons name="options-outline" size={15} color={theme.text} />
            <Text style={s.toolText}>Bộ lọc{active > 0 ? ` (${active})` : ''}</Text>
          </Pressable>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
            {SORTS.map((o) => (
              <Pressable
                key={o.value}
                onPress={() => apply({ ...applied, sort: o.value })}
                accessibilityRole="button"
                accessibilityState={{ selected: applied.sort === o.value }}
                style={[s.chip, applied.sort === o.value && s.chipOn]}
              >
                <Text style={[s.chipText, applied.sort === o.value && s.chipTextOn]}>{o.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        <Text style={s.resultLine}>
          {pending && !data ? 'Đang tải…' : `${total} sản phẩm`}
          {applied.q ? ` cho “${applied.q}”` : ''} · {sortLabel}
        </Text>
        {active > 0 && (
          <View style={s.chipRow}>
            {(
              [
                applied.q ? { label: `“${applied.q}”`, patch: { q: '' } } : null,
                applied.category
                  ? { label: categories.data?.find((c) => c.slug === applied.category)?.name ?? applied.category, patch: { category: '' } }
                  : null,
                applied.min ? { label: `từ ${vnd(Number(applied.min))}`, patch: { min: '' } } : null,
                applied.max ? { label: `đến ${vnd(Number(applied.max))}`, patch: { max: '' } } : null,
                applied.inStock ? { label: 'Còn hàng', patch: { inStock: false } } : null,
              ] as Array<{ label: string; patch: Partial<typeof initial> } | null>
            )
              .filter((f) => f !== null)
              .map((f) => (
                <Pressable
                  key={f.label}
                  onPress={() => apply({ ...applied, ...f.patch })}
                  accessibilityRole="button"
                  accessibilityLabel={`Bỏ lọc ${f.label}`}
                  style={s.chipOn}
                >
                  <Text style={s.chipTextOn}>
                    {f.label} <Ionicons name="close" size={11} color={theme.primaryDark} />
                  </Text>
                </Pressable>
              ))}
            <Pressable onPress={() => apply(initial)} accessibilityRole="button" style={s.clearBtn}>
              <Text style={s.clearText}>Xóa bộ lọc</Text>
            </Pressable>
          </View>
        )}
        <ErrorText message={error} />

        {list.length === 0 ? (
          pending ? null : (
            <EmptyState
              title="Không tìm thấy sản phẩm phù hợp"
              hint="Thử bỏ bớt điều kiện lọc hoặc tìm với từ khoá khác, ví dụ “ca chua” không dấu vẫn tìm được."
            />
          )
        ) : (
          <View style={s.grid}>
            {list.map((p) => (
              <GridCard key={p.id} p={p} onOpen={() => nav.push({ name: 'product', key: p.slug })} />
            ))}
          </View>
        )}

        {pageCount > 1 && list.length > 0 && (
          <View style={s.pager}>
            <Pressable
              onPress={() => setPage((n) => Math.max(1, n - 1))}
              disabled={page <= 1}
              accessibilityRole="button"
              style={[s.pagerBtn, page <= 1 && { opacity: 0.4 }]}
            >
              <Text style={s.pagerText}>Trước</Text>
            </Pressable>
            <Text style={s.resultLine}>
              Trang {page}/{pageCount}
            </Text>
            <Pressable
              onPress={() => setPage((n) => Math.min(pageCount, n + 1))}
              disabled={page >= pageCount}
              accessibilityRole="button"
              style={[s.pagerBtn, page >= pageCount && { opacity: 0.4 }]}
            >
              <Text style={s.pagerText}>Sau</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>

      <BottomSheet open={sheet} onClose={() => setSheet(false)} title="Bộ lọc sản phẩm">
        <View>
          <Text style={s.filterLabel}>Danh mục</Text>
          <View style={s.chipRow}>
            <Pressable onPress={() => setDraft({ ...draft, category: '' })} accessibilityRole="button" style={[s.chip, !draft.category && s.chipOn]}>
              <Text style={[s.chipText, !draft.category && s.chipTextOn]}>Tất cả</Text>
            </Pressable>
            {(categories.data ?? []).map((c) => (
              <Pressable
                key={c.id}
                onPress={() => setDraft({ ...draft, category: c.slug })}
                accessibilityRole="button"
                style={[s.chip, draft.category === c.slug && s.chipOn]}
              >
                <Text style={[s.chipText, draft.category === c.slug && s.chipTextOn]}>{c.name}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={s.filterLabel}>Khoảng giá (₫)</Text>
          <View style={s.priceInputRow}>
            <TextInput
              style={[s.input, { flex: 1 }]}
              value={draft.min}
              onChangeText={(v) => setDraft({ ...draft, min: v.replace(/\D/g, '') })}
              keyboardType="number-pad"
              placeholder="Từ"
              placeholderTextColor={theme.muted}
              accessibilityLabel="Giá tối thiểu"
            />
            <Text style={s.muted}>—</Text>
            <TextInput
              style={[s.input, { flex: 1 }]}
              value={draft.max}
              onChangeText={(v) => setDraft({ ...draft, max: v.replace(/\D/g, '') })}
              keyboardType="number-pad"
              placeholder="Đến"
              placeholderTextColor={theme.muted}
              accessibilityLabel="Giá tối đa"
            />
          </View>

          <Pressable
            onPress={() => setDraft({ ...draft, inStock: !draft.inStock })}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: draft.inStock }}
            style={s.checkRow}
          >
            <Ionicons name={draft.inStock ? 'checkbox' : 'square-outline'} size={20} color={draft.inStock ? theme.primary : theme.muted} />
            <Text style={s.chipText}>Chỉ xem sản phẩm còn hàng</Text>
          </Pressable>
        </View>

        <View style={s.sheetActions}>
          <Pressable onPress={() => setDraft(initial)} accessibilityRole="button" style={[s.pagerBtn, { flex: 1 }]}>
            <Text style={s.pagerText}>Đặt lại</Text>
          </Pressable>
          <Pressable
            onPress={() => apply({ ...draft, q: draft.q.trim(), min: draft.min, max: draft.max })}
            accessibilityRole="button"
            style={s.applyBtn}
          >
            <Text style={s.applyText}>Áp dụng bộ lọc</Text>
          </Pressable>
        </View>
      </BottomSheet>
    </View>
  )
}

export function SavedScreen({ nav, kind }: { nav: Nav; kind: 'favourites' | 'viewed' }) {
  const memory = useMemory()
  const ids = kind === 'favourites' ? memory.favourites : memory.viewed
  const { data, error } = useFetch<{ data: Product[] }>(
    () => (ids.length === 0 ? Promise.resolve({ data: [] }) : api<{ data: Product[] }>(`/products/by-ids?ids=${ids.join(',')}`)),
    [ids.join(',')],
  )
  const byId = new Map((data?.data ?? []).map((p) => [p.id, p]))
  const rows = ids.map((id) => byId.get(id)).filter((p): p is Product => !!p)

  return (
    <ScrollView contentContainerStyle={s.content}>
      <Text style={s.h1}>{kind === 'favourites' ? 'Sản phẩm yêu thích' : 'Đã xem gần đây'}</Text>
      <Text style={s.muted}>
        {kind === 'favourites'
          ? 'Đồng bộ theo tài khoản khi đăng nhập. Giá và tồn kho lấy mới mỗi lần mở.'
          : 'Đồng bộ theo tài khoản khi đăng nhập; giá và tồn kho luôn lấy mới từ cửa hàng.'}
      </Text>
      <ErrorText message={error} />
      {rows.length === 0 ? (
        <EmptyState
          title={kind === 'favourites' ? 'Chưa có sản phẩm yêu thích' : 'Chưa có sản phẩm nào'}
          hint={kind === 'favourites' ? 'Bấm ♥ trên thẻ sản phẩm để lưu lại.' : 'Hãy xem vài sản phẩm để chúng hiện lại ở đây.'}
        />
      ) : (
        <View style={s.grid}>
          {rows.map((p) => (
            <GridCard key={p.id} p={p} onOpen={() => nav.push({ name: 'product', key: p.slug })} />
          ))}
        </View>
      )}
      {rows.length === 0 && (
        <Pressable onPress={() => nav.push({ name: 'products' })} accessibilityRole="button" style={s.applyBtn}>
          <Text style={s.applyText}>Xem sản phẩm</Text>
        </Pressable>
      )}
    </ScrollView>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.canvas },
  content: { paddingHorizontal: 12, paddingVertical: space.md, gap: space.md, paddingBottom: space.xl },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  location: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  locValue: { fontSize: 13, fontFamily: font[600], color: theme.text },
  traceLink: { flexDirection: 'row', alignItems: 'center', gap: 3, marginLeft: 'auto' },
  traceLinkText: { fontSize: 12, fontFamily: font[600], color: theme.primary },
  homeContent: { paddingHorizontal: 12, paddingTop: space.md, paddingBottom: space.xxl, gap: space.lg },
  hero: { borderRadius: radius.xl, overflow: 'hidden', backgroundColor: theme.primaryDark, minHeight: 200 },
  heroBody: { flex: 1, padding: space.lg, gap: space.sm, justifyContent: 'center', backgroundColor: 'rgba(24,34,48,0.55)' },
  heroPill: {
    alignSelf: 'flex-start',
    fontSize: 12,
    fontFamily: font[600],
    color: theme.white,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.45)',
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  heroTitle: { fontSize: 26, lineHeight: 31, color: theme.white, fontFamily: display, letterSpacing: -0.4 },
  heroLead: { fontSize: 13.5, lineHeight: 20, color: 'rgba(255,255,255,0.85)', fontFamily: font[400] },
  heroActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: 4 },
  heroBuy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.buy,
    borderRadius: radius.sm,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  heroBuyText: { fontSize: 14, fontFamily: font[700], color: '#182230' },
  heroGhost: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.5)',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: radius.sm,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  heroGhostText: { fontSize: 14, fontFamily: font[600], color: theme.white },
  muted: { fontSize: 13, color: theme.muted, fontFamily: font[400] },
  section: { gap: space.sm },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm },
  sectionTitle: { fontSize: 17, color: theme.text, fontFamily: display, letterSpacing: -0.2 },
  sectionHint: { fontSize: 12, color: theme.muted, fontFamily: font[400] },
  seeAll: { fontSize: 12.5, color: theme.primary, fontFamily: font[600] },
  catRow: { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: space.md, backgroundColor: theme.ivory, borderRadius: radius.lg },
  catTile: { width: '25%', gap: 4, alignItems: 'center' },
  catCount: { fontSize: 11.5, fontFamily: font[400], color: theme.muted },
  catImage: { width: 60, height: 60, borderRadius: 30, backgroundColor: theme.ivory },
  photoFallback: { alignItems: 'center', justifyContent: 'center' },
  catName: { fontSize: 12, lineHeight: 15, minHeight: 30, fontFamily: font[500], color: theme.text, textAlign: 'center' },
  bannerStack: { gap: space.sm },
  catBanner: { height: 120, borderRadius: radius.lg, overflow: 'hidden', justifyContent: 'flex-end', backgroundColor: theme.ivory },
  catBannerBody: { padding: space.md, gap: 2, backgroundColor: 'rgba(24,34,48,0.5)' },
  catBannerTitle: { fontSize: 15, lineHeight: 20, color: theme.white, fontFamily: display },
  catBannerNote: { fontSize: 11.5, color: 'rgba(255,255,255,0.85)', fontFamily: font[400] },
  catBannerCount: { fontSize: 12, color: theme.white, fontFamily: font[600], marginTop: 2 },
  dealBox: {
    backgroundColor: '#FFF7ED',
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#FED7AA',
    padding: space.md,
    gap: space.sm,
  },
  dealTitle: { fontSize: 17, color: '#9A3412', fontFamily: display, letterSpacing: -0.2 },
  dealLead: { fontSize: 12.5, color: theme.text, fontFamily: font[400] },
  dealMore: { alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 8 },
  dealMoreText: { fontSize: 13, color: '#9A3412', fontFamily: font[600] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space.md },
  card: {
    width: '48.5%',
    backgroundColor: theme.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
    padding: 8,
    gap: 0,
  },
  photoWrap: { position: 'relative', aspectRatio: 1, backgroundColor: theme.ivory, borderRadius: radius.sm, overflow: 'hidden' },
  photo: { width: '100%', height: '100%' },
  promoTag: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: theme.accent,
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  outTag: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: 'rgba(24,34,48,0.82)',
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  promoTagText: { fontSize: 10, fontFamily: font[700], color: theme.white },
  name: { fontSize: 13, fontFamily: font[500], color: theme.text, lineHeight: 18, marginTop: 6 },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  price: { fontSize: 16, fontFamily: font[700], color: theme.text, letterSpacing: -0.3 },
  priceUnit: { fontSize: 11, fontFamily: font[400], color: theme.muted },
  rating: { fontSize: 11, color: theme.muted, fontFamily: font[500] },
  stock: { fontSize: 11, color: theme.primary, marginTop: 2, fontFamily: font[500] },
  outText: { fontSize: 11, color: theme.danger, marginTop: 2, fontFamily: font[500] },
  addBtn: {
    marginTop: 8,
    height: 32,
    borderRadius: radius.sm,
    backgroundColor: theme.buy,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  addBtnPressed: { backgroundColor: theme.buyDark },
  addBtnDone: { backgroundColor: theme.primary },
  addBtnOff: { backgroundColor: theme.ivory },
  addBtnText: { fontSize: 12, fontFamily: font[700], color: '#182230' },
  wardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
  },
  wardName: { fontSize: 14.5, color: theme.text, fontFamily: font[400] },
  sheetHint: { fontSize: 11.5, color: theme.muted, marginTop: space.md, lineHeight: 16, fontFamily: font[400] },
  resultLine: { fontSize: 12.5, color: theme.muted, fontFamily: font[400] },
  heart: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  toolRow: { gap: space.sm },
  toolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: theme.white,
  },
  toolText: { fontSize: 13, fontFamily: font[600], color: theme.text },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  chip: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
    backgroundColor: theme.white,
  },
  chipOn: {
    borderWidth: 1,
    borderColor: theme.primary,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
    backgroundColor: theme.softGreen,
  },
  chipText: { fontSize: 12.5, fontFamily: font[500], color: theme.text },
  chipTextOn: { fontSize: 12.5, fontFamily: font[600], color: theme.primaryDark },
  clearBtn: { paddingHorizontal: 8, paddingVertical: 6 },
  clearText: { fontSize: 12.5, fontFamily: font[600], color: theme.danger },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.lg, paddingVertical: space.sm },
  pagerBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: radius.sm,
    paddingHorizontal: 16,
    paddingVertical: 9,
    backgroundColor: theme.white,
  },
  pagerText: { fontSize: 13, fontFamily: font[600], color: theme.text },
  filterLabel: { fontSize: 12.5, fontFamily: font[700], color: theme.text, marginTop: space.md, marginBottom: 6 },
  priceInputRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  input: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: theme.text,
    backgroundColor: theme.white,
    fontFamily: font[400],
  },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  sheetActions: { flexDirection: 'row', gap: space.sm, paddingTop: space.sm },
  applyBtn: {
    flex: 2,
    backgroundColor: theme.buy,
    borderRadius: radius.sm,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
  },
  applyText: { fontSize: 14, fontFamily: font[700], color: '#182230' },
  h1: { fontSize: 21, fontFamily: display, color: theme.text, letterSpacing: -0.2 },
})
