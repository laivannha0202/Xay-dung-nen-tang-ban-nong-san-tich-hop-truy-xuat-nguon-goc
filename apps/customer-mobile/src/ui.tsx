import { useEffect, useRef, useState } from 'react'
import { Animated, Easing, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Ionicons from '@expo/vector-icons/Ionicons'
import { radius, space, theme, font } from './theme'

export function Card({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>
}

export function Badge({ label, tone = 'leaf' }: { label: string; tone?: 'leaf' | 'warn' | 'danger' | 'muted' }) {
  const map = {
    leaf: { bg: theme.softGreen, fg: theme.primaryDark },
    warn: { bg: theme.softOrange, fg: theme.warning },
    danger: { bg: '#FEF2F2', fg: theme.danger },
    muted: { bg: theme.ivory, fg: theme.muted },
  } as const
  const c = map[tone]
  return (
    <View style={[styles.badge, { backgroundColor: c.bg }]}>
      <Text style={[styles.badgeText, { color: c.fg }]}>{label}</Text>
    </View>
  )
}

export function Button({
  label,
  icon,
  onPress,
  variant = 'primary',
  disabled,
  busy,
}: {
  label: string
  icon?: keyof typeof Ionicons.glyphMap
  onPress: () => void
  variant?: 'primary' | 'secondary' | 'ghost'
  disabled?: boolean
  busy?: boolean
}) {
  const bg = variant === 'primary' ? theme.buy : variant === 'secondary' ? theme.ivory : 'transparent'
  const fg = variant === 'primary' ? '#182230' : theme.primaryDark
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled || busy ? 0.55 : pressed ? 0.85 : 1 },
      ]}
    >
      {icon && !busy ? (
        <View style={styles.buttonContent}>
          <Ionicons name={icon} size={18} color={fg} accessible={false} />
          <Text style={[styles.buttonText, { color: fg, flexShrink: 1 }]}>{label}</Text>
        </View>
      ) : (
        <Text style={[styles.buttonText, { color: fg }]}>{busy ? 'Đang xử lý…' : label}</Text>
      )}
    </Pressable>
  )
}

/** Chip row for a small fixed set of options — the app's answer to a <select>. */
export function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: ReadonlyArray<{ value: string; label: string }>
  onChange: (v: string) => void
}) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.choiceRow}>
        {options.map((o) => (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: o.value === value }}
            style={[styles.choice, o.value === value && styles.choiceOn]}
          >
            <Text style={[styles.choiceText, o.value === value && styles.choiceTextOn]}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

export function Field({
  label,
  value,
  onChangeText,
  secureTextEntry,
  keyboardType,
  placeholder,
  maxLength,
  editable = true,
  autoComplete,
  error,
}: {
  label: string
  value: string
  onChangeText?: (v: string) => void
  secureTextEntry?: boolean
  keyboardType?: 'default' | 'email-address' | 'numeric' | 'number-pad' | 'phone-pad'
  placeholder?: string
  maxLength?: number
  /** `false` renders a read-only value (e-mail, locked field) without dropping the layout. */
  editable?: boolean
  /** Lets the OS keychain fill the field; otherwise derived from `keyboardType`/`secureTextEntry`. */
  autoComplete?: 'email' | 'tel' | 'name' | 'current-password' | 'new-password' | 'street-address'
  /** Message under the input: the API's field error, shown without hiding the typed value. */
  error?: string | null
}) {
  const [hidden, setHidden] = useState(true)
  // A password or an e-mail is never auto-corrected or capitalised: both come from the keychain.
  const plain = keyboardType === 'email-address' || secureTextEntry
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.inputWrap}>
        <TextInput
          style={[
            styles.input,
            secureTextEntry && { paddingRight: 40 },
            !editable && { backgroundColor: theme.ivory, color: theme.muted },
            error ? { borderColor: theme.danger } : null,
          ]}
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={secureTextEntry && hidden}
          keyboardType={keyboardType ?? 'default'}
          placeholder={placeholder}
          maxLength={maxLength}
          placeholderTextColor={theme.muted}
          editable={editable}
          accessibilityLabel={label}
          autoCapitalize={plain ? 'none' : 'sentences'}
          autoCorrect={!plain}
          autoComplete={
            autoComplete ??
            (keyboardType === 'email-address'
              ? 'email'
              : keyboardType === 'phone-pad'
                ? 'tel'
                : secureTextEntry
                  ? 'current-password'
                  : undefined)
          }
        />
        {secureTextEntry ? (
          <Pressable
            onPress={() => setHidden((h) => !h)}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Hiện mật khẩu' : 'Ẩn mật khẩu'}
            hitSlop={10}
            style={styles.reveal}
          >
            <Ionicons name={hidden ? 'eye-outline' : 'eye-off-outline'} size={19} color={theme.muted} />
          </Pressable>
        ) : null}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  )
}

export function ErrorText({ message }: { message: string | null }) {
  if (!message) return null
  return <Text style={styles.error}>{message}</Text>
}
/** Uppercase muted section header — matches the website's `section-label` token. */
export function SectionLabel({ children }: { children: React.ReactNode }) {
  return <Text style={styles.sectionLabel}>{children}</Text>
}

/**
 * Screen shell: canvas background plus the 16 px page gutter. Put a ScrollView inside;
 * pass `padded={false}` when the child already owns its padding (full-bleed lists).
 */
export function Screen({ children, padded = true }: { children: React.ReactNode; padded?: boolean }) {
  return <View style={[styles.screen, padded && styles.screenPadded]}>{children}</View>
}

export function EmptyState({ title, hint, icon = 'file-tray-outline' }: { title: string; hint?: string; icon?: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={25} color={theme.primaryDark} accessible={false} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {hint ? <Text style={styles.emptyHint}>{hint}</Text> : null}
    </View>
  )
}
/**
 * The one AgriMarket mark, same as `BrandLogo` in packages/ui for both websites: the app icon
 * (leaf on the brand green) — no second logo is drawn anywhere.
 */
export function BrandLogo({ size = 28 }: { size?: number }) {
  return (
    <Image
      source={require('../assets/icon.png')}
      style={{ width: size, height: size }}
      accessibilityLabel="AgriMarket"
      resizeMode="contain"
    />
  )
}

export function Divider() {
  return <View style={styles.divider} />
}

export function KpiTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <View style={styles.kpi}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={styles.kpiValue}>{value}</Text>
      {hint ? <Text style={styles.kpiHint}>{hint}</Text> : null}
    </View>
  )
}

/**
 * Bottom sheet built on RN Modal. There is no gesture library in the tree, so it
 * slides in with Animated and closes on backdrop tap or Android back.
 */
export function BottomSheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
}) {
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const [mounted, setMounted] = useState(open)
  const slide = useRef(new Animated.Value(0)).current

  useEffect(() => {
    if (open) setMounted(true)
    Animated.timing(slide, {
      toValue: open ? 1 : 0,
      duration: open ? 220 : 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !open) setMounted(false)
    })
  }, [open, slide])

  if (!mounted) return null
  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [Math.min(height * 0.6, 520), 0] })

  return (
    <Modal
      transparent
      visible
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={styles.sheetRoot}>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: slide }]}>
          <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityLabel="Đóng bảng chọn" />
        </Animated.View>
        <Animated.View
          style={[
            styles.sheetPanel,
            {
              // Clear the gesture bar / Home indicator; the panel itself still reaches the edge.
              paddingBottom: Math.max(insets.bottom, space.lg),
              maxHeight: height - insets.top - 24,
            },
            { transform: [{ translateY }] },
          ]}
        >
          <View style={styles.sheetGrabber} />
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle}>{title}</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" hitSlop={10} style={styles.sheetClose}>
              <Ionicons name="close" size={20} color={theme.muted} />
            </Pressable>
          </View>
          {/* `flexShrink` lets a long list scroll instead of pushing the panel off screen. */}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            bounces={false}
            style={styles.sheetBody}
          >
            {children}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  )
}

/** Rounded search field used by the shop home and product list. */
export function SearchBar({
  value,
  onChangeText,
  onSubmit,
}: {
  value: string
  onChangeText: (v: string) => void
  onSubmit: () => void
}) {
  return (
    <View style={styles.searchBar}>
      <Ionicons name="search" size={17} color={theme.muted} />
      <TextInput
        style={styles.searchInput}
        value={value}
        onChangeText={onChangeText}
        placeholder="Tìm nông sản…"
        placeholderTextColor={theme.muted}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        accessibilityLabel="Tìm kiếm nông sản"
      />
    </View>
  )
}

export function SectionTitle({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <View style={styles.sectionTitle}>
      <Text style={styles.sectionTitleText}>{title}</Text>
      {action}
    </View>
  )
}
const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.white,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: theme.border,
    padding: space.lg,
    gap: space.sm,
  },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  badgeText: { fontSize: 12, fontWeight: '600', fontFamily: font[600], letterSpacing: 0.2 },
  button: { borderRadius: radius.md, paddingVertical: 13, paddingHorizontal: space.lg, alignItems: 'center' },
  buttonContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, maxWidth: '100%' },
  buttonText: { fontSize: 15, fontWeight: '600', fontFamily: font[600], letterSpacing: 0.2 },
  label: { fontSize: 13, color: theme.muted, fontWeight: '600', fontFamily: font[600] },
  input: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: theme.text,
    backgroundColor: theme.white,
  },
  inputWrap: { justifyContent: 'center' },
  reveal: { position: 'absolute', right: 4, top: 0, bottom: 0, width: 36, alignItems: 'center', justifyContent: 'center' },
  error: { color: theme.danger, fontSize: 13, lineHeight: 19, fontFamily: font[400] },
  sectionLabel: {
    fontSize: 11,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: theme.muted,
    fontWeight: '600', fontFamily: font[600],
    marginTop: space.sm,
  },
  screen: { flex: 1, backgroundColor: theme.canvas },
  screenPadded: { paddingHorizontal: space.lg },
  empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: space.xl, gap: space.xs },
  emptyIcon: { width: 48, height: 48, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.softGreen, marginBottom: space.xs },
  emptyTitle: { fontSize: 15, fontWeight: '600', fontFamily: font[600], color: theme.text, textAlign: 'center' },
  emptyHint: { fontSize: 13, color: theme.muted, textAlign: 'center', lineHeight: 19, fontFamily: font[400] },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: theme.border },
  kpi: {
    flex: 1,
    minWidth: 120,
    backgroundColor: theme.white,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: theme.border,
    padding: space.lg,
    gap: 2,
  },
  kpiLabel: { fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', color: theme.muted, fontFamily: font[400] },
  kpiValue: { fontSize: 20, fontWeight: '700', fontFamily: font[700], color: theme.leafDark },
  kpiHint: { fontSize: 12, color: theme.muted, fontFamily: font[400] },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs + 2 },
  choice: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: theme.white,
  },
  choiceOn: { backgroundColor: theme.softGreen, borderColor: theme.primary },
  choiceText: { fontSize: 13, color: theme.text, fontFamily: font[400] },
  choiceTextOn: { color: theme.primaryDark, fontWeight: '600', fontFamily: font[600] },
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(24, 34, 48, 0.45)' },
  sheetPanel: {
    backgroundColor: theme.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: space.lg,
    paddingBottom: space.lg,
    maxHeight: '78%',
  },
  sheetBody: { flexGrow: 0, flexShrink: 1 },
  sheetClose: { padding: 4 },
  sheetGrabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: theme.border, marginTop: 8 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.md },
  sheetTitle: { fontSize: 16, fontWeight: '700', fontFamily: font[700], color: theme.text },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: theme.white,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    height: 44,
  },
  searchInput: { flex: 1, fontSize: 14.5, color: theme.text, padding: 0, fontFamily: font[400] },
  sectionTitle: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: space.sm },
  sectionTitleText: { fontSize: 17, fontWeight: '700', fontFamily: font[700], color: theme.text, letterSpacing: -0.2 },
})
