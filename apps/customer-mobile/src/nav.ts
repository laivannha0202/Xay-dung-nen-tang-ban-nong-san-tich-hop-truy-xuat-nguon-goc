import Constants from 'expo-constants'
import type { Route } from '@agrimarket/core'
import { API_BASE } from './api'

/** Navigation types live in core so the back/reduce rules are unit-tested; see mobile-nav.ts. */
export type { Route, Tab } from '@agrimarket/core'
export { extractToken } from '@agrimarket/core'

/** Tem mẫu printed on the demo packaging / QR card. */
export const DEMO_TRACE_TOKEN = 'demo-ca-chua-lo-0001'

export interface Nav {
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
export const imgUrl = (p: string | null | undefined) =>
  !p ? null : p.startsWith('http') ? p : p.startsWith('/uploads/') ? `${API_BASE}${p}` : `${WEB_BASE}${p}`
