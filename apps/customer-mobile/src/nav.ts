import Constants from 'expo-constants'
import type { Route } from '@agrimarket/core'
import { API_BASE } from './api'

/** Navigation types live in core so the back/reduce rules are unit-tested; see mobile-nav.ts. */
export type { Route, Tab } from '@agrimarket/core'
export { extractToken } from '@agrimarket/core'

export interface Nav {
  openAccount: () => void
  openCart: () => void
  push: (r: Route) => void
  /** Swaps the current screen — used when going back would re-run a one-shot form. */
  replace: (r: Route) => void
  /** `true` when the OS should handle the press instead (root of Home). */
  pop: () => boolean
}

/**
 * Dev host: `expo start` serves the bundle from the machine's LAN IP, so a phone that reached
 * Expo can also reach the API and the storefront there. An explicit EXPO_PUBLIC_*_BASE wins.
 * ponytail: no discovery beyond that; set the two vars when the API runs on another box.
 */
const devHost = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost'

export const WEB_BASE =
  process.env.EXPO_PUBLIC_WEB_BASE ??
  (Constants.expoConfig?.extra?.webBase as string | undefined) ??
  `http://${devHost}:3000`

/**
 * Seed images live in customer-web's public dir; uploaded files are served — and
 * authorized — by the API, so they must not be requested from the storefront host.
 */
export function imgUrl(p: string | null | undefined, width: 128 | 384 | 750 = 750) {
  if (!p) return null
  if (p.startsWith('http')) return p
  if (p.startsWith('/uploads/')) return `${API_BASE}${p}`
  if (p.startsWith('/images/')) return `${WEB_BASE}/_next/image?url=${encodeURIComponent(p)}&w=${width}&q=75`
  return `${WEB_BASE}${p}`
}
