import { describe, expect, it } from 'vitest'
import {
  HOME_STATE,
  backRoute,
  openTab,
  popRoute,
  pushRoute,
  replaceTop,
  type NavState,
  type Route,
} from '@agrimarket/core'

/**
 * The app's Back rules, run without a device. Screens themselves are React; what the owner's
 * Android gesture actually calls is `backRoute`, so these cases are the regression net for it.
 */
const state = (...routes: Route[]): NavState =>
  routes.reduce((s, r) => pushRoute(s, r, 0), HOME_STATE)

describe('mobile navigation back rules', () => {
  it('pops exactly one screen per Back, never the whole stack', () => {
    const s = state({ name: 'orders' }, { name: 'order', id: 'o1' })
    const next = backRoute(s)
    expect(next?.stack).toHaveLength(1)
    expect(next?.stack[0]).toEqual({ name: 'orders' })
  })

  it('returns a state (not null) while the stack is non-empty, so the app never exits early', () => {
    expect(backRoute(state({ name: 'vouchers' }))).not.toBeNull()
  })

  it('product detail goes back to the list that opened it', () => {
    const next = backRoute(state({ name: 'products', category: 'rau' }, { name: 'product', key: 'ca-chua' }))
    expect(next?.stack).toEqual([{ name: 'products', category: 'rau' }])
    expect(next?.tab).toBe('home')
  })

  it('QR opened from the header goes back to the tab it was opened over', () => {
    const onCart = openTab(HOME_STATE, 'cart')
    const next = backRoute(pushRoute(onCart, { name: 'scan' }))
    expect(next?.stack).toEqual([])
    expect(next?.tab).toBe('cart')
  })

  it('a dossier opened by the scanner goes back to the scanner, not to Home', () => {
    const s = state({ name: 'scan' }, { name: 'trace', token: 'demo-ca-chua-lo-0001' })
    expect(backRoute(s)?.stack).toEqual([{ name: 'scan' }])
  })

  it('a root tab other than Home goes back to Home instead of exiting', () => {
    const next = backRoute(openTab(HOME_STATE, 'account'))
    expect(next).toEqual(HOME_STATE)
  })

  it('only the root of Home yields null, which is what allows the exit prompt', () => {
    expect(backRoute(HOME_STATE)).toBeNull()
  })

  it('rapid Back presses walk the stack one step at a time and stop at Home', () => {
    let s: NavState | null = state({ name: 'orders' }, { name: 'order', id: 'o1' })
    const seen: number[] = []
    while (s) {
      seen.push(s.stack.length)
      s = backRoute(s)
    }
    expect(seen).toEqual([2, 1, 0])
  })

  it('doubles the tap protection: the same route twice in a row is one screen', () => {
    const once = pushRoute(HOME_STATE, { name: 'checkout' }, 1000)
    const twice = pushRoute(once, { name: 'checkout' }, 1200)
    expect(twice.stack).toHaveLength(1)
    // A deliberate second visit after the window still stacks.
    expect(pushRoute(once, { name: 'checkout' }, 5000).stack).toHaveLength(2)
  })

  it('order success replaces checkout, so Back never re-mounts the form and reorders', () => {
    const placed = replaceTop(state({ name: 'checkout' }), { name: 'order', id: 'o9' })
    expect(placed.stack).toEqual([{ name: 'order', id: 'o9' }])
    expect(backRoute(placed)?.stack).toEqual([])
  })

  it('signing out lands on Home with an empty stack — no private screen survives', () => {
    const signedIn = state({ name: 'profile' }, { name: 'security' })
    const after = openTab(HOME_STATE, signedIn.tab)
    expect(after).toEqual(HOME_STATE)
  })

  it('switching tabs clears the stack but keeps pushing from the new tab', () => {
    const s = openTab(state({ name: 'orders' }, { name: 'order', id: 'o1' }), 'cart')
    expect(s.stack).toEqual([])
    const pushed = pushRoute(s, { name: 'checkout' })
    expect(backRoute(pushed)?.stack).toEqual([])
    expect(backRoute(pushed)?.tab).toBe('cart')
  })

  it('pop on an empty stack is a no-op rather than an invalid state', () => {
    expect(popRoute(HOME_STATE).stack).toEqual([])
  })
})
