import { createContext, useCallback, useContext, useRef, useState } from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { font, radius, space, theme } from './theme'

export interface ConfirmOptions {
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>

/**
 * In-app confirmation dialog. `Alert.alert` is a no-op on react-native-web, so every
 * confirmation goes through this Modal, which behaves the same on web, iOS and Android.
 */
const DialogContext = createContext<Confirm | null>(null)

export function DialogProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState<ConfirmOptions | null>(null)
  const pending = useRef<((ok: boolean) => void) | null>(null)

  const settle = useCallback((ok: boolean) => {
    const resolve = pending.current
    pending.current = null
    setOpen(null)
    resolve?.(ok)
  }, [])

  const confirm = useCallback<Confirm>((options) => {
    // A new request supersedes an unanswered one, which counts as cancelled.
    pending.current?.(false)
    const { promise, resolve } = Promise.withResolvers<boolean>()
    pending.current = resolve
    setOpen(options)
    return promise
  }, [])

  return (
    <DialogContext.Provider value={confirm}>
      {children}
      <Modal transparent visible={open !== null} animationType="fade" onRequestClose={() => settle(false)} statusBarTranslucent>
        <View style={styles.root}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => settle(false)} accessibilityLabel="Đóng hộp thoại" />
          {open && (
            <View style={styles.panel} accessibilityRole="alert" accessibilityViewIsModal>
              <Text style={styles.title}>{open.title}</Text>
              {open.message ? <Text style={styles.message}>{open.message}</Text> : null}
              <View style={styles.actions}>
                <Pressable
                  onPress={() => settle(false)}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.btn, styles.btnSecondary, pressed && styles.pressed]}
                >
                  <Text style={styles.btnSecondaryText}>{open.cancelLabel ?? 'Hủy'}</Text>
                </Pressable>
                <Pressable
                  onPress={() => settle(true)}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.btn,
                    open.destructive ? styles.btnDanger : styles.btnPrimary,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={open.destructive ? styles.btnDangerText : styles.btnPrimaryText}>
                    {open.confirmLabel ?? 'Xác nhận'}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>
      </Modal>
    </DialogContext.Provider>
  )
}

/** Returns `confirm({ title, message, ... })`, resolving to true only when the user confirms. */
export function useConfirm(): Confirm {
  const confirm = useContext(DialogContext)
  if (!confirm) throw new Error('useConfirm must be used inside DialogProvider')
  return confirm
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.45)', alignItems: 'center', justifyContent: 'center', padding: space.lg },
  panel: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: theme.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: 10,
  },
  title: { fontSize: 17, lineHeight: 23, fontFamily: font[700], color: theme.text },
  message: { fontSize: 14, lineHeight: 20, fontFamily: font[400], color: theme.muted },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 8 },
  btn: { minHeight: 44, paddingHorizontal: 16, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  btnPrimary: { backgroundColor: theme.buy },
  btnPrimaryText: { fontSize: 15, fontFamily: font[600], color: '#182230' },
  btnDanger: { backgroundColor: theme.danger },
  btnDangerText: { fontSize: 15, fontFamily: font[600], color: theme.white },
  btnSecondary: { backgroundColor: theme.ivory },
  btnSecondaryText: { fontSize: 15, fontFamily: font[600], color: theme.primaryDark },
  pressed: { opacity: 0.85 },
})
