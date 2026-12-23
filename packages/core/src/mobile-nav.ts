/**
 * The customer app's whole navigation vocabulary, kept out of React Native so the
 * reducer (push/pop/back) can be tested without a device — see 17-mobile-navigation.test.ts.
 */
export type Route =
  | { name: 'products'; q?: string; category?: string; sort?: 'rating' | 'price_asc'; inStock?: boolean }
  | { name: 'product'; key: string }
  | { name: 'scan' }
  | { name: 'trace'; token: string; scanned?: boolean }
  | { name: 'checkout'; code?: string }
  | { name: 'vouchers' }
  | { name: 'orders' }
  | { name: 'order'; id: string }
  | { name: 'review'; orderLineId: string; productName: string }
  | { name: 'reviews' }
  | { name: 'complaints' }
  | { name: 'traceComplaint'; batchId: string; batchCode: string; productName: string }
  | { name: 'complaint'; id: string }
  | { name: 'profile' }
  | { name: 'addresses' }
  | { name: 'security' }
  | { name: 'saved'; kind: 'favourites' | 'viewed' }

/** The five destinations the tab bar shows; everything else is pushed above it. */
export type Tab = 'home' | 'catalog' | 'cart' | 'orders' | 'account'

export interface NavState {
  tab: Tab
  stack: Route[]
  /** When the top screen was pushed — only used to swallow a double tap. */
  pushedAt: number
}

export const HOME_STATE: NavState = { tab: 'home', stack: [], pushedAt: 0 }

/** Two identical taps inside this window are one tap on a slow phone, not two screens. */
const DOUBLE_TAP_MS = 700

export function pushRoute(s: NavState, r: Route, now = Date.now()): NavState {
  const top = s.stack[s.stack.length - 1]
  // Same route as the top one, tapped twice: one screen.
  const same =
    top !== undefined &&
    JSON.stringify(Object.entries(top).sort()) === JSON.stringify(Object.entries(r).sort())
  if (same && now - s.pushedAt < DOUBLE_TAP_MS) return s
  return { tab: s.tab, stack: [...s.stack, r], pushedAt: now }
}

/**
 * Swap the top screen instead of stacking on it — a finished checkout must not stay
 * underneath, or Back would re-mount its form and mint a second order.
 */
export function replaceTop(s: NavState, r: Route): NavState {
  return { tab: s.tab, stack: [...s.stack.slice(0, -1), r], pushedAt: s.pushedAt }
}

export function popRoute(s: NavState): NavState {
  return { ...s, stack: s.stack.slice(0, -1) }
}

/** Switching tabs drops the stack: a tab is a root, not a place in the history. */
export function openTab(s: NavState, tab: Tab): NavState {
  return { tab, stack: [], pushedAt: s.pushedAt }
}

/** `null` means there is nothing left to go back to and the OS may close the app. */
export function backRoute(s: NavState): NavState | null {
  if (s.stack.length > 0) return popRoute(s)
  if (s.tab !== 'home') return openTab(s, 'home')
  return null
}


/** Accepts a raw token or a full trace URL and pulls out the token. */
export function extractToken(raw: string): string {
  const t = raw.trim()
  const m = t.match(/\/t\/([^/?#\s]+)/)
  return m ? decodeURIComponent(m[1]!) : t
}
